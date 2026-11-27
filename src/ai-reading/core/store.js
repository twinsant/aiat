/**
 * Subscription store — framework free.
 *
 * One JSON file holds the feed list. The path is a parameter rather than a
 * module-level constant, so a test can point it at a temporary directory and a
 * future non-DSH host can put it anywhere it likes.
 * @module aiat-reading/store
 */

import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** On-disk schema version. */
export const STORE_VERSION = 1

/**
 * Default store location, honouring a relocated DSH home.
 * @param env - environment to read `DSH_HOME` from.
 * @param home - fallback home directory.
 * @returns absolute path of the subscription file.
 */
export function defaultStorePath(env = process.env, home = homedir()) {
  const root = env.DSH_HOME ?? join(home, '.dsh')
  return join(root, 'ai-reading', 'feeds.json')
}

/**
 * Stable identifier for one feed URL.
 * @param url - normalised feed URL.
 * @returns twelve hex characters.
 */
export function feedId(url) {
  return createHash('sha1').update(url).digest('hex').slice(0, 12)
}

/**
 * Read the subscription list, tolerating a missing or damaged store.
 * @param file - store path.
 * @returns the valid rows; malformed rows are dropped.
 */
export function readFeeds(file = defaultStorePath()) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    const feeds = Array.isArray(parsed?.feeds) ? parsed.feeds : []
    return feeds.filter((feed) => typeof feed?.id === 'string' && typeof feed?.url === 'string')
  } catch {
    return []
  }
}

/**
 * Replace the subscription list on disk.
 * @param feeds - the complete new list.
 * @param file - store path.
 */
export function writeFeeds(feeds, file = defaultStorePath()) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify({ version: STORE_VERSION, feeds }, null, 2)}\n`, 'utf8')
}
