/**
 * RSS 2.0 / Atom parsing — framework free.
 *
 * Nothing in this module imports a DSH API, so the same file can be consumed by
 * the host half, by a test, or by a future Python port's reference suite. It has
 * no third-party dependencies on purpose: item boundaries are expanded with a
 * bracket matcher instead of a regular expression over the whole document, so
 * nested markup inside `<description>` cannot end an item early, and entity
 * decoding covers the named entities feeds actually emit plus numeric
 * references.
 * @module aiat-reading/parse
 */

/** Longest summary kept for one entry, in characters. */
export const SUMMARY_CHARS = 220

/** Most entries kept from one feed document. */
export const MAX_ITEMS_PER_FEED = 100

/** The named entities RSS and Atom payloads actually contain. */
const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
}

/**
 * Decode the entities a feed body may contain.
 * @param value - raw text that may include named or numeric references.
 * @returns the decoded text, leaving unknown references untouched.
 */
export function decodeEntities(value) {
  return value.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, (match, code) => {
    if (code[0] === '#') {
      const numeric = code[1] === 'x' || code[1] === 'X'
        ? Number.parseInt(code.slice(2), 16)
        : Number.parseInt(code.slice(1), 10)
      return Number.isFinite(numeric) ? String.fromCodePoint(numeric) : match
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match
  })
}

/** Drop inline markup from a feed body. */
function stripTags(html) {
  return html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ')
}

/** Collapse whitespace and decode entities for one text node. */
function tidy(value) {
  return decodeEntities(stripTags(value)).replace(/\s+/g, ' ').trim()
}

/** Unwrap a CDATA section when the whole value is one. */
function unwrapCdata(value) {
  const match = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(value)
  return match === null ? value : match[1]
}

/**
 * Read the first matching child element's text.
 * @param block - the element body to search.
 * @param names - candidate element names in priority order.
 * @returns the cleaned text, or an empty string.
 */
function firstTagText(block, names) {
  for (const tag of names) {
    const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'i').exec(block)
    if (match !== null) {
      const text = tidy(unwrapCdata(match[1]))
      if (text !== '') return text
    }
  }
  return ''
}

/** One pass over tags and CDATA sections, used by both block and head scans. */
const TAG_TOKEN = /<!\[CDATA\[[\s\S]*?\]\]>|<\s*(\/?)\s*([a-z][a-z0-9:_.-]*)\b[^>]*?(\/?)>/gi

/**
 * Walk the document, reporting the first item body offset and every item body.
 *
 * A CDATA section is consumed as one token, so a literal `</item>` inside a
 * description cannot end the entry early — which is exactly how naive matching
 * loses the summary of entries that embed HTML in CDATA.
 * @param xml - the whole document.
 * @returns the first entry body offset and the inner bodies in document order.
 */
export function scanItems(xml) {
  const blocks = []
  const tokens = new RegExp(TAG_TOKEN.source, 'gi')
  let depth = 0
  let start = -1
  let firstOffset = -1
  let match
  while ((match = tokens.exec(xml)) !== null) {
    if (match[0].startsWith('<![CDATA[')) continue
    const tag = match[2].toLowerCase()
    if (tag !== 'item' && tag !== 'entry') continue
    if (match[3] === '/') continue
    const closing = match[1] === '/'
    if (!closing) {
      if (depth === 0) {
        start = tokens.lastIndex
        if (firstOffset < 0) firstOffset = match.index
      }
      depth += 1
      continue
    }
    if (depth === 0) continue
    depth -= 1
    if (depth === 0 && start >= 0) {
      blocks.push(xml.slice(start, match.index))
      start = -1
    }
  }
  return { firstOffset, blocks }
}

/** Read an Atom `href` link, preferring one that points at the entry itself. */
function atomHref(block) {
  let fallback = ''
  const pattern = /<link\b([^>]*?)\/?>/gi
  let match
  while ((match = pattern.exec(block)) !== null) {
    const attributes = match[1]
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(attributes)
    if (href === null) continue
    const rel = /\brel\s*=\s*["']([^"']+)["']/i.exec(attributes)
    if (rel === null || rel[1] === 'alternate') return decodeEntities(href[1]).trim()
    if (fallback === '') fallback = decodeEntities(href[1]).trim()
  }
  return fallback
}

/** First timestamp a feed entry carries, in epoch milliseconds. */
function itemTime(block) {
  const raw = firstTagText(block, ['pubDate', 'published', 'updated', 'dc:date', 'date'])
  const stamp = Date.parse(raw)
  return Number.isFinite(stamp) ? stamp : 0
}

/**
 * Parse one RSS 2.0 or Atom document.
 * @param xml - the fetched document.
 * @returns the channel title and its items, newest first.
 */
export function parseFeed(xml) {
  const { firstOffset, blocks } = scanItems(xml)
  // The channel title precedes the first entry in both RSS 2.0 and Atom, so the
  // head slice avoids guessing which `<title>` belongs to the feed.
  const head = firstOffset < 0 ? xml : xml.slice(0, firstOffset)
  const title = firstTagText(head, ['title'])
  const items = blocks.map((block) => {
    const link = firstTagText(block, ['link']) || atomHref(block)
    const summary = firstTagText(block, ['description', 'summary', 'content:encoded', 'content'])
    return {
      title: firstTagText(block, ['title']) || '(untitled)',
      link: normalizeFeedUrl(link) ?? '',
      summary: summary.length > SUMMARY_CHARS ? `${summary.slice(0, SUMMARY_CHARS)}…` : summary,
      publishedAt: itemTime(block),
      guid: firstTagText(block, ['guid', 'id']),
    }
  })
  items.sort((left, right) => right.publishedAt - left.publishedAt)
  return { title, items: items.slice(0, MAX_ITEMS_PER_FEED) }
}

/**
 * Reject anything that is not a plain http(s) feed URL.
 * @param raw - the candidate URL.
 * @returns the normalised URL, or null.
 */
export function normalizeFeedUrl(raw) {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === '') return null
  let url
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  return url.toString()
}

/** Whether the document claims to be RSS/Atom at all, used to reject HTML pages. */
export function looksLikeFeed(xml) {
  return /<(rss|feed|rdf:RDF|channel)\b/i.test(xml)
}
