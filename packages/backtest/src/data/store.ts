/**
 * On-disk candle store:
 *   {dataDir}/candles/{exchange}/{symbol}/{interval}/{YYYY}.json   rows [openTime, o, h, l, c, v]
 *   {dataDir}/candles/{exchange}/{symbol}/{interval}/manifest.json
 * dataDir = $ALERTRADE_DATA_DIR, else <repo root>/data (repo root = nearest pnpm-workspace.yaml).
 * Year files are keyed by the UTC year of each bar's openTime. Every write is atomic
 * (temp file + rename); year files are written before the manifest.
 */
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Candle, Exchange, Interval } from '../types.js'
import { resampleDetailed, resampleSources } from './resample.js'
import { EXCHANGES } from './sources.js'
import { alignUp, bucketStart, INTERVALS, isInterval, parseTime, utcYear } from './time.js'

export interface SeriesKey {
  exchange: Exchange
  symbol: string
  interval: Interval
}

export interface SeriesManifest extends SeriesKey {
  /** openTime (ms) of the first and last stored bar. */
  first: number
  last: number
  bars: number
  updatedAt: string
  /** Where the bars came from, e.g. 'binance:/api/v3/klines' or 'resampled:coinbase:1h'. */
  source: string
  /**
   * Earliest start ever requested and fully fetched: no data exists between coveredFrom and
   * `first`, so later downloads only backfill when asked to start before coveredFrom.
   */
  coveredFrom?: number
}

export interface StoredSeries {
  key: SeriesKey
  /** null when the directory holds year files but no manifest (an interrupted first write). */
  manifest: SeriesManifest | null
}

const YEAR_FILE = /^(\d{4})\.json$/
const MANIFEST = 'manifest.json'

export function findRepoRoot(startDir: string = process.cwd()): string | null {
  let dir = path.resolve(startDir)
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

/** Explicit dir > $ALERTRADE_DATA_DIR > <repo root>/data. */
export function resolveDataDir(dataDir?: string): string {
  if (dataDir) return path.resolve(dataDir)
  const fromEnv = process.env.ALERTRADE_DATA_DIR?.trim()
  if (fromEnv) return path.resolve(fromEnv)
  const root =
    findRepoRoot(process.cwd()) ?? findRepoRoot(path.dirname(fileURLToPath(import.meta.url)))
  if (!root)
    throw new Error('Cannot locate the repo root (pnpm-workspace.yaml); set ALERTRADE_DATA_DIR')
  return path.join(root, 'data')
}

export function seriesDir(key: SeriesKey, dataDir?: string): string {
  if (!/^[A-Z0-9]{2,30}$/.test(key.symbol))
    throw new Error(`Invalid canonical symbol '${key.symbol}'`)
  if (!(EXCHANGES as readonly string[]).includes(key.exchange))
    throw new Error(`Unknown exchange '${key.exchange}'`)
  if (!isInterval(key.interval)) throw new Error(`Unknown interval '${key.interval}'`)
  return path.join(resolveDataDir(dataDir), 'candles', key.exchange, key.symbol, key.interval)
}

export function seriesLabel(key: SeriesKey): string {
  return `${key.exchange} ${key.symbol} ${key.interval}`
}

function isNotFound(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'ENOENT'
}

async function readTextOrNull(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch (err) {
    if (isNotFound(err)) return null
    throw err
  }
}

async function writeFileAtomic(file: string, content: string): Promise<void> {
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

function serializeRows(candles: readonly Candle[]): string {
  const rows = candles.map((c) =>
    JSON.stringify([c.openTime, c.open, c.high, c.low, c.close, c.volume]),
  )
  return `[\n${rows.join(',\n')}\n]\n`
}

function parseRows(text: string, file: string): Candle[] {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    throw new Error(`Corrupt candle file ${file}: invalid JSON`, { cause: err })
  }
  if (!Array.isArray(raw)) throw new Error(`Corrupt candle file ${file}: expected an array of rows`)
  return raw.map((row, i) => {
    if (
      !Array.isArray(row) ||
      row.length !== 6 ||
      !row.every((v) => typeof v === 'number' && Number.isFinite(v))
    ) {
      throw new Error(`Corrupt candle file ${file}: row ${i} is not [openTime, o, h, l, c, v]`)
    }
    const [openTime, open, high, low, close, volume] = row as number[]
    return { openTime, open, high, low, close, volume }
  })
}

async function readYearFile(file: string): Promise<Candle[]> {
  const text = await readTextOrNull(file)
  return text === null ? [] : parseRows(text, file)
}

async function listYearFiles(dir: string): Promise<Array<{ year: number; file: string }>> {
  let names: string[]
  try {
    names = await readdir(dir)
  } catch (err) {
    if (isNotFound(err)) return []
    throw err
  }
  return names
    .map((name) => YEAR_FILE.exec(name))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ year: Number(m[1]), file: path.join(dir, m[0]) }))
    .sort((a, b) => a.year - b.year)
}

