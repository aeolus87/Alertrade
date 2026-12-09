/**
 * Binance public data archive (data.binance.vision): monthly kline zips for every spot pair that
 * ever traded, delisted pairs included, so a universe can be built without survivorship bias.
 *
 *  - Symbols and files come from the bucket's S3 listing (paginated XML, followed by marker).
 *  - Each month is a zip holding one header-less CSV: openTime, open, high, low, close, volume,
 *    closeTime, quoteVolume, trades, takerBuyBase, takerBuyQuote, ignore. Files from 2025 on use
 *    MICROSECOND timestamps; everything is normalised to milliseconds.
 *  - Every zip is checked against its .CHECKSUM (sha256) and its CRC-32 before parsing.
 *  - Bars go into the normal candle store. Where the store already holds a bar (e.g. the majors
 *    downloaded from the REST API), the archive bar must be identical, field for field; any
 *    difference aborts that symbol's merge (OverlapMismatchError) instead of overwriting.
 *  - Resumable: an `archive-ledger.json` next to the year files records every month merged (with
 *    its sha256, S3 size and ETag); later runs skip those months unless the listing changed.
 *
 * No dependencies: zip entries are inflated with node:zlib.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { crc32, inflateRawSync } from 'node:zlib'
import { INTERVAL_MS, type Candle, type Interval } from '../types.js'
import { HttpClient } from './http.js'
import type { CandleSource } from './source.js'
import {
  mergeCandles,
  readManifest,
  readStoredRows,
  seriesDir,
  seriesLabel,
  type SeriesKey,
  type SeriesManifest,
} from './store.js'
import { isAligned } from './time.js'

export const ARCHIVE_BASE_URL = 'https://data.binance.vision'
export const ARCHIVE_LIST_URL = 'https://s3-ap-northeast-1.amazonaws.com/data.binance.vision'
export const ARCHIVE_SPOT_MONTHLY_PREFIX = 'data/spot/monthly/klines/'
export const ARCHIVE_SOURCE_LABEL = 'binance-archive:data.binance.vision/data/spot/monthly/klines'
export const ARCHIVE_LEDGER = 'archive-ledger.json'
/** Hard cap on simultaneous archive requests (be polite to the public bucket). */
export const ARCHIVE_MAX_CONCURRENCY = 8

/** An HttpClient for the archive: no per-request spacing (concurrency is capped instead). */
export function createArchiveHttp(
  options: { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> } = {},
): HttpClient {
  return new HttpClient({
    name: 'binance-archive',
    minIntervalMs: 0,
    maxRetries: 6,
    baseDelayMs: 1000,
    fetch: options.fetch,
    sleep: options.sleep,
  })
}

// ---------------------------------------------------------------------------
// Concurrency
// ---------------------------------------------------------------------------

/** A counting semaphore: `run(fn)` waits for one of `max` slots. */
export class Limiter {
  private active = 0
  private readonly queue: Array<() => void> = []

  constructor(readonly max: number) {
    if (!Number.isInteger(max) || max < 1) throw new Error(`Limiter: max must be ≥ 1 (got ${max})`)
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((resolve) => this.queue.push(resolve))
    this.active++
    try {
      return await fn()
    } finally {
      this.active--
      this.queue.shift()?.()
    }
  }
}

/** Map with at most `concurrency` calls in flight; results in input order. */
export async function mapPool<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await fn(items[i], i)
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))
  return out
}

// ---------------------------------------------------------------------------
// S3 listing
// ---------------------------------------------------------------------------

export interface S3Object {
  key: string
  size: number
  etag: string
}

export interface S3ListingPage {
  prefixes: string[]
  objects: S3Object[]
  isTruncated: boolean
  /** NextMarker, or the last key / prefix of the page when S3 omits it. */
  nextMarker: string | null
}

