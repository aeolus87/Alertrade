/**
 * Binance USDⓈ-M perpetual funding-rate history from the public data archive
 * (data.binance.vision/data/futures/um/monthly/fundingRate). No key, no account.
 *
 *  - One zip per symbol and month, each with a .CHECKSUM (SHA-256) that must match.
 *  - CSV: calc_time (ms), funding_interval_hours, last_funding_rate (a fraction per interval;
 *    positive = longs pay shorts).
 *  - Stored per symbol at data/funding/binance-um/<SYMBOL>.json: points sorted and de-duplicated,
 *    plus the SHA-256 of every month merged, so a re-download can be checked.
 *
 * Monthly files cover complete months only.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import {
  ARCHIVE_BASE_URL,
  listS3,
  readZip,
  verifyChecksum,
  type Limiter,
} from './binance-archive.js'
import type { HttpClient } from './http.js'
import { resolveDataDir } from './store.js'

export const FUNDING_PREFIX = 'data/futures/um/monthly/fundingRate/'
export const FUNDING_SOURCE_LABEL =
  'binance-archive:data.binance.vision/data/futures/um/monthly/fundingRate'

export interface FundingPoint {
  /** Settlement time, ms. */
  time: number
  /** Rate for the interval as a fraction (0.0001 = 0.01%). Positive: longs pay shorts. */
  rate: number
  intervalHours: number
}

export interface FundingFile {
  symbol: string
  month: string
  key: string
  url: string
  checksumUrl: string
  size: number
}

export interface StoredFunding {
  schemaVersion: 1
  kind: 'funding'
  exchange: 'binance-um'
  symbol: string
  source: string
  /** Month → SHA-256 of its zip. */
  months: Record<string, string>
  points: FundingPoint[]
}

const FUNDING_KEY =
  /^data\/futures\/um\/monthly\/fundingRate\/([^/]+)\/\1-fundingRate-(\d{4}-\d{2})\.zip$/

export function parseFundingKey(key: string): { symbol: string; month: string } | null {
  const m = FUNDING_KEY.exec(key)
  return m ? { symbol: m[1], month: m[2] } : null
}

/** Every symbol with a monthly funding folder (delisted included). */
export async function listFundingSymbols(
  http: HttpClient,
  options: { listUrl?: string } = {},
): Promise<string[]> {
  const { prefixes } = await listS3(http, FUNDING_PREFIX, options)
  return prefixes
    .map((p) => p.slice(FUNDING_PREFIX.length).replace(/\/$/, ''))
    .filter((s) => s.length > 0)
    .sort()
}

/** The monthly funding zips of one symbol (each must have a .CHECKSUM listed). */
export async function listFundingFiles(
  http: HttpClient,
  symbol: string,
  options: { listUrl?: string; baseUrl?: string } = {},
): Promise<{ files: FundingFile[]; missingChecksum: string[] }> {
  const baseUrl = options.baseUrl ?? ARCHIVE_BASE_URL
  const { objects } = await listS3(http, `${FUNDING_PREFIX}${symbol}/`, options)
  const keys = new Set(objects.map((o) => o.key))
  const files: FundingFile[] = []
  const missingChecksum: string[] = []
  for (const o of objects) {
    const parts = parseFundingKey(o.key)
    if (!parts || parts.symbol !== symbol) continue
    if (!keys.has(`${o.key}.CHECKSUM`)) {
      missingChecksum.push(parts.month)
      continue
    }
    files.push({
      symbol,
      month: parts.month,
      key: o.key,
      url: `${baseUrl}/${o.key}`,
      checksumUrl: `${baseUrl}/${o.key}.CHECKSUM`,
      size: o.size,
    })
  }
  files.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))
  return { files, missingChecksum }
}

function num(cell: string | undefined, context: string): number {
  const v = Number(cell)
  if (cell === undefined || cell.trim() === '' || !Number.isFinite(v)) {
    throw new Error(`${context}: not a number: '${cell ?? ''}'`)
  }
  return v
}

/** Parses the archive CSV (header optional). Rejects malformed rows loudly. */
export function parseFundingCsv(text: string, context: string): FundingPoint[] {
  const out: FundingPoint[] = []
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (line === '') continue
    const cells = line.split(',')
    if (i === 0 && !/^\d/.test(cells[0])) continue // header
    if (cells.length < 3) throw new Error(`${context} line ${i + 1}: expected 3 columns`)
    const time = num(cells[0], `${context} line ${i + 1} calc_time`)
    const intervalHours = num(cells[1], `${context} line ${i + 1} funding_interval_hours`)
    const rate = num(cells[2], `${context} line ${i + 1} last_funding_rate`)
    if (!(intervalHours > 0)) throw new Error(`${context} line ${i + 1}: interval must be > 0`)
    if (Math.abs(rate) > 0.05) {
      throw new Error(`${context} line ${i + 1}: |rate| ${rate} > 5% per interval, refusing`)
    }
    out.push({ time, rate, intervalHours })
  }
  return out
}

