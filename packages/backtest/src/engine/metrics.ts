/**
 * Run metrics, always reported together (BACKTEST-PLAN §2.3).
 *
 * Conventions:
 *  - Trades are ordered by exitTime (stable, so simulator order breaks ties) for every
 *    order-dependent figure: drawdown in R, losing streak, worst 20-trade window.
 *  - win = rMultiple > 0, loss = rMultiple < 0; an exact 0 is neither (and ends a losing streak).
 *  - avgLossR is negative; maxDrawdownPct and maxDrawdownR are positive magnitudes.
 *  - Ratios that are undefined (no trades, no wins, no losses, zero variance, empty curve) are
 *    reported as 0, never NaN/Infinity: e.g. profitFactorR and payoffRatio are 0 for an all-win
 *    or all-loss list. Read them together with `wins` / `losses`.
 *  - worst20TradeR: with fewer than 20 trades the single window is the whole list (= totalR).
 *  - Sharpe/Sortino: UTC-daily returns of the equity curve (last point per day; days without a
 *    point carry the previous equity, i.e. a 0 return; the first day is measured against
 *    initialEquity), risk-free 0, annualised × √365. Sortino's downside deviation is
 *    sqrt(mean(min(r, 0)²)) over all days.
 *  - exposure: union of [entryTime, exitTime] over trades, clipped to the equity curve's time
 *    span, divided by that span.
 *  - expectancyCI95: percentile bootstrap of the mean R (mulberry32, seed 42, 2000 resamples).
 */
import type { EquityPoint, Metrics, Side, Trade } from '../types.js'
import { mulberry32 } from './prng.js'

const DAY_MS = 86_400_000
const ANNUALISATION = Math.sqrt(365)

export interface MetricsOptions {
  /** Bootstrap PRNG seed (default 42). */
  seed?: number
  /** Bootstrap resamples (default 2000). */
  resamples?: number
}

export function computeMetrics(
  trades: readonly Trade[],
  equity: readonly EquityPoint[],
  initialEquity: number,
  options: MetricsOptions = {},
): Metrics {
  const ordered = trades.slice().sort((a, b) => a.exitTime - b.exitTime)
  const rs = ordered.map((t) => t.rMultiple)
  const n = rs.length
  const s = summarise(rs)

  let netPnl = 0
  let barsHeld = 0
  for (const t of ordered) {
    netPnl += t.netPnl
    barsHeld += t.barsHeld
  }

  const avgWinR = s.wins > 0 ? s.sumWin / s.wins : 0
  const avgLossR = s.losses > 0 ? s.sumLoss / s.losses : 0
  const curve = sortedByTime(equity)
  const daily = dailyReturns(curve, initialEquity)

  return {
    trades: n,
    wins: s.wins,
    losses: s.losses,
    winRate: finite(n > 0 ? s.wins / n : 0),
    avgWinR: finite(avgWinR),
    avgLossR: finite(avgLossR),
    payoffRatio: finite(s.wins > 0 && s.losses > 0 ? avgWinR / -avgLossR : 0),
    expectancyR: finite(n > 0 ? s.total / n : 0),
    expectancyCI95: bootstrapMeanCI(rs, options.seed ?? 42, options.resamples ?? 2000),
    profitFactorR: finite(s.sumLoss < 0 ? s.sumWin / -s.sumLoss : 0),
    totalR: finite(s.total),
    netPnl: finite(netPnl),
    returnPct: finite(initialEquity > 0 ? (netPnl / initialEquity) * 100 : 0),
    maxDrawdownPct: finite(maxDrawdownPct(curve, initialEquity)),
    maxDrawdownR: finite(maxDrawdownR(rs)),
    longestLosingStreak: longestLosingStreak(rs),
    worst20TradeR: finite(worstWindowSum(rs, 20)),
    sharpe: finite(sharpe(daily)),
    sortino: finite(sortino(daily)),
    exposure: finite(exposure(ordered, curve)),
    avgBarsHeld: finite(n > 0 ? barsHeld / n : 0),
    byYear: groupStats(ordered, (t) => new Date(t.exitTime).getUTCFullYear())
      .sort((a, b) => a.key - b.key)
      .map(({ key, ...rest }) => ({ year: key, ...rest })),
    bySymbol: groupStats(ordered, (t) => t.symbol)
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map(({ key, ...rest }) => ({ symbol: key, ...rest })),
    bySide: groupStats(ordered, (t): Side => t.side)
      .sort((a, b) => (a.key === b.key ? 0 : a.key === 'long' ? -1 : 1))
      .map(({ key, ...rest }) => ({ side: key, ...rest })),
  }
}

interface Summary {
  wins: number
  losses: number
  sumWin: number
  sumLoss: number
  total: number
}

function summarise(rs: readonly number[]): Summary {
  const out: Summary = { wins: 0, losses: 0, sumWin: 0, sumLoss: 0, total: 0 }
  for (const r of rs) {
    out.total += r
    if (r > 0) {
      out.wins += 1
      out.sumWin += r
    } else if (r < 0) {
      out.losses += 1
      out.sumLoss += r
    }
  }
  return out
}

function finite(x: number): number {
  return Number.isFinite(x) ? x : 0
}