function parseManifest(text: string, file: string): SeriesManifest {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    throw new Error(`Corrupt manifest ${file}: invalid JSON`, { cause: err })
  }
  const m = raw as Partial<SeriesManifest> | null
  const valid =
    m !== null &&
    typeof m === 'object' &&
    typeof m.exchange === 'string' &&
    typeof m.symbol === 'string' &&
    typeof m.interval === 'string' &&
    isInterval(m.interval) &&
    typeof m.first === 'number' &&
    typeof m.last === 'number' &&
    typeof m.bars === 'number' &&
    typeof m.updatedAt === 'string' &&
    typeof m.source === 'string' &&
    (m.coveredFrom === undefined || typeof m.coveredFrom === 'number')
  if (!valid) throw new Error(`Corrupt manifest ${file}: missing or mistyped fields`)
  return m as SeriesManifest
}

export async function readManifest(
  key: SeriesKey,
  dataDir?: string,
): Promise<SeriesManifest | null> {
  const file = path.join(seriesDir(key, dataDir), MANIFEST)
  const text = await readTextOrNull(file)
  return text === null ? null : parseManifest(text, file)
}

function inRange(range: { start?: number; end?: number } | undefined): (c: Candle) => boolean {
  const start = range?.start ?? Number.NEGATIVE_INFINITY
  const end = range?.end ?? Number.POSITIVE_INFINITY
  return (c) => c.openTime >= start && c.openTime < end
}

/**
 * Stored rows exactly as on disk (year files in order, rows in file order), optionally limited
 * to [start, end). Not de-duplicated: this is what the quality check inspects.
 */
export async function readStoredRows(
  key: SeriesKey,
  range?: { start?: number; end?: number },
  dataDir?: string,
): Promise<Candle[]> {
  const files = await listYearFiles(seriesDir(key, dataDir))
  const minYear =
    range?.start !== undefined && Number.isFinite(range.start) ? utcYear(range.start) : -Infinity
  const maxYear =
    range?.end !== undefined && Number.isFinite(range.end) ? utcYear(range.end - 1) : Infinity
  const keep = inRange(range)
  const out: Candle[] = []
  for (const { year, file } of files) {
    if (year < minYear || year > maxYear) continue
    for (const c of await readYearFile(file)) if (keep(c)) out.push(c)
  }
  return out
}

/** Sort by openTime and drop duplicate openTimes (the later row wins). */
export function normalizeCandles(candles: readonly Candle[]): Candle[] {
  const byTime = new Map<number, Candle>()
  for (const c of candles) byTime.set(c.openTime, c)
  return [...byTime.values()].sort((a, b) => a.openTime - b.openTime)
}

async function summarize(
  dir: string,
): Promise<{ bars: number; first: number | null; last: number | null }> {
  let bars = 0
  let first: number | null = null
  let last: number | null = null
  for (const { file } of await listYearFiles(dir)) {
    for (const c of await readYearFile(file)) {
      bars++
      if (first === null || c.openTime < first) first = c.openTime
      if (last === null || c.openTime > last) last = c.openTime
    }
  }
  return { bars, first, last }
}

export interface MergeMeta {
  source: string
  /** See SeriesManifest.coveredFrom; merged with the previous value by taking the minimum. */
  coveredFrom?: number
}

/**
 * Merge candles into the stored series (same openTime: the incoming bar wins), rewrite only the
 * touched year files, then rewrite the manifest. Returns the number of new bars. With no
 * candles it only records `coveredFrom` on an existing series (a backfill that found nothing).
 */
