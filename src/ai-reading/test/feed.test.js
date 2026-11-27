import assert from 'node:assert/strict'
import test from 'node:test'

import { MAX_FEEDS, addFeed, collectItems, fetchFeed, removeFeed } from '../core/feed.js'

const GOOD = `<?xml version="1.0"?>
<rss version="2.0"><channel><title>抓取测试</title>
  <item><title>一号</title><link>https://example.com/1</link><pubDate>Wed, 04 Nov 2026 09:30:00 +0800</pubDate><description>一</description></item>
  <item><title>二号</title><link>https://example.com/2</link><pubDate>Tue, 03 Nov 2026 09:30:00 +0800</pubDate><description>二</description></item>
</channel></rss>`

/** A fetch stand-in: one URL maps to one canned response. */
function fakeFetch(routes) {
  const calls = []
  const impl = async (url) => {
    calls.push(url)
    const route = routes[url]
    if (route === undefined) return { ok: false, status: 404, text: async () => '' }
    return { ok: route.ok !== false, status: route.status ?? 200, text: async () => route.body ?? '' }
  }
  return { impl, calls }
}

test('addFeed 抓一次、取源自身的标题、返回新列表', async () => {
  const { impl, calls } = fakeFetch({ 'https://example.com/feed': { body: GOOD } })
  const result = await addFeed([], 'https://example.com/feed', { fetchImpl: impl })
  assert.equal(result.added, true)
  assert.equal(result.feeds.length, 1)
  assert.equal(result.feed.title, '抓取测试')
  assert.match(result.feed.id, /^[0-9a-f]{12}$/)
  assert.deepEqual(calls, ['https://example.com/feed'])
})

test('addFeed 对重复订阅返回 added:false 且不写第二行', async () => {
  const { impl } = fakeFetch({ 'https://example.com/feed': { body: GOOD } })
  const first = await addFeed([], 'https://example.com/feed', { fetchImpl: impl })
  const second = await addFeed(first.feeds, 'https://example.com/feed', { fetchImpl: impl })
  assert.equal(second.added, false)
  assert.equal(second.feeds.length, 1)
  assert.equal(second.feed.id, first.feed.id)
})

test('addFeed 拒绝非 http(s) 地址', async () => {
  const { impl } = fakeFetch({})
  await assert.rejects(
    addFeed([], 'example.com/feed', { fetchImpl: impl }),
    (error) => error.status === 400 && error.code === 'ERR_URL',
  )
})

test('addFeed 拒绝 HTML 页面并给出 ERR_NOT_FEED', async () => {
  const { impl } = fakeFetch({ 'https://example.com/page': { body: '<!doctype html><html><body>hi</body></html>' } })
  await assert.rejects(
    addFeed([], 'https://example.com/page', { fetchImpl: impl }),
    (error) => error.status === 422 && error.code === 'ERR_NOT_FEED',
  )
})

test('addFeed 把上游 HTTP 失败转成 502', async () => {
  const { impl } = fakeFetch({ 'https://example.com/feed': { ok: false, status: 503 } })
  await assert.rejects(
    addFeed([], 'https://example.com/feed', { fetchImpl: impl }),
    (error) => error.status === 502 && error.code === 'ERR_FETCH',
  )
})

test('订阅数到上限后拒绝新增', async () => {
  const { impl } = fakeFetch({ 'https://example.com/new': { body: GOOD } })
  const full = Array.from({ length: MAX_FEEDS }, (_, index) => ({ id: `id${index}`, url: `https://example.com/${index}` }))
  await assert.rejects(
    addFeed(full, 'https://example.com/new', { fetchImpl: impl }),
    (error) => error.status === 409,
  )
})

test('fetchFeed 保留已存的标题，不覆盖成源里的标题', async () => {
  const { impl } = fakeFetch({ 'https://example.com/feed': { body: GOOD } })
  const result = await fetchFeed({ id: 'x', url: 'https://example.com/feed', title: '我起的名字' }, { fetchImpl: impl })
  assert.equal(result.feedTitle, '我起的名字')
  assert.equal(result.items.length, 2)
})

test('collectItems 合并多个源，单个失败不影响其它源', async () => {
  const { impl } = fakeFetch({
    'https://example.com/good': { body: GOOD },
    'https://example.com/bad': { ok: false, status: 500 },
  })
  const feeds = [
    { id: 'g', url: 'https://example.com/good' },
    { id: 'b', url: 'https://example.com/bad' },
  ]
  const merged = await collectItems(feeds, { fetchImpl: impl })
  assert.equal(merged.items.length, 2)
  assert.equal(merged.errors.length, 1)
  assert.equal(merged.errors[0].feedId, 'b')
  assert.ok(merged.fetchedAt > 0)
  assert.equal(merged.items[0].title, '一号')
})

test('removeFeed 只删指定行', () => {
  const feeds = [{ id: 'a', url: 'https://a' }, { id: 'b', url: 'https://b' }]
  assert.deepEqual(removeFeed(feeds, 'a').map((feed) => feed.id), ['b'])
  assert.equal(removeFeed(feeds, 'zzz').length, 2)
})
