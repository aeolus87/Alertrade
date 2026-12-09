/**
 * A "frame" is one candle series as a strategy sees it at the current bar: the base series or a
 * higher-timeframe view, plus a memo for indicator series computed over the whole array.
 *
 * Every series here is causal (value at i depends on candles[0..i] only), so computing it once
 * over the full array and reading index <= frame.index is lookahead-free. Swings come from
 * `swingsWithConfirmation` and must only be read through `confirmedSwingCount` / the helpers
 * below, which drop swings not yet confirmed at the frame's index.
 */
import {
  atrSeries,
  closes,
  confirmedSwingCount,
  detectTrend,
  emaSeries,
  heikinAshi,
  patternSeries,
  rsiSeries,
  smaSeries,
  stochasticSeries,
  swingsWithConfirmation,
  type Candle,
  type CandlePatternMatch,
  type ConfirmedSwingPoint,
  type MarketTrend,
  type StochasticSeries,
} from '@alertrade/core'
import type { Interval, StrategyContext } from '../../types.js'

export interface Frame {
  readonly candles: Candle[]
  /** Last closed bar visible now; -1 when the view has no closed bar yet. */
  readonly index: number
  memo<T>(key: string, compute: () => T): T
}

export function baseFrame(ctx: StrategyContext): Frame {
  return {
    candles: ctx.candles as Candle[],
    index: ctx.index,
    memo: <T>(key: string, compute: () => T): T => ctx.memo(`base:${key}`, compute),
  }
}

interface HtfHolder {
  candles: readonly Candle[] | null
  length: number
  last: number
  value: unknown
}

/**
 * Higher-timeframe frame. The HTF array can differ from the one the memo was built on (live
 * mode), so each cached value is revalidated against the array identity, length and last bar.
 */
export function htfFrame(ctx: StrategyContext, interval: Interval): Frame {
  const view = ctx.htf(interval)
  const candles = view.candles as Candle[]
  return {
    candles,
    index: view.index,
    memo<T>(key: string, compute: () => T): T {
      const holder = ctx.memo<HtfHolder>(`htf:${interval}:${key}`, () => ({
        candles: null,
        length: -1,
        last: Number.NaN,
        value: undefined,
      }))
      const length = candles.length
      const last = length > 0 ? candles[length - 1].openTime : Number.NaN
      if (holder.candles !== candles || holder.length !== length || !Object.is(holder.last, last)) {
        holder.value = compute()
        holder.candles = candles
        holder.length = length
        holder.last = last
      }
      return holder.value as T
    },
  }
}

// ---------------------------------------------------------------------------
// Indicator series (memoised per frame)
// ---------------------------------------------------------------------------

export function closesOf(f: Frame): number[] {
  return f.memo('close', () => closes(f.candles))
}

export function emaOf(f: Frame, period: number): number[] {
  return f.memo(`ema:${period}`, () => emaSeries(closesOf(f), period))
}

export function smaOf(f: Frame, period: number): number[] {
  return f.memo(`sma:${period}`, () => smaSeries(closesOf(f), period))
}

export function maOf(f: Frame, type: 'sma' | 'ema', period: number): number[] {
  return type === 'ema' ? emaOf(f, period) : smaOf(f, period)
}

export function atrOf(f: Frame, period: number): number[] {
  return f.memo(`atr:${period}`, () => atrSeries(f.candles, period))
}

export function rsiOf(f: Frame, period: number): number[] {
  return f.memo(`rsi:${period}`, () => rsiSeries(f.candles, period))
}

export function stochOf(f: Frame, k: number, smooth: number, d: number): StochasticSeries {
  return f.memo(`stoch:${k}:${smooth}:${d}`, () => stochasticSeries(f.candles, k, smooth, d))
}

export function heikinAshiOf(f: Frame): Candle[] {
  return f.memo('ha', () => heikinAshi(f.candles))
}

/** Candlestick-bible patterns P-01…P-16 with the detector's default options, ATR(14). */
export function cbPatternsOf(f: Frame): CandlePatternMatch[][] {
  return f.memo('cb-patterns', () => patternSeries(f.candles))
}

export function swingsOf(f: Frame, lookback: number): ConfirmedSwingPoint[] {
  return f.memo(`swings:${lookback}`, () => swingsWithConfirmation(f.candles, lookback))
}

// ---------------------------------------------------------------------------
// Point-in-time structure
// ---------------------------------------------------------------------------

/** The last `n` swings of `type` confirmed by the close of bar `index`, oldest first. */
export function lastConfirmed(
  swings: readonly ConfirmedSwingPoint[],
  index: number,
  type: 'high' | 'low',
  n: number,
): ConfirmedSwingPoint[] {
  const out: ConfirmedSwingPoint[] = []
  for (let k = confirmedSwingCount(swings as ConfirmedSwingPoint[], index) - 1; k >= 0; k--) {
    if (swings[k].type === type) {
      out.push(swings[k])
      if (out.length === n) break
    }
  }
  return out.reverse()
}

/** detectTrend on the last two confirmed swing highs and lows at `index`. */
export function trendAt(swings: readonly ConfirmedSwingPoint[], index: number): MarketTrend {
  if (index < 0) return 'ranging'
  return detectTrend(lastConfirmed(swings, index, 'high', 2), lastConfirmed(swings, index, 'low', 2))
}

/** Confirmed swings whose bar index is >= `fromIndex`, knowable at `index`. */
export function confirmedSince(
  swings: readonly ConfirmedSwingPoint[],
  index: number,
  fromIndex: number,
): ConfirmedSwingPoint[] {
  const out: ConfirmedSwingPoint[] = []
  for (let k = confirmedSwingCount(swings as ConfirmedSwingPoint[], index) - 1; k >= 0; k--) {
    if (swings[k].index < fromIndex) break
    out.push(swings[k])
  }
  return out.reverse()
}

/** Index of the bar with this openTime, or -1 (binary search; candles ascending). */
export function indexOfTime(candles: readonly Candle[], openTime: number, upTo: number): number {
  let lo = 0
  let hi = Math.min(upTo, candles.length - 1)
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const t = candles[mid].openTime
    if (t === openTime) return mid
    if (t < openTime) lo = mid + 1
    else hi = mid - 1
  }
  return -1
}

export function finite(...values: number[]): boolean {
  for (const v of values) if (!Number.isFinite(v)) return false
  return true
}
