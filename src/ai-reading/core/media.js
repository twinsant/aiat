/**
 * Article images — framework free.
 *
 * The reader shows images through this module rather than letting the browser
 * load them: a fetched article can carry dozens of them, some publishers refuse
 * hotlinking, and a third-party CDN should not see the reader's address. So the
 * host fetches once, keeps a content-addressed copy, and serves it same-origin.
 *
 * Fetching arbitrary URLs on a page's behalf is a server-side request forgery
 * surface, so {@link assertPublicUrl} resolves the host first and refuses
 * loopback, private and link-local addresses before any connection is made.
 * @module aiat-reading/media
 */

import { createHash } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { dirname, join } from 'node:path'

/** Largest single image kept; a 9 MB GIF is a slideshow, not a figure. */
export const MEDIA_MAX_BYTES = 8 * 1024 * 1024

/** Cache budget; oldest files are evicted past this. */
export const MEDIA_CACHE_MAX_BYTES = 300 * 1024 * 1024

/** Fetch budget for one image. */
export const MEDIA_TIMEOUT_MS = 20_000

/** Extensions for the content types a feed body actually references. */
const EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
}

/**
 * Media cache directory for a given store file.
 * @param storePath - the subscription store, whose directory is reused.
 * @returns absolute directory path.
 */
export function mediaDir(storePath) {
  return join(dirname(storePath), 'media')
}

/**
 * Content-addressed key for one image URL.
 * @param url - absolute image URL.
 * @returns forty hex characters.
 */
export function imageKey(url) {
  return createHash('sha1').update(url).digest('hex')
}

/**
 * Whether an address belongs to a range a server must not dial on a caller's behalf.
 * @param address - IPv4 or IPv6 literal.
 * @returns true for loopback, private, link-local and unspecified ranges.
 */
export function isPrivateAddress(address) {
  const version = isIP(address)
  if (version === 4) {
    const parts = address.split('.').map(Number)
    const [first, second] = parts
    return first === 0
      || first === 10
      || first === 127
      || (first === 169 && second === 254)
      || (first === 172 && second >= 16 && second <= 31)
      || (first === 192 && second === 168)
      || first >= 224
  }
  if (version === 6) {
    const lower = address.toLowerCase()
    return lower === '::' || lower === '::1'
      || lower.startsWith('fc') || lower.startsWith('fd')
      || lower.startsWith('fe80')
  }
  return false
}

/**
 * Refuse a URL whose host resolves into a private range.
 * @param target - absolute http(s) URL.
 * @param options - DNS resolver, injectable for tests.
 * @throws Error with `status` 400 and `code` `ERR_MEDIA_PRIVATE` when it does.
 */
export async function assertPublicUrl(target, { resolve = lookup } = {}) {
  const url = new URL(target)
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) !== 0) {
    if (isPrivateAddress(host)) {
      const error = new Error('that host is not reachable from here')
      error.status = 400
      error.code = 'ERR_MEDIA_PRIVATE'
      throw error
    }
    return
  }
  const addresses = await resolve(host, { all: true })
  for (const entry of addresses) {
    if (isPrivateAddress(entry.address)) {
      const error = new Error('that host is not reachable from here')
      error.status = 400
      error.code = 'ERR_MEDIA_PRIVATE'
      throw error
    }
  }
}

/** Content type inferred from a cached file's extension. */
export function contentTypeOf(file) {
  const lower = file.toLowerCase()
  for (const [type, extension] of Object.entries(EXTENSIONS)) {
    if (lower.endsWith(extension)) return type
  }
  return 'application/octet-stream'
}

/**
 * Find a cached copy of one URL.
 * @param dir - cache directory.
 * @param url - absolute image URL.
 * @returns the cached path, or null.
 */
export function findCached(dir, url) {
  const key = imageKey(url)
  for (const extension of Object.values(EXTENSIONS)) {
    const candidate = join(dir, key + extension)
    if (existsSync(candidate)) return candidate
  }
  return null
}

/**
 * Cache path for a URL and its resolved type.
 * @param dir - cache directory.
 * @param url - absolute image URL.
 * @param contentType - response content type.
 * @returns absolute path to write.
 */
export function cachePath(dir, url, contentType) {
  return join(dir, imageKey(url) + (EXTENSIONS[contentType] ?? '.bin'))
}

/**
 * Fetch one image, with the article page as Referer for hotlink checks.
 * @param target - absolute http(s) image URL.
 * @param options - fetch implementation, timeout, size cap, referer, resolver.
 * @returns bytes and their content type.
 * @throws Error carrying `status` and `code` a route can translate.
 */
export async function fetchImage(target, {
  fetchImpl = fetch,
  timeoutMs = MEDIA_TIMEOUT_MS,
  maxBytes = MEDIA_MAX_BYTES,
  referer,
  resolve = lookup,
} = {}) {
  await assertPublicUrl(target, { resolve })
  const response = await fetchImpl(target, {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      accept: 'image/*',
      ...(referer === undefined ? {} : { referer }),
      'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    },
  })
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`)
    error.status = 502
    error.code = 'ERR_MEDIA'
    throw error
  }
  const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  // SVG is refused on purpose: served same-origin it would be a script host for
  // anyone who opens the URL directly, and feed figures are never SVG in practice.
  if (!contentType.startsWith('image/') || contentType === 'image/svg+xml') {
    const error = new Error('not an image')
    error.status = 415
    error.code = 'ERR_MEDIA_TYPE'
    throw error
  }
  const declared = Number(response.headers.get('content-length') ?? 0)
  if (declared > maxBytes) {
    const error = new Error('image is too large')
    error.status = 413
    error.code = 'ERR_MEDIA_LARGE'
    throw error
  }
  const buffer = Buffer.from(await response.arrayBuffer())
  if (buffer.byteLength > maxBytes) {
    const error = new Error('image is too large')
    error.status = 413
    error.code = 'ERR_MEDIA_LARGE'
    throw error
  }
  return { buffer, contentType }
}

/**
 * Evict the least recently used files until the cache fits its budget.
 * @param dir - cache directory.
 * @param options - byte budget.
 * @returns bytes still held after pruning.
 */
export function pruneCache(dir, { maxBytes = MEDIA_CACHE_MAX_BYTES } = {}) {
  if (!existsSync(dir)) return 0
  const files = readdirSync(dir).map((name) => {
    const path = join(dir, name)
    try {
      const info = statSync(path)
      return info.isFile() ? { path, size: info.size, used: info.mtimeMs } : null
    } catch {
      return null
    }
  }).filter((entry) => entry !== null)
  let total = files.reduce((sum, entry) => sum + entry.size, 0)
  if (total <= maxBytes) return total
  files.sort((left, right) => left.used - right.used)
  for (const entry of files) {
    if (total <= maxBytes) break
    try {
      rmSync(entry.path, { force: true })
      total -= entry.size
    } catch {
      // a file removed concurrently simply stops counting
    }
  }
  return total
}

/**
 * Read one cached image.
 * @param file - absolute path.
 * @returns bytes, or null when the file vanished.
 */
export function readCached(file) {
  try {
    return readFileSync(file)
  } catch {
    return null
  }
}

/**
 * Store one fetched image.
 * @param dir - cache directory.
 * @param url - absolute image URL.
 * @param image - bytes and content type from {@link fetchImage}.
 * @returns the cached path.
 */
export function saveImage(dir, url, image) {
  mkdirSync(dir, { recursive: true })
  const file = cachePath(dir, url, image.contentType)
  writeFileSync(file, image.buffer)
  return file
}
