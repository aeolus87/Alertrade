/**
 * Stage 3, placebo: N random-entry runs matched to the strategy, and where the strategy's
 * expectancy falls in their distribution (BACKTEST-PLAN §3: beat the 95th percentile).
 *
 * Matching (every choice is written into the report, see `PlaceboMatchReport.choices`):
 *  - same symbols, interval, window, costs and risk rules (same candles, same EngineConfig);
 *  - trade count: the per-bar entry probability is calibrated on separate seeds until the mean
 *    trade count is within ±3% of the strategy's; the gate needs the median of the measured runs
 *    within ±10%, otherwise it is 'not-testable' (and blocks the verdict);
 *  - side mix: entries are long with the strategy's long share (1 or 0 for one-sided strategies);
 *  - holding time: time stop = the strategy's median bars held;
 *  - stop: atrStop = the strategy's median initial stop distance in ATR(14) at the signal bar;
 *  - target: the median planned target in R of the strategy's trades that had one, or no target
 *    when fewer than half of them did.
 */
import { atrSeries } from '@alertrade/core'
import {
  INTERVAL_MS,
  type Candle,
  type Interval,
  type PlaceboMatchReport,
  type Side,
  type Trade,
} from '../types.js'
import { PLACEBO } from './constants.js'
import type { PlaceboJob, PlaceboRun, PlaceboRunner } from './placebo-pool.js'
import type { PlaceboShape } from './placebo-strategy.js'
import { mean, median } from './stats.js'

export interface PlaceboMatch {
  shape: PlaceboShape
  targetTrades: number
  /** Strategy medians the shape was derived from. */
  strategy: {
    longShare: number
    medianBarsHeld: number
    medianStopAtr: number
    stopSamples: number
    targetShare: number
    medianTargetR: number | null
  }
}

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

/** Derive the placebo's shape from the strategy's trades; null when there are no trades. */
export function derivePlaceboMatch(
  trades: readonly Trade[],
  data: Readonly<Record<string, readonly Candle[]>>,
  interval: Interval,
  sides: readonly Side[],
): PlaceboMatch | null {
  if (trades.length === 0) return null
  const ms = INTERVAL_MS[interval]
  const atrCache = new Map<string, number[]>()
  const stopAtr: number[] = []
  const targetR: number[] = []
  let longs = 0
  for (const t of trades) {
    if (t.side === 'long') longs += 1
    if (t.target !== undefined && t.riskPerUnit > 0)
      targetR.push(Math.abs(t.target - t.entryPrice) / t.riskPerUnit)
    const candles = data[t.symbol]
    if (!candles) continue
    let atr = atrCache.get(t.symbol)
    if (!atr) {
      atr = atrSeries(candles as Candle[], PLACEBO.atrPeriod)
      atrCache.set(t.symbol, atr)
    }
    const idx = lowerBound(candles, t.signalTime - ms)
    const a = atr[idx]
    if (
      idx < candles.length &&
      candles[idx].openTime === t.signalTime - ms &&
      Number.isFinite(a) &&
      a > 0
    ) {
      stopAtr.push(t.riskPerUnit / a)
    }
  }
  const oneSided = sides.length === 1 ? sides[0] : null
  const longShare = oneSided === 'long' ? 1 : oneSided === 'short' ? 0 : longs / trades.length
  const medianBarsHeld = median(trades.map((t) => t.barsHeld))
  const medianStopAtr = stopAtr.length ? median(stopAtr) : 2
  const targetShare = targetR.length / trades.length
  const medianTargetR = targetR.length ? median(targetR) : null
  const hasTarget =
    targetShare >= PLACEBO.minTargetShare && medianTargetR !== null && medianTargetR > 0
  return {
    targetTrades: trades.length,
    shape: {
      atrPeriod: PLACEBO.atrPeriod,
      atrStop: round4(medianStopAtr),
      rr: hasTarget ? round4(medianTargetR as number) : null,
      timeStopBars: Math.max(1, Math.round(medianBarsHeld)),
      longShare,
    },
    strategy: {
      longShare: longs / trades.length,
      medianBarsHeld,
      medianStopAtr,
      stopSamples: stopAtr.length,
      targetShare,
      medianTargetR,
    },
  }
}

function round4(x: number): number {
  return Math.round(x * 10_000) / 10_000
}

/** First guess: trades per flat bar, with flat bars ≈ all bars minus the bars spent in trades. */
export function initialProbability(
  targetTrades: number,
  totalBars: number,
  holdBars: number,
): number {
  const flat = Math.max(totalBars - targetTrades * Math.max(1, holdBars), totalBars * 0.05, 1)
  return Math.min(1, Math.max(1e-6, targetTrades / flat))
}

export interface Calibration {
  probability: number
  meanTrades: number
  iterations: Array<{ probability: number; meanTrades: number }>
  seeds: number[]
  /** False when even probability 1 can't reach the target (the strategy trades more often). */
  reachable: boolean
}

/**
 * Calibrate the entry probability: mean trade count over `seeds` runs within `tolerance` of the
 * target. Trade count rises monotonically with p; multiplicative steps until the target is
 * bracketed, then linear interpolation inside the bracket. Returns the best probability tried.
 */
