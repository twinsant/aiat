/**
 * Article extraction — framework free.
 *
 * The reader shows an article inside the panel instead of framing the page:
 * most publishers refuse framing, and a reading view wants the text, not their
 * chrome. Extraction therefore turns a fetched document into plain paragraphs,
 * which also means nothing from a third-party page can execute in the app.
 *
 * Kept out of `host/` for the same reason as `parse.js`: this is a string in,
 * structure out, so it is testable without a server.
 * @module aiat-reading/article
 */

import { decodeEntities } from './parse.js'

/** Fetch budget for one article. */
export const ARTICLE_TIMEOUT_MS = 20_000

/** Longest document worth parsing; a huge page is almost never an article. */
export const ARTICLE_MAX_DOCUMENT = 16 * 1024 * 1024

/** Paragraph ceiling, so a pathological page cannot bloat the response. */
export const ARTICLE_MAX_PARAGRAPHS = 600

/** Elements a reading view never shows. */
const SKIP_ELEMENTS = /<(script|style|noscript|svg|iframe|nav|header|footer|aside|form)\b[^>]*>[\s\S]*?<\/\1>/gi

/**
 * Containers that hold the body copy, most specific first, then `<body>`.
 * The first pattern is the one WeChat public accounts wrap their articles in.
 */
const BODY_CONTAINERS = [
  /<div[^>]*id=["']js_content["'][^>]*>([\s\S]*?)<\/div>/i,
  /<article\b[^>]*>([\s\S]*?)<\/article>/i,
  /<main\b[^>]*>([\s\S]*?)<\/main>/i,
]

/** Elements whose close tag ends a paragraph. */
const BLOCK_BREAK = /<\/(p|div|section|h[1-6]|li|tr|blockquote|pre|dd|dt)>/gi

/**
 * Read one `<meta property|name="…" content="…">` value.
 * @param head - the document head (or any markup to search).
 * @param key - the property or name to look for.
 * @returns the decoded value, or an empty string.
 */
export function metaContent(head, key) {
  const pattern = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`, 'i')
  const match = pattern.exec(head)
  return match === null ? '' : decodeEntities(match[1]).trim()
}

/**
 * Cut one HTML fragment down to plain text paragraphs.
 * @param markup - the fragment.
 * @returns non-empty trimmed lines, in document order.
 */
export function toParagraphs(markup) {
  const text = decodeEntities(
    markup
      .replace(/<(br|hr)\b[^>]*>/gi, '\n')
      .replace(BLOCK_BREAK, '\n\n')
      .replace(/<[^>]*>/g, ' '),
  )
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
    // Inline tags leave a space where they were; in CJK text that space is
    // wrong in every position, so drop it before punctuation, inside brackets,
    // and between two CJK characters. Latin words keep their spaces.
    .map((line) => line
      .replace(/\s+([，。！？；：、）》」』】…—])/g, '$1')
      .replace(/([（《「『【])\s+/g, '$1')
      .replace(/([\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '$1'))
    .filter((line) => line !== '')
}

/** Collapse an inline fragment to one trimmed line of text. */
function flattenInline(markup) {
  return decodeEntities(markup.replace(/<[^>]*>/g, ' ')).replace(/[ \t\u00a0]+/g, ' ').trim()
}

/** Tidy CJK spacing left behind by inline tags, keeping Markdown markers intact. */
function tidyCjk(line) {
  return line
    .replace(/\s+([，。！？；：、）》」』】…—])/g, '$1')
    .replace(/([（《「『【])\s+/g, '$1')
    .replace(/([\u4e00-\u9fff])\s+(?=[\u4e00-\u9fff])/g, '$1')
    .trim()
}

/**
 * Convert one HTML fragment to the Markdown subset the reader renders.
 *
 * The subset is deliberately small and owned on both ends: this function emits
 * headings, paragraphs, lists, quotes, fenced code, rules and inline emphasis,
 * and the client renderer understands exactly those. Nothing else is emitted, so
 * the renderer never has to guess at arbitrary CommonMark.
 * @param markup - the article body fragment.
 * @returns Markdown text, one block per blank-line-separated section.
 */
export function toMarkdown(markup) {
  // Code blocks first: a <code> inside <pre> must not be given inline backticks.
  let html = markup
    .replace(/<(script|style|noscript|svg|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner) => `\n\n@@FENCE@@\n${decodeEntities(inner.replace(/<[^>]*>/g, '')).trim()}\n@@FENCE@@\n\n`)
  // Inline next: block flattening would otherwise eat these elements' text.
  html = html
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href, text) => {
      const label = flattenInline(text)
      return label === '' ? '' : `[${label}](${decodeEntities(href).trim()})`
    })
    .replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _tag, inner) => `**${flattenInline(inner)}**`)
    .replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _tag, inner) => `*${flattenInline(inner)}*`)
    .replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner) => `\`${decodeEntities(inner.replace(/<[^>]*>/g, '')).trim()}\``)
  // Ordered lists need a counter before their <li> items are generic bullets.
  html = html.replace(/<ol\b[^>]*>([\s\S]*?)<\/ol>/gi, (_m, inner) => {
    let index = 0
    const items = inner.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_x, item) => `\n${(index += 1)}. ${flattenInline(item)}`)
    return `\n\n${items.trim()}\n\n`
  })
  html = html
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, level, inner) => `\n\n${'#'.repeat(Number(level))} ${flattenInline(inner)}\n\n`)
    .replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner) => {
      const text = flattenInline(inner)
      return text === '' ? '' : `\n\n> ${text}\n\n`
    })
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner) => `- ${flattenInline(inner)}\n`)
    .replace(/<\/?(ul|ol)\b[^>]*>/gi, '\n')
    .replace(/<hr\b[^>]*>/gi, '\n\n---\n\n')
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<img\b([^>]*)>/gi, (_m, attributes) => {
      // WeChat keeps the real bitmap in data-src and a placeholder in src, so the
      // first matching attribute wins in that order.
      const source = /(?:data-src|data-original|src)\s*=\s*["']([^"']+)["']/i.exec(attributes)
      if (source === null) return ''
      const src = decodeEntities(source[1]).trim()
      if (!/^https?:\/\//i.test(src)) return ''
      const alt = /alt\s*=\s*["']([^"']*)["']/i.exec(attributes)
      return `\n\n![${alt === null ? '' : decodeEntities(alt[1]).trim()}](${src})\n\n`
    })
    .replace(/<td\b[^>]*>/gi, ' | ')
    .replace(/<\/(p|div|section|article|tr|dd|dt|table)>/gi, '\n\n')
    .replace(/<[^>]*>/g, ' ')
  html = html.replace(/@@FENCE@@/g, '\`\`\`')
  // WeChat-style layout marks a section by making a whole paragraph bold rather
  // than by using <h*>. Promoting those lines to headings is what makes the
  // converted Markdown look like the original page.
  const BOLD_ONLY = /^\*\*([^*]{1,60})\*\*$/
  let fenced = false
  const lines = html.split('\n').map((raw) => {
    const line = tidyCjk(raw.replace(/[ \t\u00a0]+/g, ' '))
    if (line.startsWith('\`\`\`')) {
      fenced = !fenced
      return line
    }
    if (fenced) return line
    const bold = BOLD_ONLY.exec(line)
    return bold === null ? line : `## ${bold[1].trim()}`
  })
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Extract a readable article from one HTML document.
 * @param html - the fetched document.
 * @param url - the URL it came from, echoed back in the result.
 * @returns title, site, byline, paragraphs and their total character count.
 */
