/**
 * AI reading — Host half.
 *
 * Keeps the RSS/Atom subscription list on disk and serves the parsed items the
 * Web UI panel renders. The panel talks to these routes through same-origin
 * `fetch`, so no Remote service, credential, or extra bundle is involved.
 *
 * This file is the DSH adapter only: routing, same-origin checks and response
 * shaping. Parsing, storage and fetching live in `../core/` so the same logic
 * can be tested without a host or ported later.
 * @module aiat-reading/host
 */

import {
  appendAttention, attentionFile, normalizeAttention, readAttention, summarizeAttention,
} from '../core/attention.js'
import { readArticle } from '../core/article.js'
import { addFeed, collectItems, MAX_FEEDS, removeFeed } from '../core/feed.js'
import {
  contentTypeOf, fetchImage, findCached, mediaDir, pruneCache, readCached, saveImage,
} from '../core/media.js'
import { normalizeFeedUrl } from '../core/parse.js'
import { defaultStorePath, readFeeds, writeFeeds } from '../core/store.js'

/** Plugin name registered with the Loader. */
export const name = 'dsh-ai-reading'

const ROUTE_PREFIX = '/ai-reading'
const MAX_BODY_BYTES = 64 * 1024

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

/** Stream image bytes with a content-addressed cache policy. */
function sendImage(res, buffer, contentType) {
  res.writeHead(200, {
    'content-type': contentType,
    'content-length': buffer.length,
    // The path is content-addressed, so a cached copy can be held indefinitely.
    'cache-control': 'public, max-age=31536000, immutable',
  })
  res.end(buffer)
}

/** Read a small JSON request body. */
async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new Error('request body too large')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/**
 * Whether a request comes from the app page itself.
 *
 * The routes are anonymous so the panel can call them without a bearer token,
 * so they refuse cross-site callers instead: a browser always sends Origin on
 * these requests, and Sec-Fetch-Site where the engine supports it.
 * @param req - the incoming request.
 * @param origin - this server's origin.
 * @returns true when the request is same-origin or carries no browser context.
 */
function sameOrigin(req, origin) {
  const site = req.headers['sec-fetch-site']
  if (typeof site === 'string' && site !== 'same-origin' && site !== 'none') return false
  const claimed = req.headers.origin
  if (typeof claimed !== 'string') return true
  return claimed === origin
}

/** Route one request below the plugin prefix. */
function createHandler(origin) {
  return async (req, res) => {
    if (!sameOrigin(req, origin)) {
      sendJson(res, 403, { error: 'cross-site request refused', code: 'ERR_ORIGIN' })
      return
    }
    const url = new URL(req.url ?? '/', 'http://localhost')
    const route = url.pathname.startsWith(ROUTE_PREFIX)
      ? url.pathname.slice(ROUTE_PREFIX.length)
      : url.pathname
    const method = req.method ?? 'GET'
    const store = defaultStorePath()
    try {
      if (route === '/feeds' && method === 'GET') {
        sendJson(res, 200, { feeds: readFeeds(store) })
        return
      }
      if (route === '/feeds' && method === 'POST') {
        const body = await readJsonBody(req)
        const result = await addFeed(readFeeds(store), body.url)
        if (result.added) writeFeeds(result.feeds, store)
        sendJson(res, 200, result)
        return
      }
      const removal = /^\/feeds\/([a-z0-9]+)$/i.exec(route)
      if (removal !== null && method === 'DELETE') {
        const feeds = removeFeed(readFeeds(store), removal[1])
        writeFeeds(feeds, store)
        sendJson(res, 200, { feeds })
        return
      }
      if (route === '/items' && method === 'GET') {
        const feeds = readFeeds(store)
        const { items, errors, fetchedAt } = await collectItems(feeds)
        // Fold the reading log into the list response: the panel shows how long
        // each entry has been read, and asking for it separately would make the
        // list render in two passes.
        const attention = summarizeAttention(readAttention(attentionFile(store)))
        const annotated = items.map((item) => {
          const read = attention.get(item.link)
          if (read === undefined) return item
          return {
            ...item,
            readMs: Math.round(read.activeMs),
            readSessions: read.sessions,
            readChars: read.chars,
            readCharsPerMinute: read.charsPerMinute,
          }
        })
        sendJson(res, 200, { feeds, items: annotated, errors, fetchedAt })
        return
      }
      if (route === '/image' && method === 'GET') {
        const target = normalizeFeedUrl(url.searchParams.get('url'))
        if (target === null) {
          const error = new Error('enter an http(s) URL')
          error.status = 400
          throw error
        }
        if (store === undefined) throw new Error('store path unavailable')
        const dir = mediaDir(store)
        const cached = findCached(dir, target)
        if (cached !== null) {
          const bytes = readCached(cached)
          if (bytes !== null) {
            sendImage(res, bytes, contentTypeOf(cached))
            return
          }
        }
        // The article page is the Referer most publishers expect.
        const referer = normalizeFeedUrl(url.searchParams.get('referer')) ?? undefined
        const image = await fetchImage(target, referer === undefined ? {} : { referer })
        saveImage(dir, target, image)
        pruneCache(dir)
        sendImage(res, image.buffer, image.contentType)
        return
      }
      if (route === '/article' && method === 'GET') {
        const target = normalizeFeedUrl(url.searchParams.get('url'))
        if (target === null) {
          const error = new Error('enter an http(s) URL')
          error.status = 400
          throw error
        }
        sendJson(res, 200, await readArticle(target))
        return
      }
      if (route === '/attention' && method === 'POST') {
        const record = normalizeAttention(await readJsonBody(req))
        sendJson(res, 200, { ok: true, file: appendAttention(record, attentionFile(store)) })
        return
      }
      sendJson(res, 404, { error: `no route for ${method} ${route}` })
    } catch (error) {
      const status = typeof error?.status === 'number' ? error.status : 500
      sendJson(res, status, { error: String(error?.message ?? error), code: error?.code })
    }
  }
}

/** Mount the routes. */
export function apply(ctx) {
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(
      () => webCtx.webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        handler: createHandler(webCtx.webServer.getOrigin()),
        // The panel fetches these from the app page, which carries no bearer
        // token for plugin routes; the payload is local subscription state and
        // public feed data, so the loopback server admits them anonymously.
        auth: 'anonymous',
      }),
      'dsh-ai-reading: routes',
    )
  })
}

export { MAX_FEEDS }
