/**
 * Truncation parity for NON-default parameter variants. The generic lookahead guard
 * (lookahead.test.ts) runs every registered strategy with its defaults only; the family strategies'
 * switches (other triggers, modes, filters) are checked with this on the same synthetic market:
 * onBar at sampled bars (half at the variant's own signal bars) must equal onBar on arrays cut to
 * t + 1. Test helper; not exported from the package barrel.
 */
import { isDeepStrictEqual } from 'node:util'
import type { Params, Signal, Strategy } from '../types.js'
import { makeContext, syntheticMarket } from './test-utils.js'

export interface VariantParity {
  /** Signals on the full-data scan from warmupBars on. */
  signals: number
  /** Bars compared against truncated arrays. */
  checked: number
  mismatches: Array<{ index: number; full: Signal | null; cut: Signal | null }>
}

export function variantParity(
  strategy: Strategy,
  params: Params,
  { bars = 3_200, seed = 20_240_601, samples = 30 } = {},
): VariantParity {
  const market = syntheticMarket(strategy, bars, seed)
  const memo = new Map<string, unknown>()
  const at = (index: number, truncate: boolean): Signal | null =>
    strategy.onBar(
      makeContext({ strategy, market, index, truncate, params, memo: truncate ? undefined : memo }),
    )
  const hits: number[] = []
  for (let i = strategy.warmupBars; i < market.base.length; i++) if (at(i, false)) hits.push(i)

  const picks = new Set<number>()
  const fromSignals = Math.min(samples / 2, hits.length)
  for (let k = 0; k < fromSignals; k++) picks.add(hits[Math.floor((k * hits.length) / fromSignals)])
  const first = strategy.warmupBars
  const last = market.base.length - 1
  for (let k = 0; k < samples && picks.size < samples; k++) {
    picks.add(first + Math.floor((k * (last - first)) / (samples - 1)))
  }

  const mismatches: VariantParity['mismatches'] = []
  for (const index of [...picks].sort((a, b) => a - b)) {
    const full = at(index, false)
    const cut = at(index, true)
    if (!isDeepStrictEqual(full, cut)) mismatches.push({ index, full, cut })
  }
  return { signals: hits.length, checked: picks.size, mismatches }
}
