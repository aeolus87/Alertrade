/**
 * ARENA-01 benchmarks (docs/research/FORWARD-ARENA.md). Each one is a paper account of 1.0 that
 * pays the same entry costs as the bots and is marked at bar closes with no exit cost, like the
 * bots' marked-to-market equity:
 *
 *  - holdCurve: buy at the open of the first bar in the window and hold (BTC buy-and-hold).
 *  - trendCurve: hold the coin for a day only when the previous daily close is above the average of
 *    the previous `smaDays` closes, else cash (BTC above its 200-day average). Switches trade at
 *    the day's open and pay fee + slippage on both sides.
 *  - equalWeightCurve: split 1.0 equally over the series and buy each at its first bar in the
 *    window (the bot's own coins, held).
 *
 * Only bars that have fully closed by `end` count: openTime >= start and openTime + ms <= end.
 */
import type { Candle } from '../types.js'

export interface BenchmarkCosts {
  /** Fee per side, in percent (0.1 = 0.1%). */
  feePct: number
  /** Slippage per fill, in basis points. */
  slippageBps: number
}

export interface CurveStats {
  returnPct: number
  /** Largest peak-to-trough fall of the marked value, as a positive percent. */
  maxDrawdownPct: number
  /** Closed bars in the window. */
  bars: number
}

export function barsIn(
  candles: readonly Candle[],
  start: number,
  end: number,
  ms: number,
): Candle[] {
  return candles
    .filter((c) => c.openTime >= start && c.openTime + ms <= end)
    .sort((a, b) => a.openTime - b.openTime)
}

/** Max drawdown (%) of a value path that starts at `startValue`. */
export function maxDrawdownOf(values: readonly number[], startValue = 1): number {
  let peak = startValue
  let worst = 0
  for (const v of values) {
    if (v > peak) peak = v
    if (peak > 0) worst = Math.max(worst, (peak - v) / peak)
  }
  return worst * 100
}

function buyQty(cash: number, open: number, costs: BenchmarkCosts): number {
  return (cash * (1 - costs.feePct / 100)) / (open * (1 + costs.slippageBps / 10_000))
}

function sellCash(qty: number, open: number, costs: BenchmarkCosts): number {
  return qty * open * (1 - costs.slippageBps / 10_000) * (1 - costs.feePct / 100)
}

function stats(values: readonly number[]): CurveStats {
  const last = values[values.length - 1]
  return {
    returnPct: (last - 1) * 100,
    maxDrawdownPct: maxDrawdownOf(values),
    bars: values.length,
  }
}

export function holdCurve(
  candles: readonly Candle[],
  start: number,
  end: number,
  ms: number,
  costs: BenchmarkCosts,
): CurveStats | null {
  const bars = barsIn(candles, start, end, ms)
  if (bars.length === 0) return null
  const qty = buyQty(1, bars[0].open, costs)
  return stats(bars.map((b) => qty * b.close))
}

/**
 * `daily` must be 1d candles including at least `smaDays` bars before the window. Returns null
 * when the window has no closed bar or that history is missing.
 */
export function trendCurve(
  daily: readonly Candle[],
  start: number,
  end: number,
  smaDays: number,
  costs: BenchmarkCosts,
): CurveStats | null {
  const DAY = 86_400_000
  const all = daily.slice().sort((a, b) => a.openTime - b.openTime)
  const first = all.findIndex((c) => c.openTime >= start)
  if (first < 0) return null
  if (first < smaDays) return null
  // The history must be contiguous daily bars, or the average would span a gap.
  for (let i = first - smaDays + 1; i <= first; i++) {
    if (all[i].openTime - all[i - 1].openTime !== DAY) return null
  }
  let cash = 1
  let qty = 0
  const values: number[] = []
  for (let i = first; i < all.length; i++) {
    const bar = all[i]
    if (bar.openTime + DAY > end) break
    let sum = 0
    for (let k = i - smaDays; k < i; k++) sum += all[k].close
    const above = all[i - 1].close > sum / smaDays
    if (above && qty === 0) {
      qty = buyQty(cash, bar.open, costs)
      cash = 0
    } else if (!above && qty > 0) {
      cash = sellCash(qty, bar.open, costs)
      qty = 0
    }
    values.push(cash + qty * bar.close)
  }
  return values.length === 0 ? null : stats(values)
}

export function equalWeightCurve(
  series: ReadonlyArray<readonly Candle[]>,
  start: number,
  end: number,
  ms: number,
  costs: BenchmarkCosts,
): CurveStats | null {
  const inWindow = series.map((c) => barsIn(c, start, end, ms)).filter((b) => b.length > 0)
  if (inWindow.length === 0) return null
  const weight = 1 / inWindow.length
  const times = [...new Set(inWindow.flatMap((b) => b.map((c) => c.openTime)))].sort(
    (a, b) => a - b,
  )
  const legs = inWindow.map((bars) => ({
    bars,
    next: 0,
    qty: 0,
    lastClose: 0,
    bought: false,
  }))
  const values: number[] = []
  for (const t of times) {
    let value = 0
    for (const leg of legs) {
      while (leg.next < leg.bars.length && leg.bars[leg.next].openTime <= t) {
        const bar = leg.bars[leg.next]
        if (!leg.bought) {
          leg.qty = buyQty(weight, bar.open, costs)
          leg.bought = true
        }
        leg.lastClose = bar.close
        leg.next += 1
      }
      value += leg.bought ? leg.qty * leg.lastClose : weight
    }
    values.push(value)
  }
  return stats(values)
}