function xmlDecode(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function tag(block: string, name: string): string | null {
  const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(block)
  return m ? xmlDecode(m[1]) : null
}

/** Parse one ListBucketResult page (S3 ListObjects v1). */
export function parseS3Listing(xml: string): S3ListingPage {
  if (!/<ListBucketResult[\s>]/.test(xml)) {
    throw new Error(`S3 listing: not a ListBucketResult: ${xml.slice(0, 200)}`)
  }
  const prefixes: string[] = []
  for (const m of xml.matchAll(/<CommonPrefixes>([\s\S]*?)<\/CommonPrefixes>/g)) {
    const p = tag(m[1], 'Prefix')
    if (p !== null) prefixes.push(p)
  }
  const objects: S3Object[] = []
  for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const key = tag(m[1], 'Key')
    if (key === null) continue
    objects.push({
      key,
      size: Number(tag(m[1], 'Size') ?? NaN),
      etag: (tag(m[1], 'ETag') ?? '').replace(/"/g, ''),
    })
  }
  const isTruncated = tag(xml, 'IsTruncated') === 'true'
  const last = [...prefixes, ...objects.map((o) => o.key)].sort().pop() ?? null
  const nextMarker = isTruncated ? (tag(xml, 'NextMarker') ?? last) : null
  return { prefixes, objects, isTruncated, nextMarker }
}

/** Every common prefix and object under `prefix` (delimiter '/'), following the pagination. */
export async function listS3(
  http: HttpClient,
  prefix: string,
  options: { listUrl?: string; maxPages?: number } = {},
): Promise<{ prefixes: string[]; objects: S3Object[]; pages: number }> {
  const listUrl = options.listUrl ?? ARCHIVE_LIST_URL
  const maxPages = options.maxPages ?? 1000
  const prefixes: string[] = []
  const objects: S3Object[] = []
  let marker = ''
  for (let page = 1; page <= maxPages; page++) {
    const params = new URLSearchParams({ delimiter: '/', prefix })
    if (marker) params.set('marker', marker)
    const parsed = parseS3Listing(await http.getText(`${listUrl}?${params}`, 'application/xml'))
    prefixes.push(...parsed.prefixes)
    objects.push(...parsed.objects)
    if (!parsed.isTruncated) return { prefixes, objects, pages: page }
    if (parsed.nextMarker === null || parsed.nextMarker <= marker) {
      throw new Error(`S3 listing of ${prefix}: pagination did not advance past '${marker}'`)
    }
    marker = parsed.nextMarker
  }
  throw new Error(`S3 listing of ${prefix}: more than ${maxPages} pages`)
}

/** Every symbol with a spot monthly klines folder (any quote asset, delisted included). */
export async function listArchiveSymbols(
  http: HttpClient,
  options: { listUrl?: string } = {},
): Promise<string[]> {
  const { prefixes } = await listS3(http, ARCHIVE_SPOT_MONTHLY_PREFIX, options)
  return prefixes
    .map((p) => p.slice(ARCHIVE_SPOT_MONTHLY_PREFIX.length).replace(/\/$/, ''))
    .filter((s) => s.length > 0)
    .sort()
}

export interface ArchiveFile {
  symbol: string
  interval: Interval
  /** 'YYYY-MM'. */
  month: string
  key: string
  url: string
  checksumUrl: string
  size: number
  etag: string
}

const MONTHLY_KEY = /^data\/spot\/monthly\/klines\/([^/]+)\/([^/]+)\/\1-\2-(\d{4}-\d{2})\.zip$/

/** 'data/spot/monthly/klines/BTCUSDT/1d/BTCUSDT-1d-2024-01.zip' → its parts, else null. */
export function parseMonthlyKey(
  key: string,
): { symbol: string; interval: string; month: string } | null {
  const m = MONTHLY_KEY.exec(key)
  return m ? { symbol: m[1], interval: m[2], month: m[3] } : null
}

/** The monthly zips of one symbol and interval, by month (each must have a .CHECKSUM listed). */
export async function listMonthlyFiles(
  http: HttpClient,
  symbol: string,
  interval: Interval,
  options: { listUrl?: string; baseUrl?: string } = {},
): Promise<{ files: ArchiveFile[]; missingChecksum: string[] }> {
  const baseUrl = options.baseUrl ?? ARCHIVE_BASE_URL
  const prefix = `${ARCHIVE_SPOT_MONTHLY_PREFIX}${symbol}/${interval}/`
  const { objects } = await listS3(http, prefix, options)
  const keys = new Set(objects.map((o) => o.key))
  const files: ArchiveFile[] = []
  const missingChecksum: string[] = []
  for (const o of objects) {
    const parts = parseMonthlyKey(o.key)
    if (!parts || parts.symbol !== symbol || parts.interval !== interval) continue
    if (!keys.has(`${o.key}.CHECKSUM`)) {
      missingChecksum.push(parts.month)
      continue
    }
    files.push({
      symbol,
      interval,
      month: parts.month,
      key: o.key,
      url: `${baseUrl}/${o.key}`,
      checksumUrl: `${baseUrl}/${o.key}.CHECKSUM`,
      size: o.size,
      etag: o.etag,
    })
  }
  files.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))
  return { files, missingChecksum }
}

