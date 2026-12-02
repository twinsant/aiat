/**
 * Attention log — framework free.
 *
 * One JSON line per reading slice, appended to `attention.jsonl` beside the
 * subscription store. JSON Lines because the writer is a reader closing a
 * panel: an append must be cheap, must never rewrite earlier facts, and must
 * lose at most the slice in flight if the process dies.
 *
 * "Attention" here is the time a person actually had the article in front of
 * them: a slice counts as active only while the reader is open, the page is in
 * front, and the pointer or keyboard moved recently. Silence past
 * {@link IDLE_THRESHOLD_MS} becomes idle time instead.
 * @module aiat-reading/attention
 */

import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { normalizeFeedUrl } from './parse.js'

/** On-disk schema version. */
export const ATTENTION_VERSION = 1

/** How much of the log tail a summary reads back, so a long log stays cheap. */
export const ATTENTION_READ_BYTES = 2 * 1024 * 1024

/** Pointer/keyboard silence that stops counting as attention. */
export const IDLE_THRESHOLD_MS = 60_000

/** Cap on one reported slice, so a sleeping clock cannot inflate a day. */
export const ATTENTION_MAX_SLICE_MS = 6 * 60 * 60 * 1000

/** Cap on the reported idle threshold, for the same reason. */
export const IDLE_THRESHOLD_MAX_MS = 10 * 60 * 1000

/** Cap on the reported article length, so a bogus page cannot skew a speed. */
export const ARTICLE_CHARS_MAX = 2_000_000

/** Active time below this makes a words-per-minute figure meaningless. */
export const MIN_SPEED_MS = 3_000

/**
 * Attention log path for a given store file.
 * @param storePath - the subscription store, whose directory is reused.
 * @returns absolute path of the log.
 */
export function attentionFile(storePath) {
  return join(dirname(storePath), 'attention.jsonl')
}

/**
 * Normalize one reported slice.
 *
 * Every field is attacker-controlled in the sense that a page script can post
 * it, so durations are clamped to a sane range and the URL is restricted to
 * http(s) instead of being stored verbatim.
 * @param body - the posted summary.
 * @param now - clock used for missing timestamps.
 * @returns the record to append; unknown fields are dropped.
 */
export function normalizeAttention(body, now = Date.now()) {
  const clamp = (value, max) => {
    const numeric = Number(value)
    return Number.isFinite(numeric) && numeric >= 0 ? Math.min(Math.round(numeric), max) : 0
  }
  const iso = (value, fallback) => {
    const stamp = typeof value === 'string' ? Date.parse(value) : Number.NaN
    return new Date(Number.isFinite(stamp) ? stamp : fallback).toISOString()
  }
  return {
    v: ATTENTION_VERSION,
    at: iso(body?.at, now),
    openedAt: iso(body?.openedAt, now),
    url: normalizeFeedUrl(body?.url) ?? '',
    title: typeof body?.title === 'string' ? body.title.slice(0, 300) : '',
    feedId: typeof body?.feedId === 'string' ? body.feedId.slice(0, 64) : '',
    activeMs: clamp(body?.activeMs, ATTENTION_MAX_SLICE_MS),
    idleMs: clamp(body?.idleMs, ATTENTION_MAX_SLICE_MS),
    wallMs: clamp(body?.wallMs, ATTENTION_MAX_SLICE_MS),
    idleThresholdMs: clamp(body?.idleThresholdMs, IDLE_THRESHOLD_MAX_MS),
    // Length of the article this slice belongs to, reported by the reader after
    // it fetched the text. Kept on every slice so a summary needs no second store.
    chars: clamp(body?.chars, ARTICLE_CHARS_MAX),
    reason: typeof body?.reason === 'string' ? body.reason.slice(0, 32) : 'close',
  }
}

/**
 * Append one record as a JSON line.
 * @param record - a normalized record.
 * @param file - log path; its directory is created when missing.
 * @returns the file written.
 */
export function appendAttention(record, file) {
  mkdirSync(dirname(file), { recursive: true })
  appendFileSync(file, `${JSON.stringify(record)}\n`, 'utf8')
  return file
}

/**
 * Read back the recent log tail.
 *
 * Only the tail is parsed: the question a list asks is "how long has this been
 * read", and the newest slices answer it. A log longer than the budget loses old
 * totals rather than slowing every panel load, and a torn first or last line is
 * dropped instead of failing the read.
 * @param file - log path.
 * @param options - byte budget for the tail.
 * @returns parsed records, oldest first.
 */
export function readAttention(file, { maxBytes = ATTENTION_READ_BYTES } = {}) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return []
  }
  const truncated = text.length > maxBytes
  const tail = truncated ? text.slice(text.length - maxBytes) : text
  const lines = tail.split('\n')
  // The slice began mid-line when truncated; that fragment is not a record.
  if (truncated) lines.shift()
  const records = []
  for (const line of lines) {
    const trimmed = line.trim()
    if (trimmed === '') continue
    try {
      const parsed = JSON.parse(trimmed)
      if (parsed !== null && typeof parsed === 'object') records.push(parsed)
    } catch {
      // a half-written line is expected while a reader is closing a panel
    }
  }
  return records
}

/**
 * Fold records into one entry per URL.
 * @param records - records from {@link readAttention}.
 * @returns map of URL to accumulated attention.
 */
export function summarizeAttention(records) {
  const byUrl = new Map()
  for (const record of records) {
    const url = typeof record?.url === 'string' ? record.url : ''
    if (url === '') continue
    const entry = byUrl.get(url) ?? {
      activeMs: 0, idleMs: 0, sessions: 0, lastAt: '', chars: 0, activeMsWithChars: 0,
    }
    const activeMs = Number(record.activeMs) || 0
    const chars = Number(record.chars) || 0
    entry.activeMs += activeMs
    entry.idleMs += Number(record.idleMs) || 0
    entry.sessions += 1
    entry.chars = Math.max(entry.chars, chars)
    // Speed divides by the time spent on slices that actually knew the length;
    // a slice recorded before the article was fetched has no denominator to give.
    if (chars > 0) entry.activeMsWithChars += activeMs
    if (typeof record.at === 'string' && record.at > entry.lastAt) entry.lastAt = record.at
    byUrl.set(url, entry)
  }
  for (const entry of byUrl.values()) {
    // Speed needs a denominator that means something: below a few seconds the
    // number swings wildly, so it stays 0 and the UI shows nothing.
    entry.charsPerMinute = entry.chars > 0 && entry.activeMsWithChars >= MIN_SPEED_MS
      ? Math.round(entry.chars / (entry.activeMsWithChars / 60_000))
      : 0
  }
  return byUrl
}
