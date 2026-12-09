/** Paper-bot defaults: MEXC spot costs and team risk rules, plus loop tuning. */
import { DEFAULT_RISK, type CostModel, type EngineConfig, type RiskConfig } from '../types.js'
import type { EngineConfigOverrides } from './types.js'

/** MEXC spot: 0.1% per side, 5 bps market slippage, 10 bps on protective stop exits. */
export const PAPER_DEFAULT_COSTS: CostModel = {
  takerFeePct: 0.1,
  makerFeePct: 0.1,
  slippageBps: 5,
  stopSlippageBps: 10,
}

/**
 * Spot (no shorts, no leverage), 1% risk on 10,000 USDT, 3 losses/day, 3-bar cooldown.
 * Compounding is ON for paper sizing (1% of realized equity; decided 2026-12-08, toggle with
 * --no-compounding). Validation and backtests stay non-compounding (DEFAULT_RISK).
 */
export const PAPER_DEFAULT_RISK: RiskConfig = {
  ...DEFAULT_RISK,
  initialEquity: 10_000,
  riskPct: 1,
  compounding: true,
  maxLossesPerDay: 3,
  cooldownBarsAfterLoss: 3,
  allowShorts: false,
  maxNotionalPct: 100,
}

export function paperEngineConfig(overrides: EngineConfigOverrides = {}): EngineConfig {
  return {
    costs: { ...PAPER_DEFAULT_COSTS, ...stripUndefined(overrides.costs ?? {}) },
    risk: { ...PAPER_DEFAULT_RISK, ...stripUndefined(overrides.risk ?? {}) },
  }
}

/** Rolling window kept per series: max(5000, 3 × warmupBars). */
export function defaultWindowBars(warmupBars: number): number {
  return Math.max(5000, 3 * warmupBars)
}

/** Warm-up history fetched for an empty series: max(1000, 3 × warmupBars), within the window. */
export function defaultHistoryBars(warmupBars: number, windowBars: number): number {
  return Math.min(windowBars, Math.max(1000, 3 * warmupBars))
}

export const PAPER_TUNING = {
  pollDelayMs: 15_000,
  lagRetries: 3,
  lagRetryMs: 5_000,
  errorBackoffMs: 5_000,
  maxErrorBackoffMs: 300_000,
  heartbeatMs: 60_000,
  catchUpPersistEvery: 100,
} as const

export type PaperTuning = { -readonly [K in keyof typeof PAPER_TUNING]: number }

function stripUndefined<T extends object>(value: T): Partial<T> {
  const out: Partial<T> = {}
  for (const [k, v] of Object.entries(value))
    if (v !== undefined) (out as Record<string, unknown>)[k] = v
  return out
}
