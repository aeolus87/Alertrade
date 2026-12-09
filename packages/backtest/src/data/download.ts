/**
 * Incremental downloader. The store is kept contiguous: a download backfills from the requested
 * start up to the first stored bar (only if that range was never fetched) and resumes forward
 * from the last stored bar up to `end` (default now). Internal gaps are exchange outages and
 * are left as gaps. Intervals an exchange can't serve natively (coinbase 4h / 1w) are built by
 * resampling the stored finer series, keeping complete buckets only.
 */
import { INTERVAL_MS, type Interval } from '../types.js'
import { resampleDetailed, resampleSources } from './resample.js'
import { canonicalSymbol, type CandlePage, type CandleSource } from './source.js'
import { createSource } from './sources.js'
import {
  mergeCandles,
  normalizeCandles,
  readManifest,
  readStoredRows,
  seriesLabel,
  type SeriesKey,
  type SeriesManifest,
} from './store.js'
import { alignUp, bucketStart, parseTime } from './time.js'
import type { Candle } from '../types.js'

export const SOURCE_LABEL: Record<SeriesKey['exchange'], string> = {
  binance: 'binance:data-api.binance.vision/api/v3/klines',
  coinbase: 'coinbase:api.exchange.coinbase.com/products/candles',
  mexc: 'mexc:api.mexc.com/api/v3/klines',
}

export type DownloadEvent =
  | { type: 'range'; key: SeriesKey; start: number; end: number; mode: 'backfill' | 'forward' }
  | { type: 'page'; key: SeriesKey; page: CandlePage; fetched: number; requests: number }
  | { type: 'derive'; key: SeriesKey; from: Interval }

export interface DownloadSeriesOptions extends SeriesKey {
  /** Inclusive; a start before the listing simply begins at the first available bar. */
  start: string | number
  /** Exclusive; default now. Only closed bars are ever stored. */
  end?: string | number
  dataDir?: string
  /** Default: createSource(exchange). Tests inject one built on a mocked fetch. */
  source?: CandleSource
  now?: () => number
  /** Write fetched bars to the store every N bars so an interrupted download resumes (default 20 000). */
  flushEveryBars?: number
  onEvent?: (event: DownloadEvent) => void
}

export interface DownloadSeriesResult {
  key: SeriesKey
  /** New bars written. */
  added: number
  /** null when the exchange returned no closed bars for a series not stored before. */
  manifest: SeriesManifest | null
  requests: number
  /** API rows dropped for falling outside the requested window (the MEXC "recent data" quirk). */
  outOfWindow: number
  /** Set for resampled series: the native interval they were built from. */
  derivedFrom?: Interval
  /** Resampled series only: inner buckets dropped because a sub-bar was missing. */
  droppedBuckets?: number
}

export async function downloadSeries(
  options: DownloadSeriesOptions,
): Promise<DownloadSeriesResult> {
  const key: SeriesKey = {
    exchange: options.exchange,
    symbol: canonicalSymbol(options.symbol),
    interval: options.interval,
  }
  const now = options.now ?? Date.now
  const source = options.source ?? createSource(key.exchange, { now })
  if (source.exchange !== key.exchange) {
    throw new Error(`downloadSeries(${seriesLabel(key)}): source is for ${source.exchange}`)
  }
  const startMs = parseTime(options.start, 'start')
  const endMs = Math.min(
    options.end === undefined ? Number.POSITIVE_INFINITY : parseTime(options.end, 'end'),
    now(),
  )
  if (endMs <= startMs)
    throw new Error(`downloadSeries(${seriesLabel(key)}): end must be after start`)

  if (!source.nativeIntervals.includes(key.interval)) {
    return deriveSeries(key, { ...options, source, now }, startMs)
  }

  const { dataDir, onEvent } = options
  const ms = INTERVAL_MS[key.interval]
  const flushEvery = options.flushEveryBars ?? 20_000
  const requestsBefore = source.http.requests
  const label = SOURCE_LABEL[key.exchange]
  const from = alignUp(startMs, key.interval)
  let current = await readManifest(key, dataDir)
  let added = 0
  let outOfWindow = 0
  let fetched = 0

  const pages = async function* (start: number, end: number, mode: 'backfill' | 'forward') {
    onEvent?.({ type: 'range', key, start, end, mode })
    for await (const page of source.pages({
      symbol: key.symbol,
      interval: key.interval,
      start,
      end,
    })) {
      fetched += page.candles.length
      outOfWindow += page.outOfWindow
      onEvent?.({
        type: 'page',
        key,
        page,
        fetched,
        requests: source.http.requests - requestsBefore,
      })
      yield page.candles
    }
  }

  // Backfill before the stored range, all-or-nothing so an interruption can't leave a hole.
  if (current && from < (current.coveredFrom ?? current.first)) {
    const backfill: Candle[] = []
    for await (const candles of pages(from, current.first, 'backfill')) backfill.push(...candles)
    const result = await mergeCandles(key, backfill, { source: label, coveredFrom: from }, dataDir)
    added += result.added
    current = result.manifest
  }

  // Forward from the last stored bar (or the requested start), flushed in chunks.
  const forwardStart = current ? current.last + ms : from
  if (forwardStart < endMs) {
    let buffer: Candle[] = []
    const flush = async () => {
      if (buffer.length === 0) return
      const result = await mergeCandles(
        key,
        buffer,
        { source: label, coveredFrom: current ? undefined : from },
        dataDir,
      )
      added += result.added
      current = result.manifest
      buffer = []
    }
    for await (const candles of pages(forwardStart, endMs, 'forward')) {
      buffer.push(...candles)
      if (buffer.length >= flushEvery) await flush()
    }
    await flush()
  }

  return {
    key,
    added,
    manifest: current,
    requests: source.http.requests - requestsBefore,
    outOfWindow,
  }
}

async function deriveSeries(
  key: SeriesKey,
  options: DownloadSeriesOptions & { source: CandleSource; now: () => number },
  startMs: number,
): Promise<DownloadSeriesResult> {
  const { source, dataDir } = options
  const base = resampleSources(key.interval).find((i) => source.nativeIntervals.includes(i))
  if (!base)
    throw new Error(`${key.exchange} can neither serve nor resample ${key.interval} candles`)
  options.onEvent?.({ type: 'derive', key, from: base })
  const baseResult = await downloadSeries({
    ...options,
    interval: base,
    start: bucketStart(startMs, key.interval),
  })
  const derived = {
    derivedFrom: base,
    requests: baseResult.requests,
    outOfWindow: baseResult.outOfWindow,
  }
  const baseKey: SeriesKey = { ...key, interval: base }
  if (!baseResult.manifest) {
    return {
      key,
      added: 0,
      manifest: await readManifest(key, dataDir),
      droppedBuckets: 0,
      ...derived,
    }
  }
  const fine = normalizeCandles(await readStoredRows(baseKey, undefined, dataDir))
  const { candles, incomplete } = resampleDetailed(fine, base, key.interval)
  const droppedBuckets = incomplete.filter((b) => !b.edge).length
  if (candles.length === 0) {
    return { key, added: 0, manifest: await readManifest(key, dataDir), droppedBuckets, ...derived }
  }
  const result = await mergeCandles(
    key,
    candles,
    { source: `resampled:${key.exchange}:${base}` },
    dataDir,
  )
  return { key, added: result.added, manifest: result.manifest, droppedBuckets, ...derived }
}
