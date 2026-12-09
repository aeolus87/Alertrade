import { findSwingPoints, type Candle, type SwingPoint } from './market.js'

export const DEFAULT_SWING_LOOKBACK = 5

export type ConfirmedSwingPoint = SwingPoint & {
  /** Bar index of the swing candle. */
  index: number
  /** First bar whose close makes the swing knowable: index + lookback. */
  confirmedIndex: number
}

/**
 * findSwingPoints compares bar i with the `lookback` bars on BOTH sides, so a swing at i is only
 * known once bar i + lookback has closed. This returns the same swings (same order: by bar, a high
 * before a low on the same bar) tagged with their bar index and that confirmation bar.
 */
export function swingsWithConfirmation(
  candles: Candle[],
  lookback = DEFAULT_SWING_LOOKBACK,
): ConfirmedSwingPoint[] {
  if (!Number.isInteger(lookback) || lookback < 1) return []

  // findSwingPoints reports openTime, which need not be unique; run it with openTime = bar index.
  const indexed = candles.map((c, i) => ({ ...c, openTime: i }))
  return findSwingPoints(indexed, lookback).map((s) => ({
    price: s.price,
    time: candles[s.time].openTime,
    type: s.type,
    index: s.time,
    confirmedIndex: s.time + lookback,
  }))
}

/**
 * Number of leading swings confirmed by the close of bar `index` (confirmedIndex <= index).
 * Binary search; expects swings sorted by confirmedIndex, as swingsWithConfirmation returns them.
 * Use this in per-bar loops to avoid allocating: swings[0..count) are the known ones.
 */
export function confirmedSwingCount(swings: ConfirmedSwingPoint[], index: number): number {
  let lo = 0
  let hi = swings.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (swings[mid].confirmedIndex <= index) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Swings knowable at the close of bar `index` (confirmedIndex <= index). */
export function confirmedSwingsAt(
  swings: ConfirmedSwingPoint[],
  index: number,
): ConfirmedSwingPoint[] {
  return swings.slice(0, confirmedSwingCount(swings, index))
}
