/**
 * Data loading for a run: everything `runBacktest` needs for one strategy on one exchange.
 *
 *  - Base candles for [start, end) plus warm-up bars BEFORE start (at least strategy.warmupBars,
 *    or from the first stored bar when history is shorter). Warm-up bars feed indicators only;
 *    the engine never trades before `start`.
 *  - Every declared higher-timeframe series (stored, or resampled from a finer stored interval),
 *    starting `htfWarmupBars` HTF bars before the base series.
 *  - checkData on every series; the run is refused if any series fails, unless allowBadData.
 *  - A symbol whose base or HTF series is not stored (and cannot be resampled from a finer stored
 *    interval), or that has no base bar inside [start, end), is reported in `skipped` with the
 *    reason and the download command; it is never dropped silently. If no symbol is left the
 *    load throws with every reason.
 *  - dataHash over every series actually used (base + HTF, warm-up included).
 */
import type { Candle } from '@alertrade/core'
import { checkData } from '../data/quality.js'
import { dataHash } from '../data/hash.js'
import { resampleSources } from '../data/resample.js'
import { loadCandles, readManifest } from '../data/store.js'
import { formatBarTime, parseTime } from '../data/time.js'
import type { RunBacktestOptions } from '../engine/run.js'
import {
  INTERVAL_MS,
  type DataQualityReport,
  type EngineConfig,
  type Exchange,
  type Interval,
  type Params,
  type Strategy,
} from '../types.js'

export interface LoadRunDataOptions {
  strategy: Strategy
  exchange: Exchange
  symbols: readonly string[]
  /** Inclusive; ISO date / date-time (UTC) or ms epoch. */
  start: string | number
  /** Exclusive; ISO date / date-time (UTC) or ms epoch. */
  end: string | number
  dataDir?: string
  /** Load and run even when a series fails the quality check (failures stay in the report). */
  allowBadData?: boolean
  /**
   * Base bars to load before `start`. Default max(3 × warmupBars, warmupBars + 100): EMAs and
   * Heikin Ashi converge slowly, so more history than the strict minimum keeps results stable.
   * Never fewer than strategy.warmupBars.
   */
  warmupBars?: number
  /** HTF bars loaded before the first base bar (default 500). */
  htfWarmupBars?: number
}

export interface SkippedSymbol {
  symbol: string
  reason: string
}

export interface LoadedRunData {
  strategy: Strategy
  exchange: Exchange
  /** Symbols that will run (input order, minus skipped ones). */
  symbols: string[]
  skipped: SkippedSymbol[]
  /** As given (for the RunSpec) and as ms. */
  startText: string
  endText: string
  start: number
  end: number
  /** Base candles per symbol, warm-up included, ascending. */
  data: Record<string, Candle[]>
  htfData: Record<string, Partial<Record<Interval, Candle[]>>>
  /** Bars before `start` per symbol (the warm-up actually loaded). */
  warmup: Record<string, number>
  /** One report per series (base and HTF) of every symbol that runs. */
  dataQuality: DataQualityReport[]
  /** Reports with ok = false (only possible with allowBadData). */
  badSeries: DataQualityReport[]
  /** data module's dataHash over every series used, keyed `${symbol}:${interval}`. */
  dataHash: string
}

export class DataQualityError extends Error {
  constructor(readonly reports: DataQualityReport[]) {
    super(
      [
        `Refusing to run: ${reports.length} series failed the data-quality check.`,
        ...reports.map(
          (r) =>
            `  ${r.exchange} ${r.symbol} ${r.interval}: ${r.problems.slice(0, 3).join('; ') || 'not ok'}`,
        ),
        'Fix or re-download the data, or pass --allow-bad-data to run anyway (the report lists the failures).',
      ].join('\n'),
    )
    this.name = 'DataQualityError'
  }
}

export function defaultWarmupBars(strategy: Strategy): number {
  return Math.max(3 * strategy.warmupBars, strategy.warmupBars + 100)
}

