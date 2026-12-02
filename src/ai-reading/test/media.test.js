import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  MEDIA_CACHE_MAX_BYTES,
  cachePath,
  contentTypeOf,
  fetchImage,
  findCached,
  imageKey,
  isPrivateAddress,
  mediaDir,
  pruneCache,
  readCached,
  saveImage,
} from '../core/media.js'

/** Minimal fetch stand-in: one image response with the given headers and body. */
function fakeFetch({ status = 200, type = 'image/png', body = Buffer.from([0x89, 0x50, 0x4e, 0x47]), length } = {}) {
  return async () => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (name === 'content-type' ? type : name === 'content-length' ? String(length ?? body.length) : null) },
    arrayBuffer: async () => body,
  })
}

test('isPrivateAddress 认得出内网、回环与链路本地', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '192.168.3.7', '172.20.0.9', '169.254.1.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1']) {
    assert.equal(isPrivateAddress(address), true, address)
  }
  for (const address of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:4700::1111']) {
    assert.equal(isPrivateAddress(address), false, address)
  }
})

test('fetchImage 拒绝解析到内网的主机', async () => {
  await assert.rejects(
    () => fetchImage('https://cdn.example.com/a.png', {
      fetchImpl: fakeFetch(),
      resolve: async () => [{ address: '10.0.0.7', family: 4 }],
    }),
    (error) => error.code === 'ERR_MEDIA_PRIVATE' && error.status === 400,
  )
})

test('fetchImage 拒绝字面内网地址，不发起请求', async () => {
  let called = false
  await assert.rejects(
    () => fetchImage('http://127.0.0.1:3080/moegirl/spend', {
      fetchImpl: async () => { called = true; return fakeFetch()() },
    }),
    (error) => error.code === 'ERR_MEDIA_PRIVATE',
  )
  assert.equal(called, false)
})

test('fetchImage 校验类型与体积', async () => {
  const ok = await fetchImage('https://93.184.216.34/a.png', { fetchImpl: fakeFetch() })
  assert.equal(ok.contentType, 'image/png')
  assert.ok(ok.buffer.byteLength > 0)

  await assert.rejects(
    () => fetchImage('https://93.184.216.34/a.png', { fetchImpl: fakeFetch({ type: 'text/html' }) }),
    (error) => error.code === 'ERR_MEDIA_TYPE',
  )
  await assert.rejects(
    () => fetchImage('https://93.184.216.34/a.png', {
      fetchImpl: fakeFetch({ length: 10 * 1024 * 1024 }),
      maxBytes: 8 * 1024 * 1024,
    }),
    (error) => error.code === 'ERR_MEDIA_LARGE' && error.status === 413,
  )
})

test('缓存按内容寻址：存、查、读一致', () => {
  const dir = mediaDir(join(mkdtempSync(join(tmpdir(), 'aiat-media-')), 'feeds.json'))
  const url = 'https://93.184.216.34/a.png'
  const image = { buffer: Buffer.from([1, 2, 3]), contentType: 'image/png' }
  assert.equal(findCached(dir, url), null)
  const file = saveImage(dir, url, image)
  assert.equal(file, cachePath(dir, url, 'image/png'))
  assert.equal(findCached(dir, url), file)
  assert.deepEqual(readCached(file), image.buffer)
  assert.equal(contentTypeOf(file), 'image/png')
  // 同一个 URL 稳定映射到同一个文件名
  assert.equal(imageKey(url), imageKey(url))
})

test('pruneCache 超出预算时先删最久未用的', () => {
  const dir = mediaDir(join(mkdtempSync(join(tmpdir(), 'aiat-prune-')), 'feeds.json'))
  const big = { buffer: Buffer.alloc(1024), contentType: 'image/png' }
  const first = saveImage(dir, 'https://93.184.216.34/old.png', big)
  const second = saveImage(dir, 'https://93.184.216.34/new.png', big)
  // 把第一个的访问时间调到过去
  const past = new Date(Date.now() - 60_000)
  utimesSync(first, past, past)

  const remaining = pruneCache(dir, { maxBytes: 1536 })
  assert.ok(remaining <= 1536, `remaining ${remaining}`)
  const files = readdirSync(dir)
  assert.equal(files.length, 1)
  assert.deepEqual(readCached(join(dir, files[0])), second === first ? null : readCached(second))
  assert.equal(MEDIA_CACHE_MAX_BYTES > 0, true)
})