// ---------------------------------------------------------------------------
// Zip
// ---------------------------------------------------------------------------

export interface ZipEntry {
  name: string
  data: Buffer
}

const EOCD_SIG = 0x06054b50
const CENTRAL_SIG = 0x02014b50
const LOCAL_SIG = 0x04034b50

/**
 * Entries of a zip file, located through the central directory (sizes there are always set, even
 * when the local header defers them to a data descriptor), each inflated from its local-file
 * entry and checked against its CRC-32 and uncompressed size. Stored (0) and deflate (8) only;
 * no ZIP64, no encryption.
 */
export function readZip(buf: Buffer): ZipEntry[] {
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocd = i
      break
    }
  }
  if (eocd < 0)
    throw new Error('zip: end-of-central-directory record not found (truncated download?)')
  const count = buf.readUInt16LE(eocd + 10)
  const cdSize = buf.readUInt32LE(eocd + 12)
  const cdOffset = buf.readUInt32LE(eocd + 16)
  if (cdOffset === 0xffffffff || count === 0xffff) throw new Error('zip: ZIP64 is not supported')
  if (cdOffset + cdSize > eocd) throw new Error('zip: central directory lies outside the file')
  const entries: ZipEntry[] = []
  let p = cdOffset
  for (let k = 0; k < count; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CENTRAL_SIG) {
      throw new Error(`zip: bad central directory entry ${k}`)
    }
    const flags = buf.readUInt16LE(p + 8)
    const method = buf.readUInt16LE(p + 10)
    const crc = buf.readUInt32LE(p + 16)
    const compSize = buf.readUInt32LE(p + 20)
    const size = buf.readUInt32LE(p + 24)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const localOffset = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    p += 46 + nameLen + extraLen + commentLen
    if (flags & 0x1) throw new Error(`zip: ${name} is encrypted`)
    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== LOCAL_SIG) {
      throw new Error(`zip: bad local header for ${name}`)
    }
    const dataStart =
      localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28)
    if (dataStart + compSize > buf.length) throw new Error(`zip: ${name} is truncated`)
    const raw = buf.subarray(dataStart, dataStart + compSize)
    let data: Buffer
    if (method === 0) data = Buffer.from(raw)
    else if (method === 8) data = inflateRawSync(raw)
    else throw new Error(`zip: ${name} uses unsupported compression method ${method}`)
    if (data.length !== size) {
      throw new Error(`zip: ${name} inflated to ${data.length} bytes, expected ${size}`)
    }
    if (crc32(data) >>> 0 !== crc >>> 0) throw new Error(`zip: CRC-32 mismatch for ${name}`)
    entries.push({ name, data })
  }
  return entries
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

/** Above this a timestamp is in microseconds (ms values for 1970–5138 stay below 1e14). */
const MICROSECOND_THRESHOLD = 1e14

/** Archive timestamps → ms: microsecond values (2025+ files) are divided by 1000 (floored). */
export function normalizeArchiveTime(t: number): number {
  return t >= MICROSECOND_THRESHOLD ? Math.floor(t / 1000) : t
}

