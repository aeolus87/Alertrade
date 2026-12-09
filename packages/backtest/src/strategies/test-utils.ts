/**
 * Builders shared by the strategy tests: deterministic synthetic markets (trends, ranges, volatility
 * changes, pin-bar wicks) and point-in-time StrategyContexts over full or truncated arrays.
 * Not exported from the package barrel.
 */
import type { Candle } from '@alertrade/core'
import { mulberry32 } from '../engine/prng.js'
import { peerView } from '../engine/simulator.js'
import { resample } from '../data/resample.js'
import {
  INTERVAL_MS,
  type Interval,
  type OpenPositionView,
  type Params,
  type SeriesView,
  type Strategy,
  type StrategyContext,
} from '../types.js'

/** 2015-01-05T00:00:00Z, a Monday, so weekly buckets line up with the first bar. */
export const SYNTH_T0 = Date.UTC(2015, 0, 5)

const DRIFTS = [0.0035, 0.0015, 0, 0, -0.0015, -0.0035]

/**
 * Regime-switching random walk: segments of 40–300 bars, each with its own drift (strong/mild
 * trend up or down, or flat range) and volatility. About 6% of bars get a long wick on one side
 * (pin-bar shapes). Log-price is pulled back toward the start when it wanders far.
 */
export function syntheticCandles(
  interval: Interval,
  count: number,
  seed: number,
  startPrice = 100,
): Candle[] {
  const rand = mulberry32(seed)
  const gauss = (): number => {
    const u = Math.max(rand(), 1e-12)
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand())
  }
  const ms = INTERVAL_MS[interval]
  const out: Candle[] = new Array(count)
  let price = startPrice
  let left = 0
  let drift = 0
  let vol = 0.01
  for (let i = 0; i < count; i++) {
    if (left <= 0) {
      left = 40 + Math.floor(rand() * 260)
      drift = DRIFTS[Math.floor(rand() * DRIFTS.length)]
      const dev = Math.log(price / startPrice)
      if (Math.abs(dev) > 2 && Math.sign(drift) === Math.sign(dev)) drift = -drift
      vol = 0.006 + rand() * 0.014
    }
    left--
    const open = price
    const close = open * Math.exp(drift + vol * gauss())
    let high = Math.max(open, close) * (1 + Math.abs(gauss()) * vol * 0.5)
    let low = Math.min(open, close) * (1 - Math.abs(gauss()) * vol * 0.5)
    const wick = rand()
    const span = Math.max(high - low, open * vol)
    if (wick < 0.03) low = Math.min(open, close) - span * (1.5 + rand() * 2)
    else if (wick < 0.06) high = Math.max(open, close) + span * (1.5 + rand() * 2)
    low = Math.max(low, 1e-6)
    out[i] = { openTime: SYNTH_T0 + i * ms, open, high, low, close, volume: 100 + rand() * 1000 }
    price = close
  }
  return out
}

export interface SyntheticMarket {
  base: Candle[]
  htf: Partial<Record<Interval, Candle[]>>
  /** Other symbols of the same run, for `ctx.peer` (an independent synthetic BTCUSDT). */
  peers?: Record<string, Candle[]>
  /** The peers' declared HTF series, resampled from them (for multi-symbol engine runs). */
  peerHtf?: Record<string, Partial<Record<Interval, Candle[]>>>
}

/** Base series at the strategy's interval plus every declared HTF series, resampled from it. */
export function syntheticMarket(strategy: Strategy, count: number, seed: number): SyntheticMarket {
  const base = syntheticCandles(strategy.interval, count, seed)
  const htf: Partial<Record<Interval, Candle[]>> = {}
  for (const interval of strategy.htfIntervals ?? []) {
    htf[interval] = resample(base, strategy.interval, interval)
  }
  const btc = syntheticCandles(strategy.interval, count, seed + 7)
  const btcHtf: Partial<Record<Interval, Candle[]>> = {}
  for (const interval of strategy.htfIntervals ?? []) {
    btcHtf[interval] = resample(btc, strategy.interval, interval)
  }
  return { base, htf, peers: { BTCUSDT: btc }, peerHtf: { BTCUSDT: btcHtf } }
}

