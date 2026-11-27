/**
 * Feed fetching and subscription mutation — framework free.
 *
 * `fetch` and the timeout are injectable so a test can drive this module with
 * canned documents instead of the network. Every error carries the HTTP status
 * and the code the panel localises, which is why nothing here depends on the
 * host's response helpers.
 * @module aiat-reading/feed
 */

import { looksLikeFeed, normalizeFeedUrl, parseFeed } from './parse.js'
import { feedId } from './store.js'

/** Per-request timeout. */
export const FEED_TIMEOUT_MS = 15_000

/** Most subscriptions one store may hold. */
export const MAX_FEEDS = 30

/** Most merged entries returned to the panel. */
export const MAX_ITEMS = 500

const ACCEPT = 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*'
const USER_AGENT = 'aiat-reading/0.1 (+https://github.com/twinsant/aiat)'

/**
 * Build an Error carrying a status and an optional code.
 * @param message - text the panel may show.
 * @param status - HTTP status for the route.
 * @param code - stable code for the caller.
 */
function failure(message, status, code) {
  const error = new Error(message)
  error.status = status
  if (code !== undefined) error.code = code
  return error
}

/**
 * Fetch one feed URL and return its text.
 * @param url - absolute http(s) URL.
 * @param options - injectable fetch, timeout and user agent.
 * @returns the document body.
 */
export async function fetchFeedDocument(url, { fetchImpl = fetch, timeoutMs = FEED_TIMEOUT_MS } = {}) {
  const response = await fetchImpl(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
    headers: { accept: ACCEPT, 'user-agent': USER_AGENT },
  })
  if (!response.ok) throw failure(`HTTP ${response.status}`, 502, 'ERR_FETCH')
  return response.text()
}

/**
 * Fetch and parse one stored subscription.
 * @param feed - a stored row with `id`, `url` and optional `title`.
 * @param options - injectable fetch and timeout.
 * @returns the feed title and its items.
 */
export async function fetchFeed(feed, options = {}) {
  const document = await fetchFeedDocument(feed.url, options)
  const parsed = parseFeed(document)
  return {
    feedId: feed.id,
    feedTitle: feed.title ?? parsed.title ?? feed.url,
    items: parsed.items,
  }
}

/**
 * Load every subscription in parallel and merge the items newest first.
 * One failing feed does not stop the others; its reason is reported alongside.
 * @param feeds - stored rows.
 * @param options - injectable fetch and timeout.
 * @returns merged items, the feed list, per-feed errors and the fetch time.
 */
export async function collectItems(feeds, options = {}) {
  const settled = await Promise.allSettled(feeds.map((feed) => fetchFeed(feed, options)))
  const items = []
  const errors = []
  settled.forEach((outcome, index) => {
    const feed = feeds[index]
    if (outcome.status === 'rejected') {
      errors.push({ feedId: feed.id, url: feed.url, message: String(outcome.reason?.message ?? outcome.reason) })
      return
    }
    const { feedTitle, items: feedItems } = outcome.value
    for (const item of feedItems) {
      items.push({ ...item, feedId: feed.id, feedTitle })
    }
  })
  items.sort((left, right) => right.publishedAt - left.publishedAt)
  return { items: items.slice(0, MAX_ITEMS), errors, fetchedAt: Date.now() }
}

/**
 * Add one subscription, resolving its title when the feed answers.
 *
 * The document is validated before the row is stored: a stored row the panel
 * can never show is worse than a refused add, because the user would have to
 * notice an empty chip and delete it themselves.
 * @param feeds - the current list; not mutated.
 * @param rawUrl - whatever the panel submitted.
 * @param options - injectable fetch and timeout.
 * @returns the next list, the row, and whether it was added.
 */
export async function addFeed(feeds, rawUrl, options = {}) {
  const url = normalizeFeedUrl(rawUrl)
  if (url === null) throw failure('enter an http(s) URL', 400, 'ERR_URL')
  const existing = feeds.find((feed) => feed.url === url)
  if (existing !== undefined) return { feeds, feed: existing, added: false }
  if (feeds.length >= MAX_FEEDS) throw failure(`at most ${MAX_FEEDS} feeds`, 409, 'ERR_LIMIT')
  const feed = { id: feedId(url), url, addedAt: Date.now() }
  let document
  try {
    document = await fetchFeedDocument(url, options)
  } catch (cause) {
    if (typeof cause?.status === 'number') throw cause
    throw failure(String(cause?.message ?? cause), 502, 'ERR_FETCH')
  }
  const parsed = parseFeed(document)
  if (!looksLikeFeed(document) || parsed.items.length === 0) {
    throw failure('not an RSS or Atom feed', 422, 'ERR_NOT_FEED')
  }
  if (parsed.title !== '') feed.title = parsed.title
  return { feeds: [...feeds, feed], feed, added: true }
}

/**
 * Drop one subscription.
 * @param feeds - the current list.
 * @param id - the feed identifier to remove.
 * @returns the next list.
 */
export function removeFeed(feeds, id) {
  return feeds.filter((feed) => feed.id !== id)
}
