/**
 * Binance USDⓈ-M perpetual daily klines from the public data archive
 * (data.binance.vision/data/futures/um/monthly/klines/<SYMBOL>/1d). Needed to price the perp leg
 * of a spot-vs-perp trade (the basis), next to the funding history in ./funding.ts.
 *
 * Same handling as the funding archive: SHA-256 checked zips, every bar inside its month, a
 * changed month is an error. Stored apart from the spot candle store (data/perp/binance-um/1d/
 * <SYMBOL>.json), so no spot run or cross-feed check ever sees perp prices by accident.
 */
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import type { Candle } from '../types.js'
import {
  ARCHIVE_BASE_URL,
  listS3,
  parseKlineCsv,
  readZip,
  verifyChecksum,
  type Limiter,
} from './binance-archive.js'
import type { HttpClient } from './http.js'
import { resolveDataDir } from './store.js'

export const PERP_KLINES_PREFIX = 'data/futures/um/monthly/klines/'
export const PERP_KLINES_SOURCE_LABEL =
  'binance-archive:data.binance.vision/data/futures/um/monthly/klines/1d'

export interface PerpKlineFile {
  symbol: string
  month: string
  key: string
  url: string
  checksumUrl: string
  size: number
}

export interface StoredPerpKlines {
  schemaVersion: 1
  kind: 'perp-klines'
  exchange: 'binance-um'
  symbol: string
  interval: '1d'
  source: string
  /** Month → SHA-256 of its zip. */
  months: Record<string, string>
  candles: Candle[]
}

const KEY = /^data\/futures\/um\/monthly\/klines\/([^/]+)\/1d\/\1-1d-(\d{4}-\d{2})\.zip$/

export function parsePerpKlineKey(key: string): { symbol: string; month: string } | null {
  const m = KEY.exec(key)
  return m ? { symbol: m[1], month: m[2] } : null
}

/** Every symbol with a monthly perp klines folder (delisted included). */
export async function listPerpKlineSymbols(
  http: HttpClient,
  options: { listUrl?: string } = {},
): Promise<string[]> {
  const { prefixes } = await listS3(http, PERP_KLINES_PREFIX, options)
  return prefixes
    .map((p) => p.slice(PERP_KLINES_PREFIX.length).replace(/\/$/, ''))
    .filter((s) => s.length > 0)
    .sort()
}

export async function listPerpKlineFiles(
  http: HttpClient,
  symbol: string,
  options: { listUrl?: string; baseUrl?: string } = {},
): Promise<{ files: PerpKlineFile[]; missingChecksum: string[] }> {
  const baseUrl = options.baseUrl ?? ARCHIVE_BASE_URL
  const { objects } = await listS3(http, `${PERP_KLINES_PREFIX}${symbol}/1d/`, options)
  const keys = new Set(objects.map((o) => o.key))
  const files: PerpKlineFile[] = []
  const missingChecksum: string[] = []
  for (const o of objects) {
    const parts = parsePerpKlineKey(o.key)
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

export async function fetchPerpKlineMonth(
  http: HttpClient,
  file: PerpKlineFile,
  limiter?: Limiter,
): Promise<{ file: PerpKlineFile; sha256: string; candles: Candle[]; partialBars: number[] }> {
  const limited = <T>(fn: () => Promise<T>) => (limiter ? limiter.run(fn) : fn())
  const name = path.posix.basename(file.key)
  const [zip, checksum] = await Promise.all([
    limited(() => http.getBytes(file.url, 'application/zip')),
    limited(() => http.getText(file.checksumUrl, 'text/plain')),
  ])
  const sha256 = verifyChecksum(zip, checksum, name)
  const entries = readZip(zip).filter((e) => !e.name.endsWith('/'))
  if (entries.length !== 1) throw new Error(`${name}: expected one CSV, found ${entries.length}`)
  const parsed = parseKlineCsv(entries[0].data.toString('utf8'), '1d', `${name}:${entries[0].name}`)
  for (const c of parsed.candles) {
    if (new Date(c.openTime).toISOString().slice(0, 7) !== file.month) {
      throw new Error(`${name}: bar ${new Date(c.openTime).toISOString()} is outside ${file.month}`)
    }
  }
  return { file, sha256, candles: parsed.candles, partialBars: parsed.partialBars }
}

export function perpKlinesPath(symbol: string, dataDir?: string): string {
  if (!/^[A-Z0-9]{2,30}$/.test(symbol)) throw new Error(`Invalid symbol '${symbol}'`)
  return path.join(resolveDataDir(dataDir), 'perp', 'binance-um', '1d', `${symbol}.json`)
}

export async function readPerpKlines(
  symbol: string,
  dataDir?: string,
): Promise<StoredPerpKlines | null> {
  try {
    const doc = JSON.parse(
      await readFile(perpKlinesPath(symbol, dataDir), 'utf8'),
    ) as StoredPerpKlines
    if (doc.kind !== 'perp-klines' || doc.symbol !== symbol) {
      throw new Error(`${perpKlinesPath(symbol, dataDir)}: not perp klines for ${symbol}`)
    }
    return doc
  } catch (err) {
    if ((err as { code?: string }).code === 'ENOENT') return null
    throw err
  }
}

export function mergePerpKlines(
  previous: StoredPerpKlines | null,
  symbol: string,
  months: ReadonlyArray<{ month: string; sha256: string; candles: readonly Candle[] }>,
): StoredPerpKlines {
  const doc: StoredPerpKlines = previous
    ? { ...previous, months: { ...previous.months }, candles: [...previous.candles] }
    : {
        schemaVersion: 1,
        kind: 'perp-klines',
        exchange: 'binance-um',
        symbol,
        interval: '1d',
        source: PERP_KLINES_SOURCE_LABEL,
        months: {},
        candles: [],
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
    doc.candles.push(...m.candles)
  }
  const byTime = new Map<number, Candle>()
  for (const c of doc.candles) {
    const seen = byTime.get(c.openTime)
    if (seen && (seen.close !== c.close || seen.open !== c.open)) {
      throw new Error(`${symbol}: two different bars at ${new Date(c.openTime).toISOString()}`)
    }
    byTime.set(c.openTime, c)
  }
  doc.candles = [...byTime.values()].sort((a, b) => a.openTime - b.openTime)
  return doc
}

export async function writePerpKlines(doc: StoredPerpKlines, dataDir?: string): Promise<string> {
  const file = perpKlinesPath(doc.symbol, dataDir)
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
