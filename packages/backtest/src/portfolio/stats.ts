/**
 * Account-level statistics from daily returns: what the whole account did, not the average trade.
 *
 * Two return bases:
 *  - fixed-size: return_d = (equity change on day d) / initial equity. This is the account the
 *    engine simulates (position size is set from the initial equity and does not compound), so
 *    the curve is 1 + cumulative sum. Strategies and volatility-matched benchmarks use it.
 *  - compounded: return_d = value_d / value_{d−1} − 1, curve = cumulative product. Plain
 *    buy-and-hold benchmarks at their natural scale use it.
 *
 * Every series is one value per calendar day (crypto trades every day), so annualising uses 365.
 */
import type { EquityPoint } from '../types.js'

export const DAY_MS = 86_400_000
export const DAYS_PER_YEAR = 365

/** Day index (days since epoch) of a daily bar that opens at `openTime`. */
export const dayOf = (openTime: number): number => Math.floor(openTime / DAY_MS)

/**
 * Fixed-size daily returns over [startDay, endDay) from an engine equity curve. The engine marks
 * equity at each bar's close (`openTime + 1 day`), so a point belongs to the bar that opened one
 * day earlier. Days with no point (no bar from any symbol) return 0.
 */
export function fixedSizeReturns(
  equity: readonly EquityPoint[],
  initialEquity: number,
  startDay: number,
  endDay: number,
): number[] {
  if (!(initialEquity > 0)) throw new Error('fixedSizeReturns: initial equity must be > 0')
  const byDay = new Map<number, number>()
  for (const p of equity) byDay.set(Math.floor((p.time - 1) / DAY_MS), p.equity)
  const out: number[] = []
  let prev = initialEquity
  for (let d = startDay; d < endDay; d++) {
    const v = byDay.get(d)
    if (v === undefined) out.push(0)
    else {
      out.push((v - prev) / initialEquity)
      prev = v
    }
  }
  return out
}

export interface DrawdownStats {
  /** Peak-to-trough, % of the peak; 100 once the curve reaches zero. */
  maxDrawdownPct: number
  /** Days from the start of the worst drawdown to its trough. */
  maxDrawdownDays: number
  /** Longest stretch, in days, spent below a previous peak. */
  longestUnderwaterDays: number
}

function drawdowns(curve: readonly number[]): DrawdownStats {
  let peak = 1
  let peakAt = -1
  let worst = 0
  let worstDays = 0
  let underwater = 0
  let longest = 0
  for (let i = 0; i < curve.length; i++) {
    const v = curve[i]
    if (v >= peak) {
      peak = v
      peakAt = i
      underwater = 0
    } else {
      underwater++
      if (underwater > longest) longest = underwater
    }
    const dd = v <= 0 ? 100 : peak > 0 ? ((peak - v) / peak) * 100 : 0
    if (dd > worst) {
      worst = dd
      worstDays = i - peakAt
    }
  }
  return { maxDrawdownPct: worst, maxDrawdownDays: worstDays, longestUnderwaterDays: longest }
}

export interface PortfolioStats extends DrawdownStats {
  basis: 'fixed-size' | 'compounded'
  days: number
  /** Fixed-size: mean daily return × 365 (simple, % of initial). Compounded: CAGR. */
  annualReturnPct: number
  totalReturnPct: number
  annualVolPct: number
  /** Mean / sd of daily returns × √365 (no risk-free rate). */
  sharpe: number
  sortino: number
  /** annualReturnPct / maxDrawdownPct (0 when there is no drawdown). */
  calmar: number
  worstDayPct: number
  /** Share of days with a non-zero return, 0..1 (a proxy for time in the market). */
  activeDays: number
}

function moments(r: readonly number[]): { mean: number; sd: number; downside: number } {
  const n = r.length
  if (n < 2) return { mean: n === 1 ? r[0] : 0, sd: 0, downside: 0 }
  let sum = 0
  for (const x of r) sum += x
  const mean = sum / n
  let ss = 0
  let ds = 0
  for (const x of r) {
    ss += (x - mean) * (x - mean)
    if (x < 0) ds += x * x
  }
  return { mean, sd: Math.sqrt(ss / (n - 1)), downside: Math.sqrt(ds / n) }
}

export function portfolioStats(
  returns: readonly number[],
  basis: 'fixed-size' | 'compounded',
): PortfolioStats {
  const n = returns.length
  const curve: number[] = new Array<number>(n)
  let v = 1
  for (let i = 0; i < n; i++) {
    v = basis === 'fixed-size' ? v + returns[i] : v * (1 + returns[i])
    curve[i] = v
  }
  const { mean, sd, downside } = moments(returns)
  const years = n / DAYS_PER_YEAR
  const total = n > 0 ? curve[n - 1] - 1 : 0
  const annual =
    basis === 'fixed-size'
      ? mean * DAYS_PER_YEAR
      : years > 0 && 1 + total > 0
        ? Math.pow(1 + total, 1 / years) - 1
        : -1
  const dd = drawdowns(curve)
  let worstDay = 0
  let active = 0
  for (const x of returns) {
    if (x < worstDay) worstDay = x
    if (x !== 0) active++
  }
  const root = Math.sqrt(DAYS_PER_YEAR)
  return {
    basis,
    days: n,
    annualReturnPct: annual * 100,
    totalReturnPct: total * 100,
    annualVolPct: sd * root * 100,
    sharpe: sd > 0 ? (mean / sd) * root : 0,
    sortino: downside > 0 ? (mean / downside) * root : 0,
    calmar: dd.maxDrawdownPct > 0 ? (annual * 100) / dd.maxDrawdownPct : 0,
    worstDayPct: worstDay * 100,
    activeDays: n > 0 ? active / n : 0,
    ...dd,
  }
}

/** `returns` scaled so their sample volatility equals `targetVolPct` (annual, %). */
export function scaleToVol(returns: readonly number[], targetVolPct: number): number[] {
  const { sd } = moments(returns)
  if (!(sd > 0)) return returns.map(() => 0)
  const k = targetVolPct / 100 / Math.sqrt(DAYS_PER_YEAR) / sd
  return returns.map((x) => x * k)
}
