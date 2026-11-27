import assert from 'node:assert/strict'
import test from 'node:test'

import {
  MAX_ITEMS_PER_FEED,
  SUMMARY_CHARS,
  decodeEntities,
  looksLikeFeed,
  normalizeFeedUrl,
  parseFeed,
} from '../core/parse.js'
import { feedId } from '../core/store.js'

const RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel>
  <title>示例频道 &amp; 副标题</title>
  <item>
    <title>较早的一条</title>
    <link>https://example.com/a</link>
    <pubDate>Mon, 02 Nov 2026 08:00:00 +0800</pubDate>
    <description>简单的摘要</description>
    <guid>a-1</guid>
  </item>
  <item>
    <title>较新的一条</title>
    <link>https://example.com/b</link>
    <pubDate>Wed, 04 Nov 2026 09:30:00 +0800</pubDate>
    <description><![CDATA[<p>带标记的摘要 &amp; 含一个字面量 </item> 结束标签</p>]]></description>
    <guid>b-1</guid>
  </item>
</channel></rss>`

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Atom 示例</title>
  <entry>
    <title>只有一条</title>
    <link rel="self" href="https://example.com/self"/>
    <link rel="alternate" href="https://example.com/entry"/>
    <updated>2026-11-05T10:00:00Z</updated>
    <summary>摘要文本</summary>
    <id>tag:example.com,2026:1</id>
  </entry>
</feed>`

test('parseFeed 读出频道标题并按时间从新到旧排列', () => {
  const parsed = parseFeed(RSS)
  assert.equal(parsed.title, '示例频道 & 副标题')
  assert.equal(parsed.items.length, 2)
  assert.equal(parsed.items[0].title, '较新的一条')
  assert.equal(parsed.items[1].title, '较早的一条')
  assert.ok(parsed.items[0].publishedAt > parsed.items[1].publishedAt)
})

test('CDATA 里的字面量 </item> 不会提前截断条目', () => {
  const parsed = parseFeed(RSS)
  const fresh = parsed.items.find((item) => item.title === '较新的一条')
  assert.ok(fresh.summary.includes('含一个字面量'))
  assert.ok(fresh.summary.includes('结束标签'))
  assert.ok(!fresh.summary.includes('<p>'), '标记应被剥离')
})

test('解码命名实体与数字实体', () => {
  assert.equal(decodeEntities('a &amp; b'), 'a & b')
  assert.equal(decodeEntities('&#8212;'), '—')
  assert.equal(decodeEntities('&#x2014;'), '—')
  assert.equal(decodeEntities('&unknown;'), '&unknown;')
})

test('Atom 优先取 rel=alternate 的链接', () => {
  const parsed = parseFeed(ATOM)
  assert.equal(parsed.title, 'Atom 示例')
  assert.equal(parsed.items[0].link, 'https://example.com/entry')
  assert.equal(parsed.items[0].guid, 'tag:example.com,2026:1')
  assert.equal(parsed.items[0].summary, '摘要文本')
})

test('缺少标题的条目用占位标题', () => {
  const parsed = parseFeed('<rss><channel><item><link>https://e.com/x</link></item></channel></rss>')
  assert.equal(parsed.items[0].title, '(untitled)')
})

test('摘要超过上限时截断并加省略号', () => {
  const long = 'x'.repeat(SUMMARY_CHARS + 50)
  const parsed = parseFeed(`<rss><channel><item><title>t</title><description>${long}</description></item></channel></rss>`)
  assert.equal(parsed.items[0].summary.length, SUMMARY_CHARS + 1)
  assert.ok(parsed.items[0].summary.endsWith('…'))
})

test('单个源的条目数有上限', () => {
  const items = Array.from({ length: MAX_ITEMS_PER_FEED + 20 }, (_, index) => (
    `<item><title>${index}</title><link>https://e.com/${index}</link><pubDate>Mon, 02 Nov 2026 08:00:00 +0000</pubDate></item>`
  )).join('')
  const parsed = parseFeed(`<rss><channel>${items}</channel></rss>`)
  assert.equal(parsed.items.length, MAX_ITEMS_PER_FEED)
})

test('normalizeFeedUrl 只放行 http(s)', () => {
  assert.equal(normalizeFeedUrl(' https://example.com/feed '), 'https://example.com/feed')
  assert.equal(normalizeFeedUrl('ftp://example.com/feed'), null)
  assert.equal(normalizeFeedUrl('example.com/feed'), null)
  assert.equal(normalizeFeedUrl(''), null)
  assert.equal(normalizeFeedUrl(42), null)
})

test('looksLikeFeed 区分 XML 源和 HTML 页面', () => {
  assert.equal(looksLikeFeed(RSS), true)
  assert.equal(looksLikeFeed(ATOM), true)
  assert.equal(looksLikeFeed('<!doctype html><html><body>hi</body></html>'), false)
})

test('feedId 稳定且为十二位十六进制', () => {
  const a = feedId('https://example.com/feed')
  assert.match(a, /^[0-9a-f]{12}$/)
  assert.equal(a, feedId('https://example.com/feed'))
  assert.notEqual(a, feedId('https://example.com/other'))
})
