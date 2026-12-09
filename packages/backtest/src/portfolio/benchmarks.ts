/**
 * Simple benchmarks a strategy has to beat to be worth running, as daily compounded returns over
 * [startDay, endDay), with the same costs and fill rule as the engine: a decision at a daily close
 * fills at the next open, paying the taker fee plus slippage on each side.
 *
 *  - holdReturns: buy at the first open in the window, hold, sell at the last close.
 *  - trendReturns: hold while the previous close is above its `period`-day simple average (the
 *    classic "BTC above its 200-day average" rule); otherwise in cash (0%).
 *  - equalWeightReturns: every Monday open (decided at the Sunday close), hold an equal weight of
 *    each coin that is a universe member at that close and trades that day; weights drift between
 *    rebalances. A coin whose data ends is sold at its last close at the next rebalance.
 *
 * No funding, borrow or interest on cash.
 */
import type { Candle, CostModel } from '../types.js'
import { DAY_MS, dayOf } from './stats.js'

export interface BenchmarkSeries {
  id: string
  name: string
  /** Daily compounded returns, one per day in [startDay, endDay). */
  returns: number[]
  /** Share of days with money in the market, 0..1. */
  timeInMarket: number
  /** Number of buy or sell fills (equal weight: rebalances). */
  fills: number
}

const sideCost = (costs: CostModel) => ({
  fee: costs.takerFeePct / 100,
  slip: costs.slippageBps / 10_000,
})

function byDay(candles: readonly Candle[]): Map<number, Candle> {
  const m = new Map<number, Candle>()
  for (const c of candles) m.set(dayOf(c.openTime), c)
  return m
}

function requireFullCoverage(
  m: Map<number, Candle>,
  startDay: number,
  endDay: number,
  what: string,
) {
  let missing = 0
  for (let d = startDay; d < endDay; d++) if (!m.has(d)) missing++
  if (missing > 0) {
    throw new Error(
      `${what}: ${missing} daily bars missing in the window; benchmark needs every day`,
    )
  }
}

export function holdReturns(
  candles: readonly Candle[],
  startDay: number,
  endDay: number,
  costs: CostModel,
): BenchmarkSeries {
  const m = byDay(candles)
  requireFullCoverage(m, startDay, endDay, 'hold')
  const { fee, slip } = sideCost(costs)
  const out: number[] = []
  for (let d = startDay; d < endDay; d++) {
    const c = m.get(d) as Candle
    let r: number
    if (d === startDay) r = (c.close / (c.open * (1 + slip))) * (1 - fee) - 1
    else r = c.close / (m.get(d - 1) as Candle).close - 1
    if (d === endDay - 1) r = (1 + r) * (1 - slip) * (1 - fee) - 1
    out.push(r)
  }
  return { id: 'hold', name: 'Buy and hold', returns: out, timeInMarket: 1, fills: 2 }
}

export function trendReturns(
  candles: readonly Candle[],
  startDay: number,
  endDay: number,
  costs: CostModel,
  period = 200,
): BenchmarkSeries {
  const m = byDay(candles)
  requireFullCoverage(m, startDay - period, endDay, `trend (SMA${period})`)
  const { fee, slip } = sideCost(costs)
  // Signal known at the close of day d: close_d > mean(close_{d−period+1..d}).
  const above = (d: number): boolean => {
    let sum = 0
    for (let k = d - period + 1; k <= d; k++) sum += (m.get(k) as Candle).close
    return (m.get(d) as Candle).close > sum / period
  }
  const out: number[] = []
  let held = false
  let inDays = 0
  let fills = 0
  for (let d = startDay; d < endDay; d++) {
    const c = m.get(d) as Candle
    const prevClose = (m.get(d - 1) as Candle).close
    const want = above(d - 1)
    let r = 0
    if (want && held) r = c.close / prevClose - 1
    else if (want && !held) {
      r = (c.close / (c.open * (1 + slip))) * (1 - fee) - 1
      fills++
    } else if (!want && held) {
      r = ((c.open * (1 - slip)) / prevClose) * (1 - fee) - 1
      fills++
    }
    held = want
    if (held) inDays++
    if (d === endDay - 1 && held) {
      r = (1 + r) * (1 - slip) * (1 - fee) - 1
      fills++
    }
    out.push(r)
  }
  return {
    id: `trend-sma${period}`,
    name: `Hold while above the ${period}-day average`,
    returns: out,
    timeInMarket: out.length ? inDays / out.length : 0,
    fills,
  }
}

export interface EqualWeightInput {
  /** Daily candles per universe listing key. */
  data: Record<string, readonly Candle[]>
  isMember(key: string, time: number): boolean
}

const MONDAY = 1

export function equalWeightReturns(
  input: EqualWeightInput,
  startDay: number,
  endDay: number,
  costs: CostModel,
): BenchmarkSeries {
  const { fee, slip } = sideCost(costs)
  const perTrade = fee + slip
  const series = Object.entries(input.data).map(([key, candles]) => ({ key, bars: byDay(candles) }))
  // Holdings in value terms; the account starts at 1, all in cash.
  const held = new Map<string, number>()
  let cash = 1
  let value = 1
  let fills = 0
  let inDays = 0
  const out: number[] = []
  for (let d = startDay; d < endDay; d++) {
    const rebalance = d === startDay || new Date(d * DAY_MS).getUTCDay() === MONDAY
    if (rebalance) {
      // Mark held coins to today's open (or keep the last close if they have no bar today).
      for (const s of series) {
        const h = held.get(s.key)
        if (h === undefined) continue
        const bar = s.bars.get(d)
        const prev = s.bars.get(d - 1)
        if (bar && prev) held.set(s.key, (h * bar.open) / prev.close)
      }
      const decisionTime = d * DAY_MS // the previous day's close
      const targets = series.filter((s) => s.bars.has(d) && input.isMember(s.key, decisionTime))
      let total = cash
      for (const h of held.values()) total += h
      const target = targets.length ? total / targets.length : 0
      let turnover = 0
      const next = new Map<string, number>()
      for (const s of targets) next.set(s.key, target)
      for (const [k, h] of held) turnover += Math.abs((next.get(k) ?? 0) - h)
      for (const [k, t] of next) if (!held.has(k)) turnover += t
      const cost = turnover * perTrade
      const after = total - cost
      held.clear()
      if (targets.length) for (const [k] of next) held.set(k, after / targets.length)
      cash = targets.length ? 0 : after
      if (turnover > 0) fills++
      // Today's open → close move on the new holdings.
      for (const s of targets) {
        const bar = s.bars.get(d) as Candle
        held.set(s.key, ((held.get(s.key) as number) * bar.close) / bar.open)
      }
    } else {
      for (const s of series) {
        const h = held.get(s.key)
        if (h === undefined) continue
        const bar = s.bars.get(d)
        const prev = s.bars.get(d - 1)
        if (bar && prev) held.set(s.key, (h * bar.close) / prev.close)
      }
    }
    let now = cash
    for (const h of held.values()) now += h
    if (held.size > 0) inDays++
    out.push(value > 0 ? now / value - 1 : 0)
    value = now
  }
  return {
    id: 'equal-weight',
    name: 'Equal weight of universe members, rebalanced weekly',
    returns: out,
    timeInMarket: out.length ? inDays / out.length : 0,
    fills,
  }
}