export interface ParsedKlines {
  candles: Candle[]
  /** Bars whose closeTime is earlier than openTime + interval − 1 ms (a halted or listing day). */
  partialBars: number[]
  /** True when the file used microsecond timestamps. */
  microseconds: boolean
  /** openTimes of rows repeated verbatim in the file (dropped; e.g. AXSUSDT 2026-02-10). */
  duplicateRows: number[]
  /**
   * Zero-volume rows whose closeTime lies before their openTime: flat bars Binance emits after a
   * halt, with the halt time as closeTime (KLAYUSDT 2024-10-30). Kept as flat zero-volume bars,
   * exactly as the REST API returns them.
   */
  phantomBars: number[]
}

function field(cells: string[], i: number, context: string, name: string): number {
  const raw = cells[i]?.trim() ?? ''
  const n = raw === '' ? NaN : Number(raw)
  if (!Number.isFinite(n))
    throw new Error(`${context}: ${name} is not a number (${JSON.stringify(cells[i])})`)
  return n
}

/**
 * Parse one archive kline CSV. A header line (first cell not a number) is skipped. Every bar must
 * be on the UTC interval grid with closeTime inside its interval; rows must ascend. A row that
 * repeats the previous row verbatim is dropped (and listed); a repeated openTime with different
 * values is an error. Timestamps are normalised per value (one file can mix ms and µs).
 */
export function parseKlineCsv(text: string, interval: Interval, context: string): ParsedKlines {
  const ms = INTERVAL_MS[interval]
  const candles: Candle[] = []
  const partialBars: number[] = []
  const duplicateRows: number[] = []
  const phantomBars: number[] = []
  let microseconds = false
  let previousLine = ''
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (line === '') continue
    const cells = line.split(',')
    if (
      candles.length === 0 &&
      i === lines.findIndex((l) => l.trim() !== '') &&
      !/^\d/.test(cells[0].trim())
    ) {
      continue // header row
    }
    const where = `${context} line ${i + 1}`
    if (line === previousLine) {
      duplicateRows.push(normalizeArchiveTime(field(cells, 0, where, 'openTime')))
      continue
    }
    previousLine = line
    if (cells.length < 7) throw new Error(`${where}: expected ≥ 7 columns, got ${cells.length}`)
    const rawOpen = field(cells, 0, where, 'openTime')
    const rawClose = field(cells, 6, where, 'closeTime')
    if (rawOpen >= MICROSECOND_THRESHOLD) microseconds = true
    const openTime = normalizeArchiveTime(rawOpen)
    const closeTime = normalizeArchiveTime(rawClose)
    if (!isAligned(openTime, interval)) {
      throw new Error(`${where}: openTime ${openTime} is not on the UTC ${interval} grid`)
    }
    const volume = field(cells, 5, where, 'volume')
    if (closeTime < openTime && volume === 0) phantomBars.push(openTime)
    else if (closeTime < openTime || closeTime > openTime + ms - 1) {
      throw new Error(`${where}: closeTime ${closeTime} is outside the bar opened at ${openTime}`)
    } else if (closeTime < openTime + ms - 1) partialBars.push(openTime)
    const prev = candles[candles.length - 1]
    if (prev && openTime <= prev.openTime) {
      throw new Error(`${where}: openTime ${openTime} does not ascend (previous ${prev.openTime})`)
    }
    candles.push({
      openTime,
      open: field(cells, 1, where, 'open'),
      high: field(cells, 2, where, 'high'),
      low: field(cells, 3, where, 'low'),
      close: field(cells, 4, where, 'close'),
      volume,
    })
  }
  return { candles, partialBars, microseconds, duplicateRows, phantomBars }
}

// ---------------------------------------------------------------------------
// Checksums
// ---------------------------------------------------------------------------

export class ChecksumError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ChecksumError'
  }
}

export function sha256Hex(buf: Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex')
}

