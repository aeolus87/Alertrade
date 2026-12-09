/**
 * Monte Carlo reshuffle of trade order (BACKTEST-PLAN §3 stage 2): the same trades in a random
 * order, many times, to see how deep the drawdown and how long the losing streak could have been
 * by luck of sequencing alone.
 *
 *  - Drawdown in R: cumulative R peak-to-trough.
 *  - Drawdown in %: equity = initial + cumulative netPnl (the fixed-size, non-compounding account
 *    the engine simulates, so it reflects the planned risk % and any notional-cap shrinkage),
 *    measured from the running peak like the engine's maxDrawdownPct. Once equity reaches zero the
 *    shuffle counts as ruin and its drawdown is capped at 100%.
 *  - Shuffles use a seeded Fisher–Yates (mulberry32), so a seed always gives the same summary.
 */
import { mulberry32 } from '../engine/prng.js'
import type { MonteCarloQuantiles, MonteCarloSummary } from '../types.js'
import { quantileSorted } from './stats.js'

export interface McTrade {
  rMultiple: number
  netPnl: number
}

export interface MonteCarloOptions {
  runs: number
  seed: number
  initialEquity: number
  thresholdPct: number
}

export interface PathStats {
  maxDrawdownPct: number
  maxDrawdownR: number
  longestLosingStreak: number
  ruined: boolean
}

/** Drawdown (% and R), losing streak and ruin of one ordered trade sequence. */
export function pathStats(trades: readonly McTrade[], initialEquity: number): PathStats {
  let cumR = 0
  let peakR = 0
  let ddR = 0
  let equity = initialEquity
  let peak = initialEquity
  let ddPct = 0
  let streak = 0
  let longest = 0
  let ruined = false
  for (const t of trades) {
    cumR += t.rMultiple
    if (cumR > peakR) peakR = cumR
    if (peakR - cumR > ddR) ddR = peakR - cumR
    equity += t.netPnl
    if (equity > peak) peak = equity
    if (equity <= 0) ruined = true
    if (peak > 0) {
      const dd = Math.min(100, ((peak - equity) / peak) * 100)
      if (dd > ddPct) ddPct = dd
    }
    streak = t.rMultiple < 0 ? streak + 1 : 0
    if (streak > longest) longest = streak
  }
  return {
    maxDrawdownPct: ruined ? 100 : ddPct,
    maxDrawdownR: ddR,
    longestLosingStreak: longest,
    ruined,
  }
}

function quantiles(observed: number, values: Float64Array): MonteCarloQuantiles {
  values.sort()
  return {
    observed,
    p50: quantileSorted(values, 0.5),
    p95: quantileSorted(values, 0.95),
    p99: quantileSorted(values, 0.99),
    max: values.length ? values[values.length - 1] : 0,
  }
}

export function monteCarloReshuffle(
  trades: readonly McTrade[],
  options: MonteCarloOptions,
): MonteCarloSummary {
  const n = trades.length
  const runs = Math.max(0, Math.floor(options.runs))
  const observed = pathStats(trades, options.initialEquity)
  const dd = new Float64Array(runs)
  const ddR = new Float64Array(runs)
  const streak = new Float64Array(runs)
  let ruins = 0
  const rand = mulberry32(options.seed)
  const order = trades.slice()
  for (let k = 0; k < runs; k++) {
    // Fisher–Yates on a fresh copy each run, so every shuffle is a uniform permutation.
    for (let i = 0; i < n; i++) order[i] = trades[i]
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1))
      const tmp = order[i]
      order[i] = order[j]
      order[j] = tmp
    }
    const s = pathStats(order, options.initialEquity)
    dd[k] = s.maxDrawdownPct
    ddR[k] = s.maxDrawdownR
    streak[k] = s.longestLosingStreak
    if (s.ruined) ruins += 1
  }
  return {
    runs,
    seed: options.seed,
    trades: n,
    maxDrawdownPct: quantiles(observed.maxDrawdownPct, dd),
    maxDrawdownR: quantiles(observed.maxDrawdownR, ddR),
    longestLosingStreak: quantiles(observed.longestLosingStreak, streak),
    ruinShare: runs > 0 ? ruins / runs : 0,
    thresholdPct: options.thresholdPct,
  }
}