/** The engine's HTF rule: last HTF bar with openTime + htfMs <= the base bar's close. -1 if none. */
export function visibleHtfIndex(
  htf: readonly Candle[],
  interval: Interval,
  baseOpenTime: number,
  baseInterval: Interval,
): number {
  const until = baseOpenTime + INTERVAL_MS[baseInterval]
  const ms = INTERVAL_MS[interval]
  let lo = 0
  let hi = htf.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (htf[mid].openTime + ms <= until) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

export interface ContextOptions {
  strategy: Strategy
  market: SyntheticMarket
  index: number
  /** true: every array is cut to what is visible at `index` (base[0..index], HTF[0..visible]). */
  truncate: boolean
  position?: OpenPositionView | null
  /** Shared memo store (pass one per (full-data run) to reuse indicator series). */
  memo?: Map<string, unknown>
  params?: Params
  symbol?: string
  /** Other symbols' base candles for `ctx.peer` (same visibility rule as the engine). */
  peers?: Record<string, Candle[]>
  /** What `ctx.members()` returns (default: `symbol` plus the peers' symbols, sorted). */
  members?: readonly string[]
}

export function makeContext(o: ContextOptions): StrategyContext {
  const { strategy, market, index, truncate } = o
  const base = truncate ? market.base.slice(0, index + 1) : market.base
  const memo = o.memo ?? new Map<string, unknown>()
  const params = { ...strategy.defaultParams, ...(o.params ?? {}) }
  const allowed = new Set(strategy.htfIntervals ?? [])
  const openTime = market.base[index].openTime
  return {
    symbol: o.symbol ?? 'SYNUSDT',
    interval: strategy.interval,
    candles: base,
    index,
    params,
    position: o.position ?? null,
    equity: 10_000,
    htf(interval: Interval): SeriesView {
      if (!allowed.has(interval)) throw new Error(`htf('${interval}') not declared`)
      const full = market.htf[interval]
      if (full === undefined) throw new Error(`no ${interval} candles in the synthetic market`)
      const visible = visibleHtfIndex(full, interval, openTime, strategy.interval)
      return { candles: truncate ? full.slice(0, visible + 1) : full, index: visible }
    },
    memo<T>(key: string, compute: () => T): T {
      if (memo.has(key)) return memo.get(key) as T
      const value = compute()
      memo.set(key, value)
      return value
    },
    members(): readonly string[] {
      if (o.members !== undefined) return o.members
      const all = new Set([o.symbol ?? 'SYNUSDT', ...Object.keys(o.peers ?? market.peers ?? {})])
      return [...all].sort()
    },
    peer(symbol: string): SeriesView | null {
      // As in the engine, the coin's own series is a peer too (fed before its strategy runs).
      const own = o.symbol ?? 'SYNUSDT'
      const series =
        (o.peers ?? market.peers)?.[symbol] ?? (symbol === own ? market.base : undefined)
      const view = peerView(series, openTime)
      if (view === null || !truncate) return view
      return { candles: view.candles.slice(0, view.index + 1), index: view.index }
    },
  }
}

/** Candles from compact OHLC rows, one bar per `interval` from `t0`. */
export function bars(
  rows: Array<[number, number, number, number]>,
  interval: Interval = '1d',
  t0 = SYNTH_T0,
): Candle[] {
  const ms = INTERVAL_MS[interval]
  return rows.map(([open, high, low, close], i) => ({
    openTime: t0 + i * ms,
    open,
    high,
    low,
    close,
    volume: 1000,
  }))
}

/**
 * OHLC rows for a zig-zag path: each leg is [bars, step per bar]. Every bar opens at the previous
 * close. Up bars get a 0.5 upper wick and a 0.3 lower wick, down bars the reverse, so leg ends are
 * strict swing pivots (no equal highs/lows at turns).
 */
export function legRows(
  start: number,
  legs: Array<[number, number]>,
): Array<[number, number, number, number]> {
  const rows: Array<[number, number, number, number]> = []
  let price = start
  for (const [count, step] of legs) {
    for (let k = 0; k < count; k++) {
      const o = price
      const c = price + step
      rows.push(step >= 0 ? [o, c + 0.5, o - 0.3, c] : [o, o + 0.3, c - 0.5, c])
      price = c
    }
  }
  return rows
}