/** '<64 hex>  <file name>' → the lowercase hash; checks the file name when given. */
export function parseChecksumFile(text: string, expectedName?: string): string {
  const m = /^\s*([0-9a-fA-F]{64})\s+\*?(\S+)\s*$/m.exec(text)
  if (!m) throw new ChecksumError(`malformed CHECKSUM file: ${JSON.stringify(text.slice(0, 120))}`)
  if (expectedName !== undefined && m[2] !== expectedName) {
    throw new ChecksumError(`CHECKSUM names ${m[2]}, expected ${expectedName}`)
  }
  return m[1].toLowerCase()
}

/** Throws ChecksumError unless sha256(buf) equals the CHECKSUM file's hash. Returns the hash. */
export function verifyChecksum(buf: Uint8Array, checksumText: string, name?: string): string {
  const expected = parseChecksumFile(checksumText, name)
  const actual = sha256Hex(buf)
  if (actual !== expected) {
    throw new ChecksumError(
      `sha256 mismatch for ${name ?? 'file'}: got ${actual}, CHECKSUM says ${expected}`,
    )
  }
  return actual
}

export interface ArchiveMonth {
  file: ArchiveFile
  sha256: string
  parsed: ParsedKlines
}

/** Download one monthly zip and its CHECKSUM, verify both, unzip and parse the single CSV. */
export async function fetchArchiveMonth(
  http: HttpClient,
  file: ArchiveFile,
  limiter?: Limiter,
): Promise<ArchiveMonth> {
  const limited = <T>(fn: () => Promise<T>) => (limiter ? limiter.run(fn) : fn())
  const name = path.posix.basename(file.key)
  const [zip, checksum] = await Promise.all([
    limited(() => http.getBytes(file.url, 'application/zip')),
    limited(() => http.getText(file.checksumUrl, 'text/plain')),
  ])
  const sha256 = verifyChecksum(zip, checksum, name)
  const entries = readZip(zip).filter((e) => !e.name.endsWith('/'))
  if (entries.length !== 1)
    throw new Error(`${name}: expected one CSV in the zip, found ${entries.length}`)
  const parsed = parseKlineCsv(
    entries[0].data.toString('utf8'),
    file.interval,
    `${name}:${entries[0].name}`,
  )
  const month = file.month
  for (const c of parsed.candles) {
    if (new Date(c.openTime).toISOString().slice(0, 7) !== month) {
      throw new Error(`${name}: bar ${new Date(c.openTime).toISOString()} is outside ${month}`)
    }
  }
  return { file, sha256, parsed }
}

// ---------------------------------------------------------------------------
// Store merge with an overlap identity check
// ---------------------------------------------------------------------------

export interface OverlapMismatch {
  openTime: number
  stored: Candle
  incoming: Candle
}

export interface OverlapReport {
  /** Incoming bars whose openTime is already stored. */
  overlap: number
  /** Overlapping bars whose open, high, low or close differ. */
  mismatches: OverlapMismatch[]
  /** Overlapping bars with identical prices but a different volume. */
  volumeMismatches: OverlapMismatch[]
  /** Incoming bars not stored yet. */
  fresh: Candle[]
}

export function compareOverlap(
  stored: readonly Candle[],
  incoming: readonly Candle[],
): OverlapReport {
  const byTime = new Map<number, Candle>()
  for (const c of stored) byTime.set(c.openTime, c)
  const mismatches: OverlapMismatch[] = []
  const volumeMismatches: OverlapMismatch[] = []
  const fresh: Candle[] = []
  let overlap = 0
  for (const c of incoming) {
    const s = byTime.get(c.openTime)
    if (s === undefined) {
      fresh.push(c)
      continue
    }
    overlap++
    if (s.open !== c.open || s.high !== c.high || s.low !== c.low || s.close !== c.close) {
      mismatches.push({ openTime: c.openTime, stored: s, incoming: c })
    } else if (s.volume !== c.volume) {
      volumeMismatches.push({ openTime: c.openTime, stored: s, incoming: c })
    }
  }
  return { overlap, mismatches, volumeMismatches, fresh }
}

