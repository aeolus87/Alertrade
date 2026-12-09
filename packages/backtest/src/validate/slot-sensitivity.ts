/**
 * Slot-order sensitivity (gate 2e, informational): reruns of one backtest that differ only in
 * `risk.slotSeed`, i.e. in which symbol wins a contended position slot or the last notional
 * headroom within a time step (engine/slot-order.ts). Same parameters, data and costs, so these
 * are not trials: nothing is selected on the seed.
 */
import { runBacktest, type RunBacktestOptions } from '../engine/run.js'
import { resolveSlotRule } from '../engine/slot-order.js'
import type { BlockedSignal, EngineConfig, Metrics, SlotOrder } from '../types.js'
import { SLOT_ORDER } from './constants.js'

/** Signals blocked because the slots or the notional headroom were taken. */
export interface SlotContention {
  /** Every signal ends as exactly one trade or one blocked record: trades + blocked. */
  signals: number
  maxConcurrent: number
  zeroSize: number
  /** maxConcurrent + zeroSize. */
  blocked: number
  /** blocked / signals (0 without signals). */
  share: number
}

export function slotContention(run: {
  trades: readonly unknown[]
  blocked: readonly BlockedSignal[]
}): SlotContention {
  let maxConcurrent = 0
  let zeroSize = 0
  for (const b of run.blocked) {
    if (b.reason === 'max-concurrent') maxConcurrent += 1
    else if (b.reason === 'zero-size') zeroSize += 1
  }
  const signals = run.trades.length + run.blocked.length
  const blocked = maxConcurrent + zeroSize
  return { signals, maxConcurrent, zeroSize, blocked, share: signals > 0 ? blocked / signals : 0 }
}

/** Why the sensitivity check can't say anything for this run, or null when it applies. */
export function slotSkipReason(symbols: number, base: SlotContention): string | null {
  if (symbols < 2) return 'single symbol: nothing competes for slots or notional'
  if (base.blocked === 0) {
    return 'the base run never blocked a signal for slots (max-concurrent) or notional (zero-size), so the slot order cannot change it'
  }
  return null
}

/** The rerun seeds, fixed in advance: base seed + 1 … + runs (mod 2^32). */
export function sensitivitySeeds(config: EngineConfig, runs: number = SLOT_ORDER.runs): number[] {
  const base = resolveSlotRule(config.risk).seed
  return Array.from({ length: runs }, (_, i) => (base + i + 1) % 4_294_967_296)
}

/** `config` with the slot rule replaced (deep enough that the original is never mutated). */
export function withSlotRule(config: EngineConfig, order: SlotOrder, seed?: number): EngineConfig {
  const risk = { ...config.risk, slotOrder: order }
  if (seed !== undefined) risk.slotSeed = seed
  return { costs: { ...config.costs }, risk }
}

export interface SlotRunSummary {
  trades: number
  wins: number
  losses: number
  expectancyR: number
  profitFactorR: number
  contention: SlotContention
}

export interface SlotSeedRun extends SlotRunSummary {
  seed: number
}

export function summarizeSlotRun(run: {
  trades: readonly unknown[]
  blocked: readonly BlockedSignal[]
  metrics: Metrics
}): SlotRunSummary {
  return {
    trades: run.metrics.trades,
    wins: run.metrics.wins,
    losses: run.metrics.losses,
    expectancyR: run.metrics.expectancyR,
    profitFactorR: run.metrics.profitFactorR,
    contention: slotContention(run),
  }
}

/** Rerun `options` once per seed with the 'random' slot order. */
export function runSlotSeeds(options: RunBacktestOptions, seeds: readonly number[]): SlotSeedRun[] {
  return seeds.map((seed) => ({
    seed,
    ...summarizeSlotRun(
      runBacktest({ ...options, config: withSlotRule(options.config, 'random', seed) }),
    ),
  }))
}
