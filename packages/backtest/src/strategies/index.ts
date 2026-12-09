/**
 * Strategy registry. Every implemented catalog card is added here.
 * Owned by the strategies module; other modules only call `getStrategy` / `listStrategies`.
 */
import type { Strategy } from '../types.js'
import { base2RandomEntry } from './base-2-random.js'
import { at01bTenSlots, at01RegimeBreakout } from './at-01-regime-breakout.js'
import { at02BearBreakdown } from './at-02-bear-breakdown.js'
import { at03BtcRegime } from './at-03-btc-regime.js'
import { at04RelativeStrength } from './at-04-relative-strength.js'
import { at05Tsmom } from './at-05-tsmom.js'
import { at09TsmomEnsemble, at10BtcEth } from './at-09-tsmom-ensemble.js'
import { base3EmaTrend } from './base-3-ema-trend.js'
import { cb02SmaPullback } from './cb-02-sma-pullback.js'
import { cr02EmaRsiScalp } from './cr-02-ema-rsi-scalp.js'
import { f10CounterTrend } from './f10-counter-trend.js'
import { f1LevelPullback } from './f1-level-pullback.js'
import { f3RangeReversal } from './f3-range-reversal.js'
import { f4FalseBreakout } from './f4-false-breakout.js'
import { f5BreakoutRetest } from './f5-breakout-retest.js'
import { f6CompressionBo } from './f6-compression-bo.js'
import { f7FreshZone } from './f7-fresh-zone.js'
import { f8VolumeSignal } from './f8-volume-signal.js'
import { f9Mtf } from './f9-mtf.js'
import { pa10MaPullback } from './pa-10-ma-pullback.js'
import { pa13StopAndReverse } from './pa-13-sar.js'
import { pa14HighBreakout } from './pa-14-200d-high.js'
import { team01 } from './team-01.js'

const registry = new Map<string, Strategy>()

export function registerStrategy(strategy: Strategy): void {
  if (registry.has(strategy.id)) throw new Error(`Duplicate strategy id: ${strategy.id}`)
  registry.set(strategy.id, strategy)
}

export function getStrategy(id: string): Strategy {
  const s = registry.get(id)
  if (!s)
    throw new Error(
      `Unknown strategy: ${id}. Known: ${[...registry.keys()].join(', ') || '(none)'}`,
    )
  return s
}

export function listStrategies(): Strategy[] {
  return [...registry.values()]
}

// Wave 0: baselines and engine checks. (BASE-1 buy & hold is a benchmark, see baselines.ts.)
registerStrategy(base2RandomEntry)
registerStrategy(base3EmaTrend)
registerStrategy(pa14HighBreakout)
registerStrategy(pa13StopAndReverse)
// Wave 1: the team's method and its family (F2, moving-average pullbacks).
registerStrategy(team01)
registerStrategy(cb02SmaPullback)
registerStrategy(pa10MaPullback)
registerStrategy(cr02EmaRsiScalp)
// Waves 2 and 3: one canonical strategy per family (F1 level pullbacks, F7 fresh zones, F6
// compression breakouts, F5 breakout-retests); card differences are parameter switches.
registerStrategy(f1LevelPullback)
registerStrategy(f7FreshZone)
registerStrategy(f6CompressionBo)
registerStrategy(f5BreakoutRetest)
// Waves 4 and 5: F3 range reversals, F4 false breakouts, F8 volume signals, F9 multi-timeframe,
// F10 counter-trend; one canonical strategy per family, card differences are switches.
registerStrategy(f3RangeReversal)
registerStrategy(f4FalseBreakout)
registerStrategy(f8VolumeSignal)
registerStrategy(f9Mtf)
registerStrategy(f10CounterTrend)
// Our own strategies (docs/research/own-strategies.md).
registerStrategy(at01RegimeBreakout)
registerStrategy(at01bTenSlots)
registerStrategy(at02BearBreakdown)
registerStrategy(at03BtcRegime)
registerStrategy(at04RelativeStrength)
registerStrategy(at05Tsmom)
registerStrategy(at09TsmomEnsemble)
registerStrategy(at10BtcEth)

export { buyAndHoldBenchmark, type BuyAndHold } from './baselines.js'
export { createRandomEntry, type RandomEntryOptions } from './base-2-random.js'
export { sarSide } from './pa-13-sar.js'
export { isDocumented, parseParamOverrides, type DocumentedStrategy, type ParamDoc } from './doc.js'
export { hashUniform } from './lib/hash.js'