export async function calibrateProbability(
  runner: PlaceboRunner,
  target: number,
  initial: number,
  options: { seeds: number[]; tolerance: number; maxIterations: number },
): Promise<Calibration> {
  const iterations: Array<{ probability: number; meanTrades: number }> = []
  let p = Math.min(1, Math.max(1e-6, initial))
  let lo: { p: number; m: number } | null = null
  let hi: { p: number; m: number } | null = null
  let reachable = true
  for (let k = 0; k < options.maxIterations; k++) {
    const runs = await runner.run(options.seeds.map((seed) => ({ seed, probability: p })))
    const m = mean(runs.map((r) => r.trades))
    iterations.push({ probability: p, meanTrades: m })
    if (Math.abs(m - target) <= options.tolerance * target) break
    if (m < target) {
      if (p >= 1) {
        reachable = false
        break
      }
      if (lo === null || p > lo.p) lo = { p, m }
    } else if (hi === null || p < hi.p) hi = { p, m }
    let next: number
    if (lo !== null && hi !== null) next = lo.p + ((target - lo.m) * (hi.p - lo.p)) / (hi.m - lo.m)
    else if (m <= 0) next = p * 10
    else next = (p * target) / m
    p = Math.min(1, Math.max(1e-6, next))
  }
  const best = iterations.reduce((a, b) =>
    Math.abs(b.meanTrades - target) < Math.abs(a.meanTrades - target) ? b : a,
  )
  return {
    probability: best.probability,
    meanTrades: best.meanTrades,
    iterations,
    seeds: options.seeds,
    reachable,
  }
}

/** Seeds of the measured runs: base, base + 1, …; jobs in seed order. */
export function placeboJobs(runs: number, seedBase: number, probability: number): PlaceboJob[] {
  return Array.from({ length: runs }, (_, i) => ({ seed: seedBase + i, probability }))
}

/** Plain-language record of every matching choice. */
export function describeMatch(
  match: PlaceboMatch,
  calibration: Calibration,
  context: { universe: string; window: string; costs: string; runs: PlaceboRun[] },
): PlaceboMatchReport {
  const s = match.strategy
  const shape = match.shape
  const realizedHold = median(context.runs.map((r) => r.medianBarsHeld))
  const choices = [
    `Same candles and engine config as the strategy run: ${context.universe}, ${context.window}, ${context.costs}, same risk rules (risk %, max positions, daily loss limit, cooldown).`,
    `Trade count: entry probability per flat bar calibrated to ${calibration.probability.toPrecision(4)} on seeds ${calibration.seeds.join(', ')} ` +
      `(not reused for the measured runs): mean ${calibration.meanTrades.toFixed(1)} trades vs the strategy's ${match.targetTrades} ` +
      `after ${calibration.iterations.length} step(s)${calibration.reachable ? '' : '; even probability 1 cannot reach the strategy’s trade count'}. ` +
      `Gate tolerance: median of the measured runs within ±${PLACEBO.tradeTolerance * 100}%.`,
    shape.longShare >= 1
      ? 'Side mix: the strategy is long-only, so the placebo is long-only.'
      : shape.longShare <= 0
        ? 'Side mix: the strategy is short-only, so the placebo is short-only.'
        : `Side mix: ${(s.longShare * 100).toFixed(1)}% of the strategy's trades are long, so each placebo entry is long with probability ${shape.longShare.toFixed(3)} (hash of seed, symbol and bar time).`,
    `Holding time: time stop ${shape.timeStopBars} bar(s) = the strategy's median bars held (${s.medianBarsHeld}). Stops and targets end some placebo trades earlier: realized median of the run medians ${realizedHold.toFixed(1)} bar(s).`,
    s.stopSamples > 0
      ? `Stop: ${shape.atrStop} × ATR(${shape.atrPeriod}) from the signal close = the strategy's median initial stop distance (|entry − stop| / ATR(${shape.atrPeriod}) at the signal bar, ${s.stopSamples} trades).`
      : `Stop: no ATR sample available for the strategy's trades; default ${shape.atrStop} × ATR(${shape.atrPeriod}).`,
    shape.rr !== null
      ? `Target: ${shape.rr}R = the median planned target of the ${(s.targetShare * 100).toFixed(0)}% of strategy trades that had a fixed target.`
      : `Target: none. Only ${(s.targetShare * 100).toFixed(0)}% of the strategy's trades had a fixed target (below ${PLACEBO.minTargetShare * 100}%), so placebo trades exit by stop or time stop only.`,
    'Not matched: the strategy’s entry order types (placebo enters at market on the next open), trailing stops, manage() exits and stop moves; the time stop stands in for them.',
  ]
  return {
    targetTrades: match.targetTrades,
    probability: calibration.probability,
    longShare: shape.longShare,
    timeStopBars: shape.timeStopBars,
    atrStop: shape.atrStop,
    atrPeriod: shape.atrPeriod,
    rr: shape.rr,
    choices,
  }
}