export class OverlapMismatchError extends Error {
  constructor(
    readonly key: SeriesKey,
    readonly mismatches: OverlapReport['mismatches'],
  ) {
    const fmt = (c: Candle) => `[${c.open}, ${c.high}, ${c.low}, ${c.close}, ${c.volume}]`
    super(
      `${seriesLabel(key)}: ${mismatches.length} archive bar(s) have other prices than the stored series; nothing merged. ` +
        mismatches
          .slice(0, 3)
          .map(
            (m) =>
              `${new Date(m.openTime).toISOString().slice(0, 10)} stored ${fmt(m.stored)} vs archive ${fmt(m.incoming)}`,
          )
          .join('; '),
    )
    this.name = 'OverlapMismatchError'
  }
}

function sourceLabel(previous: SeriesManifest | null): string {
  if (!previous || previous.source === ARCHIVE_SOURCE_LABEL) return ARCHIVE_SOURCE_LABEL
  return previous.source.includes(ARCHIVE_SOURCE_LABEL)
    ? previous.source
    : `${previous.source} + ${ARCHIVE_SOURCE_LABEL}`
}

export interface ArchiveMergeResult {
  added: number
  overlap: number
  /** openTimes where the stored bar was kept although the archive's volume differs. */
  volumeMismatches: number[]
  manifest: SeriesManifest | null
}

/**
 * Merge archive bars without ever changing a stored bar. Overlapping bars must have identical
 * open, high, low and close, else OverlapMismatchError and nothing is written. A bar whose prices
 * match but whose volume differs keeps the stored bar and is reported (the REST API and the
 * archive disagree on volume on a few days, e.g. 2021-01-11 and 2021-01-21). Only bars not
 * stored yet are added.
 */
export async function mergeArchiveCandles(
  key: SeriesKey,
  candles: readonly Candle[],
  meta: { coveredFrom?: number },
  dataDir?: string,
): Promise<ArchiveMergeResult> {
  if (candles.length === 0)
    return {
      added: 0,
      overlap: 0,
      volumeMismatches: [],
      manifest: await readManifest(key, dataDir),
    }
  let lo = candles[0].openTime
  let hi = candles[0].openTime
  for (const c of candles) {
    if (c.openTime < lo) lo = c.openTime
    if (c.openTime > hi) hi = c.openTime
  }
  const stored = await readStoredRows(key, { start: lo, end: hi + 1 }, dataDir)
  const report = compareOverlap(stored, candles)
  if (report.mismatches.length > 0) throw new OverlapMismatchError(key, report.mismatches)
  const previous = await readManifest(key, dataDir)
  const volumeMismatches = report.volumeMismatches.map((m) => m.openTime)
  if (report.fresh.length === 0)
    return { added: 0, overlap: report.overlap, volumeMismatches, manifest: previous }
  const result = await mergeCandles(
    key,
    report.fresh,
    { source: sourceLabel(previous), coveredFrom: meta.coveredFrom },
    dataDir,
  )
  return {
    added: result.added,
    overlap: report.overlap,
    volumeMismatches,
    manifest: result.manifest,
  }
}

// ---------------------------------------------------------------------------
// Negative (wrapped) volumes
// ---------------------------------------------------------------------------

export const REST_VOLUME_REPAIR_LABEL = 'negative archive volumes replaced by the REST bar'

export interface VolumeRepairResult {
  /** openTimes whose stored bar was replaced by the REST API's (identical prices). */
  repaired: number[]
  /** Bars left as they were, with the reason. */
  failed: Array<{ openTime: number; reason: string }>
}

/**
 * The archive has a few bars with a negative base volume: it kept the volume as a signed 64-bit
 * count of 1e-8 units, which wraps above ~9.22e10 units (BTTUSDT 2019-01-31 stores
 * −61596941261.0955 where the REST API has 122870499476 = that + 2^64 × 1e-8). A volume can't be
 * negative and the data-quality gate rejects such bars, so each one is replaced by the REST API's
 * bar for the same day, but only when its open, high, low and close are identical; otherwise it is
 * left and reported. Nothing else is touched.
 */