export function extractArticle(html, url = '') {
  const head = html.slice(0, 200_000)
  const stripped = html
    .replace(SKIP_ELEMENTS, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
  let body = null
  for (const pattern of BODY_CONTAINERS) {
    const match = pattern.exec(stripped)
    if (match !== null && match[1].length > 200) {
      body = match[1]
      break
    }
  }
  if (body === null) {
    const match = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(stripped)
    body = match === null ? stripped : match[1]
  }
  const paragraphs = toParagraphs(body).slice(0, ARTICLE_MAX_PARAGRAPHS)
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head)
  return {
    url,
    title: metaContent(head, 'og:title') || (titleTag === null ? '' : decodeEntities(titleTag[1]).replace(/\s+/g, ' ').trim()) || url,
    site: metaContent(head, 'og:site_name'),
    byline: metaContent(head, 'author'),
    paragraphs,
    // The reader renders this; `paragraphs` stays as the plain-text view used for
    // the character count and by any consumer that cannot render Markdown.
    markdown: toMarkdown(body),
    chars: paragraphs.reduce((total, line) => total + line.length, 0),
  }
}

/**
 * Fetch and extract one article.
 * @param target - absolute http(s) article URL.
 * @param options - fetch implementation and timeout, injectable for tests.
 * @returns the extracted article.
 * @throws Error with a `status` and `code` a route can translate.
 */
export async function readArticle(target, { fetchImpl = fetch, timeoutMs = ARTICLE_TIMEOUT_MS } = {}) {
  const response = await fetchImpl(target, {
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      accept: 'text/html,application/xhtml+xml',
      'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
      'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    },
  })
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}`)
    error.status = 502
    error.code = 'ERR_ARTICLE'
    throw error
  }
  const type = response.headers.get('content-type') ?? ''
  if (!/text\/html|application\/xhtml/i.test(type)) {
    const error = new Error('not an HTML page')
    error.status = 415
    error.code = 'ERR_ARTICLE_TYPE'
    throw error
  }
  const html = (await response.text()).slice(0, ARTICLE_MAX_DOCUMENT)
  return extractArticle(html, target)
}
