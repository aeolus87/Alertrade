/**
 * On-disk layout of a paper bot (every JSON write is atomic: temp file + rename):
 *
 *   <dataDir>/paper/<botId>/config.json         what the bot trades (BotConfig)
 *   <dataDir>/paper/<botId>/state.json          simulator snapshot + committed window ranges (BotState)
 *   <dataDir>/paper/<botId>/status.json         heartbeat / equity / positions / metrics (BotStatus)
 *   <dataDir>/paper/<botId>/events.jsonl        one BotEvent per line, append-only
 *   <dataDir>/paper/<botId>/candles/<SYMBOL>-<interval>.json   rolling windows, rows [t, o, h, l, c, v]
 *   <dataDir>/paper/<botId>/bot.lock            pid of the process driving the bot
 *   <dataDir>/paper/_archive/<botId>-<timestamp>/   reset bots (never deleted)
 *
 * Commit order: events are appended, then window files, then state.json, then status.json. state.json
 * records the events byte length and each window's [first, last] range, so a crash between writes is
 * repaired on load (uncommitted event lines truncated, window files sliced to the committed range).
 */
import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs'
import {
  appendFile,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  truncate,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import { resolveDataDir } from '../data/store.js'
import type { Candle, Interval } from '../types.js'
import type { BotEvent } from './types.js'

export const ARCHIVE_DIR = '_archive'
const BOT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

export interface BotPaths {
  root: string
  dir: string
  config: string
  state: string
  status: string
  events: string
  lock: string
  candles: string
}

export function validateBotId(botId: string): string {
  if (!BOT_ID.test(botId)) {
    throw new Error(
      `Invalid bot id '${botId}': use 1-64 letters, digits, '.', '_' or '-', starting with a letter or digit`,
    )
  }
  return botId
}

export function paperRoot(dataDir?: string): string {
  return path.join(resolveDataDir(dataDir), 'paper')
}

export function botPaths(botId: string, dataDir?: string): BotPaths {
  validateBotId(botId)
  const root = paperRoot(dataDir)
  const dir = path.join(root, botId)
  return {
    root,
    dir,
    config: path.join(dir, 'config.json'),
    state: path.join(dir, 'state.json'),
    status: path.join(dir, 'status.json'),
    events: path.join(dir, 'events.jsonl'),
    lock: path.join(dir, 'bot.lock'),
    candles: path.join(dir, 'candles'),
  }
}

export function windowFile(paths: BotPaths, symbol: string, interval: Interval): string {
  return path.join(paths.candles, `${symbol}-${interval}.json`)
}

function isNotFound(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'ENOENT'
}

export async function writeFileAtomic(file: string, content: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  try {
    await writeFile(tmp, content)
    await rename(tmp, file)
  } catch (err) {
    await rm(tmp, { force: true })
    throw err
  }
}

export async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`)
}

export async function readJsonOrNull<T>(file: string): Promise<T | null> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (err) {
    if (isNotFound(err)) return null
    throw err
  }
  try {
    return JSON.parse(text) as T
  } catch (err) {
    throw new Error(`Corrupt JSON in ${file}`, { cause: err })
  }
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/** Append events as JSON lines; returns the bytes written. */
export async function appendEvents(file: string, events: readonly BotEvent[]): Promise<number> {
  if (events.length === 0) return 0
  const text = events.map((e) => JSON.stringify(e)).join('\n') + '\n'
  await mkdir(path.dirname(file), { recursive: true })
  await appendFile(file, text)
  return Buffer.byteLength(text)
}

/**
 * Cut events.jsonl back to the committed byte length (drops lines written after the last state
 * commit, e.g. by a crash mid-cycle). Returns the resulting file size.
 */
export async function truncateEvents(file: string, committedBytes: number): Promise<number> {
  let size: number
  try {
    size = (await stat(file)).size
  } catch (err) {
    if (isNotFound(err)) return 0
    throw err
  }
  if (size > committedBytes) {
    await truncate(file, committedBytes)
    return committedBytes
  }
  return size
}

/** The last `limit` events (all when limit is undefined), oldest first. */
export async function readEventsFile(file: string, limit?: number): Promise<BotEvent[]> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (err) {
    if (isNotFound(err)) return []
    throw err
  }
  const lines = text.split('\n').filter((l) => l.trim() !== '')
  const picked = limit === undefined ? lines : lines.slice(Math.max(0, lines.length - limit))
  return picked.map((line, i) => {
    try {
      return JSON.parse(line) as BotEvent
    } catch (err) {
      throw new Error(`Corrupt event line ${i + 1} (of the last ${picked.length}) in ${file}`, {
        cause: err,
      })
    }
  })
}

// ---------------------------------------------------------------------------
// Rolling windows
// ---------------------------------------------------------------------------

export async function writeWindowFile(file: string, candles: readonly Candle[]): Promise<void> {
  const rows = candles.map((c) =>
    JSON.stringify([c.openTime, c.open, c.high, c.low, c.close, c.volume]),
  )
  await writeFileAtomic(file, `[\n${rows.join(',\n')}\n]\n`)
}

export async function readWindowFile(file: string): Promise<Candle[] | null> {
  const raw = await readJsonOrNull<unknown>(file)
  if (raw === null) return null
  if (!Array.isArray(raw)) throw new Error(`Corrupt window file ${file}: expected an array of rows`)
  return raw.map((row, i) => {
    if (
      !Array.isArray(row) ||
      row.length !== 6 ||
      !row.every((v) => typeof v === 'number' && Number.isFinite(v))
    ) {
      throw new Error(`Corrupt window file ${file}: row ${i} is not [openTime, o, h, l, c, v]`)
    }
    const [openTime, open, high, low, close, volume] = row as number[]
    return { openTime, open, high, low, close, volume }
  })
}

// ---------------------------------------------------------------------------
// Lock (one process per bot)
// ---------------------------------------------------------------------------

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    // EPERM: the process exists but belongs to another user.
    return (err as { code?: unknown }).code === 'EPERM'
  }
}

interface LockInfo {
  pid: number
  startedAt: string
}

export function readLock(file: string): LockInfo | null {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (err) {
    if (isNotFound(err)) return null
    throw err
  }
  try {
    const info = JSON.parse(text) as LockInfo | null
    return info !== null && typeof info.pid === 'number' ? info : null
  } catch (err) {
    // A torn lock file (crash while writing it) holds no live owner.
    if (err instanceof SyntaxError) return null
    throw err
  }
}

/** Live owner of the lock, or null when the lock is free or stale. */
export function lockOwner(file: string): number | null {
  const info = readLock(file)
  return info !== null && isProcessAlive(info.pid) ? info.pid : null
}

/** Take the bot lock; throws when another live process (or this one) already holds it. */
export function acquireLock(file: string, now: () => number): () => void {
  for (let attempt = 0; attempt < 2; attempt++) {
    let fd: number
    try {
      fd = openSync(file, 'wx')
    } catch (err) {
      if ((err as { code?: unknown }).code !== 'EEXIST') throw err
      const owner = lockOwner(file)
      if (owner !== null) {
        throw new Error(`Bot is already running (pid ${owner}); lock ${file}`)
      }
      unlinkSync(file) // stale: its process is gone
      continue
    }
    try {
      writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: new Date(now()).toISOString() }))
    } finally {
      closeSync(fd)
    }
    return () => {
      const info = readLock(file)
      if (info !== null && info.pid === process.pid && existsSync(file)) unlinkSync(file)
    }
  }
  throw new Error(`Could not acquire lock ${file}`)
}

// ---------------------------------------------------------------------------
// Listing and archiving
// ---------------------------------------------------------------------------

export async function listBotIds(dataDir?: string): Promise<string[]> {
  const root = paperRoot(dataDir)
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (err) {
    if (isNotFound(err)) return []
    throw err
  }
  const ids: string[] = []
  for (const e of entries) {
    if (!e.isDirectory() || e.name === ARCHIVE_DIR || !BOT_ID.test(e.name)) continue
    if (existsSync(path.join(root, e.name, 'config.json'))) ids.push(e.name)
  }
  return ids.sort()
}

/** 20261208T101500Z */
export function archiveStamp(t: number): string {
  return new Date(t)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
}

/** Move the bot folder to <paper>/_archive/<botId>-<timestamp>; never deletes. Returns the new path. */
export async function archiveBotDir(paths: BotPaths, botId: string, t: number): Promise<string> {
  const archive = path.join(paths.root, ARCHIVE_DIR)
  await mkdir(archive, { recursive: true })
  let target = path.join(archive, `${botId}-${archiveStamp(t)}`)
  for (let n = 2; existsSync(target); n++)
    target = path.join(archive, `${botId}-${archiveStamp(t)}-${n}`)
  await rename(paths.dir, target)
  return target
}