export async function repairNegativeVolumes(o: {
  symbol: string
  interval: Interval
  source: CandleSource
  dataDir?: string
}): Promise<VolumeRepairResult> {
  const key: SeriesKey = { exchange: 'binance', symbol: o.symbol, interval: o.interval }
  const result: VolumeRepairResult = { repaired: [], failed: [] }
  const negative = (await readStoredRows(key, undefined, o.dataDir)).filter((c) => c.volume < 0)
  if (negative.length === 0) return result
  const ms = INTERVAL_MS[o.interval]
  const replacements: Candle[] = []
  for (const bar of negative) {
    const rest: Candle[] = []
    for await (const page of o.source.pages({
      symbol: o.symbol,
      interval: o.interval,
      start: bar.openTime,
      end: bar.openTime + ms,
    })) {
      rest.push(...page.candles)
    }
    const r = rest.find((c) => c.openTime === bar.openTime)
    if (!r) result.failed.push({ openTime: bar.openTime, reason: 'the REST API has no bar' })
    else if (
      r.open !== bar.open ||
      r.high !== bar.high ||
      r.low !== bar.low ||
      r.close !== bar.close
    )
      result.failed.push({ openTime: bar.openTime, reason: 'the REST bar has different prices' })
    else if (!(r.volume >= 0))
      result.failed.push({ openTime: bar.openTime, reason: 'the REST volume is not ≥ 0 either' })
    else replacements.push(r)
  }
  if (replacements.length > 0) {
    const previous = await readManifest(key, o.dataDir)
    const label = previous?.source ?? ARCHIVE_SOURCE_LABEL
    await mergeCandles(
      key,
      replacements,
      {
        source: label.includes(REST_VOLUME_REPAIR_LABEL)
          ? label
          : `${label} (${REST_VOLUME_REPAIR_LABEL})`,
      },
      o.dataDir,
    )
    result.repaired = replacements.map((c) => c.openTime)
  }
  return result
}

// ---------------------------------------------------------------------------
// Ledger (resumability)
// ---------------------------------------------------------------------------

export interface LedgerMonth {
  sha256: string
  size: number
  etag: string
  bars: number
  partialBars: number
  duplicateRows: number
  phantomBars: number
}

export interface ArchiveLedger {
  version: 1
  source: string
  months: Record<string, LedgerMonth>
}

export async function readLedger(key: SeriesKey, dataDir?: string): Promise<ArchiveLedger> {
  const file = path.join(seriesDir(key, dataDir), ARCHIVE_LEDGER)
  try {
    const raw = JSON.parse(await readFile(file, 'utf8')) as ArchiveLedger
    if (raw?.version !== 1 || typeof raw.months !== 'object' || raw.months === null) {
      throw new Error(`Corrupt archive ledger ${file}`)
    }
    return raw
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { version: 1, source: ARCHIVE_SOURCE_LABEL, months: {} }
    }
    throw err
  }
}

async function writeLedger(key: SeriesKey, ledger: ArchiveLedger, dataDir?: string): Promise<void> {
  const file = path.join(seriesDir(key, dataDir), ARCHIVE_LEDGER)
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  try {
    const months = Object.fromEntries(
      Object.entries(ledger.months).sort(([a], [b]) => (a < b ? -1 : 1)),
    )
    await writeFile(tmp, `${JSON.stringify({ ...ledger, months }, null, 2)}\n`)
    await rename(tmp, file)
  } catch (err) {
    await rm(tmp, { force: true })
    throw err
  }
}

// ---------------------------------------------------------------------------
// One series
// ---------------------------------------------------------------------------

export interface ArchiveSeriesOptions {
  symbol: string
  interval: Interval
  /** Inclusive; months before this one are not fetched. */
  start: number
  /** Exclusive; months starting at or after this are not fetched (default: no limit). */
  end?: number
  http: HttpClient
  limiter?: Limiter
  dataDir?: string
  listUrl?: string
  baseUrl?: string
}

export interface ArchiveSeriesResult {
  symbol: string
  /** Monthly files listed in [start, end). */
  listed: number
  /** Months skipped because the ledger already has them (same size and ETag). */
  skipped: number
  downloaded: number
  /** Bars added to the store / bars that were already stored (and matched exactly). */
  added: number
  overlap: number
  /** Stored bars kept although the archive's volume differs (prices identical). */
  volumeMismatches: number[]
  partialBars: number[]
  duplicateRows: number[]
  phantomBars: number[]
  microsecondFiles: number
  missingChecksum: string[]
  firstMonth: string | null
  lastMonth: string | null
  manifest: SeriesManifest | null
}