/** Download one month and its checksum, verify, unzip and parse; every point must be in the month. */
export async function fetchFundingMonth(
  http: HttpClient,
  file: FundingFile,
  limiter?: Limiter,
): Promise<{ file: FundingFile; sha256: string; points: FundingPoint[] }> {
  const limited = <T>(fn: () => Promise<T>) => (limiter ? limiter.run(fn) : fn())
  const name = path.posix.basename(file.key)
  const [zip, checksum] = await Promise.all([
    limited(() => http.getBytes(file.url, 'application/zip')),
    limited(() => http.getText(file.checksumUrl, 'text/plain')),
  ])
  const sha256 = verifyChecksum(zip, checksum, name)
  const entries = readZip(zip).filter((e) => !e.name.endsWith('/'))
  if (entries.length !== 1) throw new Error(`${name}: expected one CSV, found ${entries.length}`)
  const points = parseFundingCsv(entries[0].data.toString('utf8'), `${name}:${entries[0].name}`)
  for (const p of points) {
    if (new Date(p.time).toISOString().slice(0, 7) !== file.month) {
      throw new Error(`${name}: point ${new Date(p.time).toISOString()} is outside ${file.month}`)
    }
  }
  return { file, sha256, points }
}

export function fundingPath(symbol: string, dataDir?: string): string {
  if (!/^[A-Z0-9]{2,30}$/.test(symbol)) throw new Error(`Invalid symbol '${symbol}'`)
  return path.join(resolveDataDir(dataDir), 'funding', 'binance-um', `${symbol}.json`)
}

export async function readFunding(symbol: string, dataDir?: string): Promise<StoredFunding | null> {
  try {
    const doc = JSON.parse(await readFile(fundingPath(symbol, dataDir), 'utf8')) as StoredFunding
    if (doc.kind !== 'funding' || doc.symbol !== symbol) {
      throw new Error(`${fundingPath(symbol, dataDir)}: not a funding file for ${symbol}`)
    }
    return doc
  } catch (err) {
    if ((err as { code?: string }).code === 'ENOENT') return null
    throw err
  }
}

/**
 * Merge downloaded months into the stored file. A month already stored with a different SHA-256
 * is an error (the archive changed under us); identical months are skipped.
 */
export function mergeFunding(
  previous: StoredFunding | null,
  symbol: string,
  months: ReadonlyArray<{ month: string; sha256: string; points: readonly FundingPoint[] }>,
): StoredFunding {
  const doc: StoredFunding = previous
    ? { ...previous, months: { ...previous.months }, points: [...previous.points] }
    : {
        schemaVersion: 1,
        kind: 'funding',
        exchange: 'binance-um',
        symbol,
        source: FUNDING_SOURCE_LABEL,
        months: {},
        points: [],
      }
  for (const m of months) {
    const had = doc.months[m.month]
    if (had !== undefined) {
      if (had !== m.sha256) {
        throw new Error(`${symbol} ${m.month}: archive checksum changed (${had} → ${m.sha256})`)
      }
      continue
    }
    doc.months[m.month] = m.sha256
    doc.points.push(...m.points)
  }
  const byTime = new Map<number, FundingPoint>()
  for (const p of doc.points) {
    const seen = byTime.get(p.time)
    if (seen && seen.rate !== p.rate) {
      throw new Error(`${symbol}: two rates at ${new Date(p.time).toISOString()}`)
    }
    byTime.set(p.time, p)
  }
  doc.points = [...byTime.values()].sort((a, b) => a.time - b.time)
  return doc
}

export async function writeFunding(doc: StoredFunding, dataDir?: string): Promise<string> {
  const file = fundingPath(doc.symbol, dataDir)
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  try {
    await writeFile(tmp, JSON.stringify(doc) + '\n')
    await rename(tmp, file)
  } catch (err) {
    await rm(tmp, { force: true })
    throw err
  }
  return file
}

/** The perpetual that tracks a spot symbol: itself, else a 1000× contract (1000SHIBUSDT). */
export function perpCandidates(spot: string): string[] {
  return [spot, `1000${spot}`, `1M${spot}`]
}
