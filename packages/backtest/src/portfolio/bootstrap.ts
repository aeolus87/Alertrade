/**
 * Stationary block bootstrap (Politis & Romano, 1994) of an account's daily fixed-size returns:
 * how deep could the drawdown have been over the same number of days?
 *
 * Unlike the trade-order reshuffle (validate/monte-carlo.ts), it keeps what happened on the same
 * days together: ten correlated positions that fell on the same day stay one bad day, and blocks
 * (mean length `meanBlock` days) keep losing streaks and volatility clusters. Seeded
 * (mulberry32), so a seed always gives the same answer.
 */
import { mulberry32 } from '../engine/prng.js'
import { quantileSorted } from '../validate/stats.js'

export interface BlockBootstrapOptions {
  runs: number
  seed: number
  /** Mean block length in days (geometric block lengths). */
  meanBlock: number
}

export interface BlockBootstrapSummary {
  runs: number
  seed: number
  meanBlock: number
  days: number
  observedMaxDrawdownPct: number
  p50: number
  p95: number
  p99: number
  max: number
  /** Share of paths whose equity reached zero (drawdown counted as 100% there). */
  ruinShare: number
}

/** Max drawdown (% of peak, 100 at or below zero) of 1 + cumulative sum of `r`. */
export function fixedSizeMaxDrawdownPct(r: ArrayLike<number>): number {
  let v = 1
  let peak = 1
  let worst = 0
  for (let i = 0; i < r.length; i++) {
    v += r[i]
    if (v > peak) peak = v
    if (v <= 0) return 100
    const dd = ((peak - v) / peak) * 100
    if (dd > worst) worst = dd
  }
  return worst
}

export function blockBootstrapDrawdown(
  returns: readonly number[],
  o: BlockBootstrapOptions,
): BlockBootstrapSummary {
  const n = returns.length
  if (!Number.isInteger(o.runs) || o.runs < 1) throw new Error('blockBootstrap: runs must be >= 1')
  if (!(o.meanBlock >= 1)) throw new Error('blockBootstrap: meanBlock must be >= 1')
  const observed = fixedSizeMaxDrawdownPct(returns)
  if (n === 0) {
    return {
      runs: o.runs,
      seed: o.seed,
      meanBlock: o.meanBlock,
      days: 0,
      observedMaxDrawdownPct: 0,
      p50: 0,
      p95: 0,
      p99: 0,
      max: 0,
      ruinShare: 0,
    }
  }
  const rand = mulberry32(o.seed)
  const pNew = 1 / o.meanBlock
  const path = new Float64Array(n)
  const dds = new Float64Array(o.runs)
  let ruined = 0
  for (let run = 0; run < o.runs; run++) {
    let idx = Math.floor(rand() * n)
    for (let i = 0; i < n; i++) {
      if (i > 0) idx = rand() < pNew ? Math.floor(rand() * n) : (idx + 1) % n
      path[i] = returns[idx]
    }
    const dd = fixedSizeMaxDrawdownPct(path)
    if (dd >= 100) ruined++
    dds[run] = dd
  }
  dds.sort()
  return {
    runs: o.runs,
    seed: o.seed,
    meanBlock: o.meanBlock,
    days: n,
    observedMaxDrawdownPct: observed,
    p50: quantileSorted(dds, 0.5),
    p95: quantileSorted(dds, 0.95),
    p99: quantileSorted(dds, 0.99),
    max: dds[dds.length - 1],
    ruinShare: ruined / o.runs,
  }
}