/** [start, end) of a 'YYYY-MM' month in UTC ms. */
export function monthRange(month: string): { start: number; end: number } {
  const [y, m] = month.split('-').map(Number)
  return { start: Date.UTC(y, m - 1, 1), end: Date.UTC(y, m, 1) }
}

/**
 * Fetch every monthly zip of one symbol not in its ledger, verify, parse and merge them (overlap
 * identity enforced), then record the months in the ledger. All-or-nothing per call: if any month
 * fails, nothing is merged and the next run retries.
 */
export async function downloadArchiveSeries(o: ArchiveSeriesOptions): Promise<ArchiveSeriesResult> {
  const key: SeriesKey = { exchange: 'binance', symbol: o.symbol, interval: o.interval }
  const limited = <T>(fn: () => Promise<T>) => (o.limiter ? o.limiter.run(fn) : fn())
  const { files: all, missingChecksum } = await limited(() =>
    listMonthlyFiles(o.http, o.symbol, o.interval, { listUrl: o.listUrl, baseUrl: o.baseUrl }),
  )
  const files = all.filter((f) => {
    const r = monthRange(f.month)
    return r.end > o.start && (o.end === undefined || r.start < o.end)
  })
  const ledger = await readLedger(key, o.dataDir)
  const todo = files.filter((f) => {
    const done = ledger.months[f.month]
    return !(done && done.size === f.size && done.etag === f.etag)
  })
  const months = await Promise.all(todo.map((f) => fetchArchiveMonth(o.http, f, o.limiter)))
  const candles: Candle[] = []
  const partialBars: number[] = []
  const duplicateRows: number[] = []
  const phantomBars: number[] = []
  let microsecondFiles = 0
  for (const m of months) {
    candles.push(
      ...m.parsed.candles.filter(
        (c) => c.openTime >= o.start && (o.end === undefined || c.openTime < o.end),
      ),
    )
    partialBars.push(...m.parsed.partialBars)
    duplicateRows.push(...m.parsed.duplicateRows)
    phantomBars.push(...m.parsed.phantomBars)
    if (m.parsed.microseconds) microsecondFiles++
  }
  candles.sort((a, b) => a.openTime - b.openTime)
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].openTime === candles[i - 1].openTime) {
      throw new Error(
        `${seriesLabel(key)}: bar ${candles[i].openTime} appears in two monthly files`,
      )
    }
  }
  let added = 0
  let overlap = 0
  let volumeMismatches: number[] = []
  let manifest = await readManifest(key, o.dataDir)
  if (candles.length > 0) {
    const merged = await mergeArchiveCandles(key, candles, { coveredFrom: o.start }, o.dataDir)
    added = merged.added
    overlap = merged.overlap
    volumeMismatches = merged.volumeMismatches
    manifest = merged.manifest
  }
  if (months.length > 0) {
    for (const m of months) {
      ledger.months[m.file.month] = {
        sha256: m.sha256,
        size: m.file.size,
        etag: m.file.etag,
        bars: m.parsed.candles.length,
        partialBars: m.parsed.partialBars.length,
        duplicateRows: m.parsed.duplicateRows.length,
        phantomBars: m.parsed.phantomBars.length,
      }
    }
    // A ledger only makes sense next to stored bars (an all-empty symbol has no series dir).
    if (manifest) await writeLedger(key, ledger, o.dataDir)
  }
  return {
    symbol: o.symbol,
    listed: files.length,
    skipped: files.length - todo.length,
    downloaded: months.length,
    added,
    overlap,
    volumeMismatches,
    partialBars,
    duplicateRows,
    phantomBars,
    microsecondFiles,
    missingChecksum,
    firstMonth: files[0]?.month ?? null,
    lastMonth: files[files.length - 1]?.month ?? null,
    manifest,
  }
}
