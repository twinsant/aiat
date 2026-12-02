import assert from 'node:assert/strict'
import { appendFileSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  ARTICLE_CHARS_MAX,
  ATTENTION_MAX_SLICE_MS,
  MIN_SPEED_MS,
  ATTENTION_VERSION,
  IDLE_THRESHOLD_MAX_MS,
  appendAttention,
  attentionFile,
  normalizeAttention,
  readAttention,
  summarizeAttention,
} from '../core/attention.js'

const NOW = Date.parse('2026-11-28T15:30:00.000Z')

test('normalizeAttention 保留正常值并对齐 schema', () => {
  const record = normalizeAttention({
    at: '2026-11-28T15:28:00.000Z',
    openedAt: '2026-11-28T15:26:00.000Z',
    url: 'https://example.com/a',
    title: '标题',
    feedId: 'abc123',
    activeMs: 95_000.4,
    idleMs: 25_000,
    wallMs: 120_000,
    idleThresholdMs: 60_000,
    reason: 'close',
  }, NOW)
  assert.equal(record.v, ATTENTION_VERSION)
  assert.equal(record.at, '2026-11-28T15:28:00.000Z')
  assert.equal(record.openedAt, '2026-11-28T15:26:00.000Z')
  assert.equal(record.activeMs, 95_000)
  assert.equal(record.idleMs, 25_000)
  assert.equal(record.reason, 'close')
})

test('normalizeAttention 钳制越界值，丢弃非 http(s) 链接', () => {
  const record = normalizeAttention({
    url: 'javascript:alert(1)',
    activeMs: 1e12,
    idleMs: -5,
    idleThresholdMs: 1e9,
    reason: 'x'.repeat(100),
  }, NOW)
  assert.equal(record.url, '')
  assert.equal(record.activeMs, ATTENTION_MAX_SLICE_MS)
  assert.equal(record.idleMs, 0)
  assert.equal(record.idleThresholdMs, IDLE_THRESHOLD_MAX_MS)
  assert.equal(record.reason.length, 32)
  // 时间戳缺失时用注入的时钟，而不是 NaN 日期
  assert.equal(record.at, new Date(NOW).toISOString())
})

test('appendAttention 追加 JSONL，一行一条且不覆盖历史', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aiat-attention-'))
  const file = attentionFile(join(dir, 'feeds.json'))
  assert.equal(file, join(dir, 'attention.jsonl'))

  appendAttention(normalizeAttention({ url: 'https://example.com/a', activeMs: 1000 }, NOW), file)
  appendAttention(normalizeAttention({ url: 'https://example.com/b', activeMs: 2000 }, NOW + 60_000), file)

  const lines = readFileSync(file, 'utf8').trim().split('\n')
  assert.equal(lines.length, 2)
  const first = JSON.parse(lines[0])
  const second = JSON.parse(lines[1])
  assert.equal(first.url, 'https://example.com/a')
  assert.equal(second.url, 'https://example.com/b')
  assert.equal(second.activeMs, 2000)
})

test('readAttention 容忍残行与空行，只返回可解析的记录', () => {
  const dir = mkdtempSync(join(tmpdir(), 'aiat-attention-read-'))
  const file = join(dir, 'attention.jsonl')
  appendFileSync(file, '{"url":"https://example.com/a","activeMs":1000,"at":"2026-11-28T10:00:00.000Z"}\n\n')
  appendFileSync(file, '{"url":"https://example.com/a","activeMs":2000,"at"')  // 半行，模拟写入中被读
  assert.equal(readAttention(file).length, 1)
})

test('summarizeAttention 按 URL 累加，跳过无 URL 的记录', () => {
  const records = [
    { url: 'https://example.com/a', activeMs: 1000, idleMs: 100, at: '2026-11-28T10:00:00.000Z' },
    { url: 'https://example.com/a', activeMs: 2500, idleMs: 500, at: '2026-11-28T11:00:00.000Z' },
    { url: 'https://example.com/b', activeMs: 700, idleMs: 0, at: '2026-11-28T09:00:00.000Z' },
    { url: '', activeMs: 999, idleMs: 0, at: '2026-11-28T12:00:00.000Z' },
  ]
  const summary = summarizeAttention(records)
  assert.deepEqual(summary.get('https://example.com/a'), {
    activeMs: 3500, idleMs: 600, sessions: 2, lastAt: '2026-11-28T11:00:00.000Z',
    // 这些记录没有上报字数，所以没有速度
    chars: 0, activeMsWithChars: 0, charsPerMinute: 0,
  })
  assert.equal(summary.get('https://example.com/b').sessions, 1)
  assert.equal(summary.has(''), false)
})

test('readAttention 在文件不存在时返回空数组', () => {
  assert.deepEqual(readAttention(join(tmpdir(), 'aiat-missing-attention.jsonl')), [])
})

test('normalizeAttention 保留字数并钳制上限', () => {
  assert.equal(normalizeAttention({ url: '', chars: 2896 }, NOW).chars, 2896)
  assert.equal(normalizeAttention({ url: '', chars: 1e12 }, NOW).chars, ARTICLE_CHARS_MAX)
  assert.equal(normalizeAttention({ url: '' }, NOW).chars, 0)
})

test('summarizeAttention 字数取最大值，速度按累计有效时间算', () => {
  const summary = summarizeAttention([
    { url: 'https://example.com/a', activeMs: 30_000, chars: 1200, at: '2026-11-28T10:00:00.000Z' },
    { url: 'https://example.com/a', activeMs: 30_000, chars: 1200, at: '2026-11-28T11:00:00.000Z' },
  ])
  const entry = summary.get('https://example.com/a')
  // 两次阅读同一篇：字数不累加（同一条目同一个数），时间累加
  assert.equal(entry.chars, 1200)
  assert.equal(entry.activeMs, 60_000)
  assert.equal(entry.activeMsWithChars, 60_000)
  assert.equal(entry.sessions, 2)
  // 1200 字 / 1 分钟 = 1200 字每分
  assert.equal(entry.charsPerMinute, 1200)
})

test('有效阅读时间太短时不给速度，避免噪声', () => {
  const summary = summarizeAttention([
    { url: 'https://example.com/b', activeMs: MIN_SPEED_MS - 1, chars: 900 },
  ])
  assert.equal(summary.get('https://example.com/b').charsPerMinute, 0)
})

test('速度只用上报了字数的时间做分母', () => {
  const summary = summarizeAttention([
    // 早期片段没有字数（文章还没抓），只贡献时间
    { url: 'https://example.com/c', activeMs: 60_000, chars: 0, at: '2026-11-28T10:00:00.000Z' },
    // 这一段知道长度：1800 字 / 60 秒 = 1800 字每分
    { url: 'https://example.com/c', activeMs: 60_000, chars: 1800, at: '2026-11-28T10:05:00.000Z' },
  ])
  const entry = summary.get('https://example.com/c')
  assert.equal(entry.activeMs, 120_000)
  assert.equal(entry.activeMsWithChars, 60_000)
  assert.equal(entry.chars, 1800)
  assert.equal(entry.charsPerMinute, 1800)
})
