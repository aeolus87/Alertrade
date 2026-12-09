/**
 * Batch backtest: merge every symbol's bars by openTime, feed them to one Simulator in
 * deterministic symbol order, record one equity point per timestamp, then compute metrics.
 *
 * Only `startedAt` / `durationMs` read the wall clock; everything else in the RunResult is a
 * pure function of the inputs.
 */
import { createHash } from 'node:crypto'
import {
  INTERVAL_MS,
  type Candle,
  type DataQualityReport,
  type EngineConfig,
  type Interval,
  type Params,
  type RunResult,
  type RunSpec,
  type Strategy,
} from '../types.js'
import { BarFeed, lowerBound } from './feed.js'
import { computeMetrics } from './metrics.js'
import { Simulator } from './simulator.js'

export interface RunBacktestOptions {
  strategy: Strategy
  params?: Params
  config: EngineConfig
  /** Base-interval candles per symbol (ascending openTime). */
  data: Readonly<Record<string, readonly Candle[]>>
  /** Candles for each interval in `strategy.htfIntervals`, per symbol (loaded or resampled by the caller). */
  htfData?: Readonly<Record<string, Readonly<Partial<Record<Interval, readonly Candle[]>>>>>
  /**
   * Inclusive start (ms or ISO string; defaults to `spec.start`). Earlier bars are fed for
   * warm-up but can't produce signals, and no equity points are recorded for them.
   */
  start?: number | string
  /** Exclusive end (ms or ISO string; defaults to `spec.end`). Bars with openTime >= end are ignored. */
  end?: number | string
  /**
   * Descriptive fields for the result's spec. strategyId, params, symbols, interval and config are
   * always taken from what actually ran; exchange defaults to 'binance' when not given.
   */
  spec?: Partial<RunSpec>
  dataQuality?: DataQualityReport[]
  /** Defaults to `hashRunData(data, htfData, ...)`. */
  dataHash?: string
  /** Trade id prefix (default strategy.id). */
  runId?: string
}

export function runBacktest(options: RunBacktestOptions): RunResult {
  const startedAt = new Date().toISOString()
  const clockStart = performance.now()
  const { strategy, config, data, htfData } = options

  const start = parseTime(options.start ?? options.spec?.start, 'start')
  const end = parseTime(options.end ?? options.spec?.end, 'end')
  if (start !== undefined && end !== undefined && end <= start) {
    throw new Error(`runBacktest: end (${end}) must be after start (${start})`)
  }

  const feed = new BarFeed({ strategy, data, htfData, end })
  const sim = new Simulator({
    strategy,
    params: options.params,
    config,
    runId: options.runId,
    tradeStart: start,
  })
  const intervalMs = INTERVAL_MS[strategy.interval]
  while (!feed.done) {
    const t = feed.step(sim)
    if (start === undefined || t >= start) sim.markToMarket(t + intervalMs)
  }
  sim.finish()

  const trades = sim.trades
  const equity = sim.equity
  const metrics = computeMetrics(trades, equity, config.risk.initialEquity)

  return {
    spec: buildSpec(options, sim, feed.symbols, start, end),
    trades,
    blocked: sim.blocked,
    equity,
    metrics,
    dataQuality: options.dataQuality ?? [],
    dataHash: options.dataHash ?? hashRunData(data, htfData, strategy.htfIntervals ?? [], end),
    startedAt,
    durationMs: Math.round(performance.now() - clockStart),
  }
}

/**
 * sha256 (hex) of the candles a run reads: base series of every symbol plus the declared HTF
 * series, each truncated at `end`. Symbols in code-unit order; values as little-endian float64
 * rows `openTime, open, high, low, close, volume`.
 */
export function hashRunData(
  data: Readonly<Record<string, readonly Candle[]>>,
  htfData:
    | Readonly<Record<string, Readonly<Partial<Record<Interval, readonly Candle[]>>>>>
    | undefined,
  htfIntervals: readonly Interval[],
  end?: number,
): string {
  const hash = createHash('sha256')
  const intervals = htfIntervals.slice().sort()
  for (const symbol of Object.keys(data).sort()) {
    hashSeries(hash, `${symbol}:base`, data[symbol], end)
    for (const interval of intervals) {
      const htf = htfData?.[symbol]?.[interval]
      if (htf !== undefined) hashSeries(hash, `${symbol}:${interval}`, htf, end)
    }
  }
  return hash.digest('hex')
}

function hashSeries(
  hash: ReturnType<typeof createHash>,
  label: string,
  candles: readonly Candle[],
  end: number | undefined,
): void {
  const n = end === undefined ? candles.length : lowerBound(candles, end)
  hash.update(`#${label}:${n}\n`)
  const view = new DataView(new ArrayBuffer(n * 48))
  for (let i = 0, o = 0; i < n; i++, o += 48) {
    const c = candles[i]
    view.setFloat64(o, c.openTime, true)
    view.setFloat64(o + 8, c.open, true)
    view.setFloat64(o + 16, c.high, true)
    view.setFloat64(o + 24, c.low, true)
    view.setFloat64(o + 32, c.close, true)
    view.setFloat64(o + 40, c.volume, true)
  }
  hash.update(new Uint8Array(view.buffer))
}

function parseTime(value: number | string | undefined, label: string): number | undefined {
  if (value === undefined) return undefined
  const t = typeof value === 'number' ? value : Date.parse(value)
  if (!Number.isFinite(t)) throw new Error(`runBacktest: invalid ${label} '${String(value)}'`)
  return t
}

/** 'YYYY-MM-DD' for UTC midnight, full ISO otherwise. */
function formatTime(t: number): string {
  const iso = new Date(t).toISOString()
  return t % 86_400_000 === 0 ? iso.slice(0, 10) : iso
}

function buildSpec(
  options: RunBacktestOptions,
  sim: Simulator,
  symbols: readonly string[],
  start: number | undefined,
  end: number | undefined,
): RunSpec {
  const intervalMs = INTERVAL_MS[options.strategy.interval]
  let first = Number.POSITIVE_INFINITY
  let last = Number.NEGATIVE_INFINITY
  for (const symbol of symbols) {
    const candles = options.data[symbol]
    const n = end === undefined ? candles.length : lowerBound(candles, end)
    if (n === 0) continue
    if (candles[0].openTime < first) first = candles[0].openTime
    if (candles[n - 1].openTime > last) last = candles[n - 1].openTime
  }
  const given = options.spec ?? {}
  const startText =
    options.start === undefined && given.start !== undefined
      ? given.start
      : start !== undefined
        ? formatTime(start)
        : Number.isFinite(first)
          ? formatTime(first)
          : ''
  const endText =
    options.end === undefined && given.end !== undefined
      ? given.end
      : end !== undefined
        ? formatTime(end)
        : Number.isFinite(last)
          ? formatTime(last + intervalMs)
          : ''
  return {
    exchange: given.exchange ?? 'binance',
    start: startText,
    end: endText,
    strategyId: options.strategy.id,
    params: { ...sim.params },
    symbols: symbols.slice(),
    interval: options.strategy.interval,
    config: structuredClone(options.config),
  }
}