function groupStats<K extends string | number>(
  trades: readonly Trade[],
  keyOf: (t: Trade) => K,
): Array<{ key: K; trades: number; totalR: number; expectancyR: number; winRate: number }> {
  const groups = new Map<K, { n: number; total: number; wins: number }>()
  for (const t of trades) {
    const key = keyOf(t)
    let g = groups.get(key)
    if (g === undefined) {
      g = { n: 0, total: 0, wins: 0 }
      groups.set(key, g)
    }
    g.n += 1
    g.total += t.rMultiple
    if (t.rMultiple > 0) g.wins += 1
  }
  return Array.from(groups, ([key, g]) => ({
    key,
    trades: g.n,
    totalR: finite(g.total),
    expectancyR: finite(g.total / g.n),
    winRate: finite(g.wins / g.n),
  }))
}

function bootstrapMeanCI(rs: readonly number[], seed: number, resamples: number): [number, number] {
  const n = rs.length
  if (n === 0 || resamples <= 0) return [0, 0]
  const rand = mulberry32(seed)
  const means = new Float64Array(resamples)
  for (let b = 0; b < resamples; b++) {
    let sum = 0
    for (let i = 0; i < n; i++) sum += rs[Math.floor(rand() * n)]
    means[b] = sum / n
  }
  means.sort()
  return [finite(quantile(means, 0.025)), finite(quantile(means, 0.975))]
}

/** Linear-interpolation quantile (type 7) of an ascending array. */
function quantile(sorted: Float64Array, p: number): number {
  const h = (sorted.length - 1) * p
  const lo = Math.floor(h)
  const hi = Math.ceil(h)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (h - lo)
}

function sortedByTime(equity: readonly EquityPoint[]): readonly EquityPoint[] {
  for (let i = 1; i < equity.length; i++) {
    if (equity[i].time < equity[i - 1].time) return equity.slice().sort((a, b) => a.time - b.time)
  }
  return equity
}

function maxDrawdownPct(curve: readonly EquityPoint[], initialEquity: number): number {
  let peak = initialEquity
  let worst = 0
  for (const p of curve) {
    if (p.equity > peak) peak = p.equity
    if (peak > 0) {
      const dd = ((peak - p.equity) / peak) * 100
      if (dd > worst) worst = dd
    }
  }
  return worst
}

function maxDrawdownR(rs: readonly number[]): number {
  let cum = 0
  let peak = 0
  let worst = 0
  for (const r of rs) {
    cum += r
    if (cum > peak) peak = cum
    if (peak - cum > worst) worst = peak - cum
  }
  return worst
}

function longestLosingStreak(rs: readonly number[]): number {
  let best = 0
  let run = 0
  for (const r of rs) {
    run = r < 0 ? run + 1 : 0
    if (run > best) best = run
  }
  return best
}

function worstWindowSum(rs: readonly number[], size: number): number {
  const n = rs.length
  if (n === 0) return 0
  const w = Math.min(size, n)
  let sum = 0
  for (let i = 0; i < w; i++) sum += rs[i]
  let worst = sum
  for (let i = w; i < n; i++) {
    sum += rs[i] - rs[i - w]
    if (sum < worst) worst = sum
  }
  return worst
}

function dailyReturns(curve: readonly EquityPoint[], initialEquity: number): number[] {
  const out: number[] = []
  if (curve.length === 0) return out
  const days: number[] = []
  const values: number[] = []
  for (const p of curve) {
    const day = Math.floor(p.time / DAY_MS)
    if (days.length > 0 && days[days.length - 1] === day) values[values.length - 1] = p.equity
    else {
      days.push(day)
      values.push(p.equity)
    }
  }
  let prev = initialEquity
  let prevDay = days[0] - 1
  for (let i = 0; i < days.length; i++) {
    for (let d = prevDay + 1; d < days[i]; d++) out.push(0)
    out.push(prev > 0 ? values[i] / prev - 1 : 0)
    prev = values[i]
    prevDay = days[i]
  }
  return out
}

function mean(xs: readonly number[]): number {
  let sum = 0
  for (const x of xs) sum += x
  return sum / xs.length
}

function sharpe(daily: readonly number[]): number {
  const n = daily.length
  if (n < 2) return 0
  const m = mean(daily)
  let ss = 0
  for (const r of daily) ss += (r - m) * (r - m)
  const sd = Math.sqrt(ss / (n - 1))
  return sd > 0 ? (m / sd) * ANNUALISATION : 0
}

function sortino(daily: readonly number[]): number {
  const n = daily.length
  if (n < 2) return 0
  const m = mean(daily)
  let ss = 0
  for (const r of daily) if (r < 0) ss += r * r
  const dd = Math.sqrt(ss / n)
  return dd > 0 ? (m / dd) * ANNUALISATION : 0
}

function exposure(trades: readonly Trade[], curve: readonly EquityPoint[]): number {
  if (curve.length < 2) return 0
  const lo = curve[0].time
  const hi = curve[curve.length - 1].time
  const span = hi - lo
  if (span <= 0) return 0
  const intervals: Array<[number, number]> = []
  for (const t of trades) {
    const a = Math.max(lo, t.entryTime)
    const b = Math.min(hi, t.exitTime)
    if (b > a) intervals.push([a, b])
  }
  intervals.sort((x, y) => x[0] - y[0] || x[1] - y[1])
  let covered = 0
  let curStart = Number.NaN
  let curEnd = Number.NaN
  for (const [a, b] of intervals) {
    if (Number.isNaN(curEnd) || a > curEnd) {
      if (!Number.isNaN(curEnd)) covered += curEnd - curStart
      curStart = a
      curEnd = b
    } else if (b > curEnd) curEnd = b
  }
  if (!Number.isNaN(curEnd)) covered += curEnd - curStart
  return Math.min(1, covered / span)
}
