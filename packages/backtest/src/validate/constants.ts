/**
 * Fixed numbers of the validation protocol (BACKTEST-PLAN §3). Change them only by changing the
 * plan first: every pass bar here is the plan's default, written down before any run.
 */
import type { ValidationStage } from '../types.js'

/** In-sample start: earlier bars are indicator warm-up only. */
export const IS_START = '2019-01-01'
/** In-sample end / out-of-sample start (exclusive / inclusive). */
export const OOS_START = '2024-01-01'
/** Out-of-sample end / sealed-holdout start. */
export const SEALED_START = '2025-06-01'
export const SEALED_START_MS = Date.UTC(2025, 5, 1)

/** Stage windows; the sealed window ends at the last closed bar (computed at run time). */
export const STAGE_WINDOWS: Readonly<
  Record<ValidationStage, { start: string; end: string | null }>
> = {
  is: { start: IS_START, end: OOS_START },
  oos: { start: OOS_START, end: SEALED_START },
  sealed: { start: SEALED_START, end: null },
}

/** Stage 1, IS backtest (basket, costs on). */
export const STAGE1 = {
  minTrades: 200,
  minExpectancyR: 0.1,
  minProfitFactorR: 1.25,
  /** Calendar years of the IS window that must have positive total R. */
  minPositiveYears: 3,
  isYears: [2019, 2020, 2021, 2022, 2023] as readonly number[],
  /** No single symbol may contribute more than this share of the net total R. */
  maxSymbolProfitShare: 0.4,
} as const

/** Stage 2, robustness. */
export const ROBUSTNESS = {
  /** ±20% on every numeric parameter, one at a time. */
  perturbation: 0.2,
  /** Every neighbour must keep at least 70% of the base expectancy. */
  minNeighbourRatio: 0.7,
  costMultiplier: 2,
  monteCarloRuns: 1000,
  monteCarloSeed: 42,
} as const

/**
 * Pass bar for the 95th-percentile Monte Carlo drawdown, in % of initial equity at the planned
 * risk (1% per trade by default). The plan only says "survivable at the planned risk %"; we read
 * that as below 30%: about 30 consecutive 1R losses at 1% risk, a drawdown a team can still trade
 * through, and far from the ruin regime. Written here once, before any run, not tuned per strategy.
 */
export const MC_MAX_DRAWDOWN_PCT = 30

/**
 * Gate 2e, slot-order sensitivity: INFORMATIONAL, never a pass bar (bars are not added after
 * seeing results). The stage's base backtest is rerun with `runs` other slot seeds, fixed in
 * advance as base seed + 1 … + runs, to show how much the result depends on which symbol wins a
 * contended slot or the last notional headroom within a time step (engine/slot-order.ts).
 */
export const SLOT_ORDER = {
  runs: 5,
} as const

/** Stage 3, placebo. */
export const PLACEBO = {
  runs: 1000,
  /** Strategy expectancy must exceed this percentile of the placebo distribution. */
  percentile: 95,
  /** Placebo trade count must be within ±10% of the strategy's (calibrated on the median). */
  tradeTolerance: 0.1,
  /** Calibration stops once the mean trade count is within ±3% of the target. */
  calibrationTolerance: 0.03,
  calibrationSeeds: 4,
  calibrationMaxIterations: 10,
  /** Seeds for calibration runs are disjoint from the measured runs' seeds. */
  calibrationSeedBase: 1_000_000,
  atrPeriod: 14,
  /** Below this share of trades with a target, the placebo gets no target either. */
  minTargetShare: 0.5,
} as const

/** Stage 4, OOS (frozen parameters). */
export const OOS = {
  /** Expectancy must be strictly above this. */
  minExpectancyR: 0,
  minRatioToIs: 0.5,
  minProfitFactorR: 1.1,
} as const

/** Stage 5, cross-feed: same sign, size within a factor of ~2. */
export const CROSS_FEED = {
  maxRatio: 2,
  /** Below this many trades on either feed the comparison is noted as a small sample. */
  smallSample: 30,
} as const

export const VERDICTS = {
  fail: 'FAIL',
  is: 'PASS-IS (next: OOS)',
  oos: 'PASS-OOS (next: cross-feed/sealed)',
  sealed: 'PASS-SEALED (next: portfolio)',
} as const