/** First index with openTime >= t. */
function lowerBound(candles: readonly Candle[], t: number): number {
  let lo = 0
  let hi = candles.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (candles[mid].openTime < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Stored, or resampleable from a finer stored interval (what loadCandles accepts). */
async function seriesAvailable(
  exchange: Exchange,
  symbol: string,
  interval: Interval,
  dataDir: string | undefined,
): Promise<boolean> {
  for (const iv of [interval, ...resampleSources(interval)]) {
    if (await readManifest({ exchange, symbol, interval: iv }, dataDir)) return true
  }
  return false
}

function notStored(exchange: Exchange, symbol: string, interval: Interval): string {
  return (
    `no stored ${exchange} ${interval} candles (nor a finer interval to resample from); ` +
    `run: pnpm backtest download --exchange ${exchange} --symbols ${symbol} --intervals ${interval} --start <date>`
  )
}

async function loadSeries(
  strategy: Strategy,
  exchange: Exchange,
  symbol: string,
  interval: Interval,
  start: number,
  end: number,
  dataDir: string | undefined,
): Promise<Candle[]> {
  try {
    return await loadCandles({ exchange, symbol, interval, start, end, dataDir })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    throw new Error(`${strategy.id} needs ${exchange} ${symbol} ${interval} candles. ${message}`, {
      cause: err,
    })
  }
}

export async function loadRunData(options: LoadRunDataOptions): Promise<LoadedRunData> {
  const { strategy, exchange, dataDir } = options
  const start = parseTime(options.start, 'start')
  const end = parseTime(options.end, 'end')
  if (end <= start) throw new Error(`end (${String(options.end)}) must be after start (${String(options.start)})`)
  if (options.symbols.length === 0) throw new Error('No symbols to run')
  const ms = INTERVAL_MS[strategy.interval]
  const warmBars = Math.max(strategy.warmupBars, options.warmupBars ?? defaultWarmupBars(strategy))
  const htfWarm = options.htfWarmupBars ?? 500

  const data: Record<string, Candle[]> = {}
  const htfData: Record<string, Partial<Record<Interval, Candle[]>>> = {}
  const warmup: Record<string, number> = {}
  const skipped: SkippedSymbol[] = []
  const symbols: string[] = []
  const dataQuality: DataQualityReport[] = []
  const hashed: Record<string, Candle[]> = {}

  for (const symbol of options.symbols) {
    const needed: Interval[] = [strategy.interval, ...(strategy.htfIntervals ?? [])]
    let unavailable: Interval | null = null
    for (const interval of needed) {
      if (!(await seriesAvailable(exchange, symbol, interval, dataDir))) {
        unavailable = interval
        break
      }
    }
    if (unavailable !== null) {
      skipped.push({ symbol, reason: notStored(exchange, symbol, unavailable) })
      continue
    }
    // Base series: widen the warm-up window until it holds warmBars bars or history runs out.
    let lookback = Math.ceil(warmBars * 1.05) + 10
    let candles: Candle[] = []
    for (let attempt = 0; attempt < 6; attempt++) {
      const from = start - lookback * ms
      candles = await loadSeries(strategy, exchange, symbol, strategy.interval, from, end, dataDir)
      const before = lowerBound(candles, start)
      const exhausted = candles.length === 0 || candles[0].openTime > from + ms
      if (before >= warmBars || exhausted) break
      lookback *= 2
    }
    const firstIn = lowerBound(candles, start)
    if (firstIn >= candles.length) {
      skipped.push({
        symbol,
        reason:
          candles.length === 0
            ? `no ${strategy.interval} bars stored before ${formatBarTime(end, strategy.interval)}`
            : `no ${strategy.interval} bars in the window (stored data ends ${formatBarTime(candles[candles.length - 1].openTime, strategy.interval)})`,
      })
      continue
    }
    const base = candles.slice(Math.max(0, firstIn - warmBars))
    const htf: Partial<Record<Interval, Candle[]>> = {}
    let missingHtf: string | null = null
    for (const interval of strategy.htfIntervals ?? []) {
      const from = base[0].openTime - htfWarm * INTERVAL_MS[interval]
      const series = await loadSeries(strategy, exchange, symbol, interval, from, end, dataDir)
      if (series.length === 0) {
        missingHtf = `no ${interval} bars between ${formatBarTime(from, interval)} and ${formatBarTime(end, interval)}`
        break
      }
      htf[interval] = series
    }
    if (missingHtf !== null) {
      skipped.push({ symbol, reason: missingHtf })
      continue
    }

    symbols.push(symbol)
    data[symbol] = base
    htfData[symbol] = htf
    warmup[symbol] = lowerBound(base, start)
    const baseReport = checkData(base, { exchange, symbol, interval: strategy.interval }, { expectedStart: start })
    const expectedLast = Math.min(end, Math.floor(Date.now() / ms) * ms) - ms
    const last = base[base.length - 1].openTime
    if (last < expectedLast - ms) {
      baseReport.problems.push(
        `history ends ${formatBarTime(last, strategy.interval)}, before the requested end ${formatBarTime(end, strategy.interval)}`,
      )
    }
    if (warmup[symbol] < strategy.warmupBars) {
      baseReport.problems.push(
        `only ${warmup[symbol]} warm-up bars before the start (strategy needs ${strategy.warmupBars}); ` +
          `the first ${strategy.warmupBars - warmup[symbol]} bars of the window cannot signal`,
      )
    }
    dataQuality.push(baseReport)
    hashed[`${symbol}:${strategy.interval}`] = base
    for (const interval of strategy.htfIntervals ?? []) {
      const series = htf[interval] as Candle[]
      dataQuality.push(checkData(series, { exchange, symbol, interval }, { expectedStart: start }))
      hashed[`${symbol}:${interval}`] = series
    }
  }

  if (symbols.length === 0) {
    throw new Error(
      `${strategy.id}: no symbol has usable ${exchange} ${strategy.interval} data in [${String(options.start)}, ${String(options.end)}):\n` +
        skipped.map((s) => `  ${s.symbol}: ${s.reason}`).join('\n'),
    )
  }
  const badSeries = dataQuality.filter((r) => !r.ok)
  if (badSeries.length > 0 && !options.allowBadData) throw new DataQualityError(badSeries)

  return {
    strategy,
    exchange,
    symbols,
    skipped,
    startText: typeof options.start === 'string' ? options.start : new Date(start).toISOString(),
    endText: typeof options.end === 'string' ? options.end : new Date(end).toISOString(),
    start,
    end,
    data,
    htfData,
    warmup,
    dataQuality,
    badSeries,
    dataHash: dataHash(hashed),
  }
}

/** Options for `runBacktest` from loaded data (validation can call this repeatedly with other params/config). */
export function toRunBacktestOptions(
  loaded: LoadedRunData,
  config: EngineConfig,
  params: Params = {},
  runId?: string,
): RunBacktestOptions {
  return {
    strategy: loaded.strategy,
    params,
    config,
    data: loaded.data,
    htfData: loaded.htfData,
    start: loaded.start,
    end: loaded.end,
    spec: { exchange: loaded.exchange, start: loaded.startText, end: loaded.endText },
    dataQuality: loaded.dataQuality,
    dataHash: loaded.dataHash,
    ...(runId !== undefined ? { runId } : {}),
  }
}