export async function mergeCandles(
  key: SeriesKey,
  candles: readonly Candle[],
  meta: MergeMeta,
  dataDir?: string,
): Promise<{ added: number; manifest: SeriesManifest }> {
  const dir = seriesDir(key, dataDir)
  const previous = await readManifest(key, dataDir)
  if (candles.length === 0) {
    if (!previous)
      throw new Error(`mergeCandles(${seriesLabel(key)}): nothing to merge into an empty series`)
    const coveredFrom = Math.min(
      previous.coveredFrom ?? previous.first,
      meta.coveredFrom ?? previous.first,
    )
    const manifest: SeriesManifest = {
      ...previous,
      updatedAt: new Date().toISOString(),
      coveredFrom,
    }
    await writeFileAtomic(path.join(dir, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`)
    return { added: 0, manifest }
  }
  const previousBars = previous ? previous.bars : (await summarize(dir)).bars

  const byYear = new Map<number, Candle[]>()
  for (const c of candles) {
    const year = utcYear(c.openTime)
    const list = byYear.get(year)
    if (list) list.push(c)
    else byYear.set(year, [c])
  }
  for (const [year, incoming] of byYear) {
    const file = path.join(dir, `${year}.json`)
    const merged = normalizeCandles([...(await readYearFile(file)), ...incoming])
    await writeFileAtomic(file, serializeRows(merged))
  }

  const { bars, first, last } = await summarize(dir)
  if (first === null || last === null)
    throw new Error(`mergeCandles(${seriesLabel(key)}): store is empty after write`)
  const covered = [previous?.coveredFrom, meta.coveredFrom, first].filter(
    (v): v is number => v !== undefined,
  )
  const manifest: SeriesManifest = {
    exchange: key.exchange,
    symbol: key.symbol,
    interval: key.interval,
    first,
    last,
    bars,
    updatedAt: new Date().toISOString(),
    source: meta.source,
    coveredFrom: Math.min(...covered),
  }
  await writeFileAtomic(path.join(dir, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`)
  return { added: bars - previousBars, manifest }
}

/** Every series directory under {dataDir}/candles, sorted by exchange, symbol, interval. */
export async function listSeries(dataDir?: string): Promise<StoredSeries[]> {
  const root = path.join(resolveDataDir(dataDir), 'candles')
  const out: StoredSeries[] = []
  const dirs = async (dir: string): Promise<string[]> => {
    try {
      return (await readdir(dir, { withFileTypes: true }))
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
    } catch (err) {
      if (isNotFound(err)) return []
      throw err
    }
  }
  for (const exchange of (await dirs(root)).sort()) {
    if (!(EXCHANGES as readonly string[]).includes(exchange)) continue
    for (const symbol of (await dirs(path.join(root, exchange))).sort()) {
      if (!/^[A-Z0-9]{2,30}$/.test(symbol)) continue
      const intervals = (await dirs(path.join(root, exchange, symbol))).filter(isInterval)
      intervals.sort((a, b) => INTERVALS.indexOf(a) - INTERVALS.indexOf(b))
      for (const interval of intervals) {
        const key: SeriesKey = { exchange: exchange as Exchange, symbol, interval }
        const manifest = await readManifest(key, dataDir)
        if (manifest || (await listYearFiles(seriesDir(key, dataDir))).length > 0)
          out.push({ key, manifest })
      }
    }
  }
  return out
}

export interface LoadCandlesOptions extends SeriesKey {
  /** Inclusive; ISO date / date-time (UTC) or ms epoch. */
  start?: string | number
  /** Exclusive; ISO date / date-time (UTC) or ms epoch. */
  end?: string | number
  dataDir?: string
  /** Build the interval from a stored finer one when it isn't stored itself (default true). */
  allowResample?: boolean
}

/**
 * Sorted, de-duplicated candles with start <= openTime < end. If the interval isn't stored but
 * a finer one is (4h←1h, 1d←1h, 1w←1d, …), resamples on the fly, keeping only complete buckets.
 */
export async function loadCandles(options: LoadCandlesOptions): Promise<Candle[]> {
  const key: SeriesKey = {
    exchange: options.exchange,
    symbol: options.symbol,
    interval: options.interval,
  }
  const start = options.start === undefined ? undefined : parseTime(options.start, 'start')
  const end = options.end === undefined ? undefined : parseTime(options.end, 'end')
  if (start !== undefined && end !== undefined && end <= start) {
    throw new Error(`loadCandles(${seriesLabel(key)}): end must be after start`)
  }
  if (await readManifest(key, options.dataDir)) {
    return normalizeCandles(await readStoredRows(key, { start, end }, options.dataDir))
  }
  if (options.allowResample !== false) {
    for (const from of resampleSources(key.interval)) {
      const fineKey: SeriesKey = { ...key, interval: from }
      if (!(await readManifest(fineKey, options.dataDir))) continue
      const fineRange = {
        start: start === undefined ? undefined : bucketStart(start, key.interval),
        end: end === undefined ? undefined : alignUp(end, key.interval),
      }
      const fine = normalizeCandles(await readStoredRows(fineKey, fineRange, options.dataDir))
      return resampleDetailed(fine, from, key.interval).candles.filter(inRange({ start, end }))
    }
  }
  throw new Error(
    `No stored candles for ${seriesLabel(key)} in ${path.join(resolveDataDir(options.dataDir), 'candles')}. ` +
      `Run: pnpm backtest download --exchange ${key.exchange} --symbols ${key.symbol} --intervals ${key.interval} --start <date>`,
  )
}
