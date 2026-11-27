import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { STORE_VERSION, defaultStorePath, feedId, readFeeds, writeFeeds } from '../core/store.js'

function tempStore() {
  const dir = mkdtempSync(join(tmpdir(), 'aiat-reading-'))
  const folder = join(dir, 'ai-reading')
  mkdirSync(folder, { recursive: true })
  return { dir, file: join(folder, 'feeds.json') }
}

test('defaultStorePath 跟随 DSH_HOME', () => {
  const custom = defaultStorePath({ DSH_HOME: '/tmp/custom-home' }, '/home/nobody')
  assert.equal(custom, '/tmp/custom-home/ai-reading/feeds.json')
  const fallback = defaultStorePath({}, '/home/nobody')
  assert.equal(fallback, '/home/nobody/.dsh/ai-reading/feeds.json')
})

test('写入后读回，目录自动创建', () => {
  const { dir, file } = tempStore()
  try {
    writeFeeds([{ id: 'abc123abc123', url: 'https://example.com/feed' }], file)
    const feeds = readFeeds(file)
    assert.equal(feeds.length, 1)
    assert.equal(feeds[0].url, 'https://example.com/feed')
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).version, STORE_VERSION)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('存储文件缺失或损坏时返回空列表', () => {
  const { dir, file } = tempStore()
  try {
    assert.deepEqual(readFeeds(file), [])
    writeFileSync(file, '{ not json', 'utf8')
    assert.deepEqual(readFeeds(file), [])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('损坏的行被丢弃，好的行保留', () => {
  const { dir, file } = tempStore()
  try {
    writeFileSync(file, JSON.stringify({
      version: 1,
      feeds: [{ id: 'ok', url: 'https://example.com/feed' }, { id: 7 }, { url: 'x' }, null],
    }), 'utf8')
    assert.equal(readFeeds(file).length, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('feedId 对同一 URL 稳定', () => {
  assert.equal(feedId('https://example.com/feed'), feedId('https://example.com/feed'))
  assert.match(feedId('https://example.com/feed'), /^[0-9a-f]{12}$/)
})
