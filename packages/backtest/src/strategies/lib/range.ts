/**
 * Range boundaries for the candlestick-bible F-6 range regime (CB-10, CB-11, CB-13): the same test
 * as levels.ts `inRangeRegime`, returning the boundary bands instead of a boolean.
 *
 *  - top = the highest confirmed swing high whose bar lies in the last `lookback` bars, bottom = the
 *    lowest confirmed swing low; resistance band = [top − band, top], support band = [bottom,
 *    bottom + band], band = bandAtr·ATR;
 *  - valid when `inRangeRegime` holds at `index`: >= minTouches pivots in each band, no close
 *    outside [bottom, top] since the first of those touches, top − bottom >= minHeightAtr·ATR.
 * Only swings confirmed by the close of `index` are used, and closes up to `index` are read.
 */
import type { ConfirmedSwingPoint } from '@alertrade/core'
import { confirmedSince } from './frame.js'
import { inRangeRegime } from './levels.js'

export interface RangeOptions {
  lookback: number
  minTouches: number
  minHeightAtr: number
  bandAtr: number
}

/** candlestick-bible.md CB-10 defaults (rangeLookback, rangeMinTouches, rangeMinHeightAtr, boundaryBandAtr). */
export const CB_RANGE_DEFAULTS: Readonly<RangeOptions> = {
  lookback: 100,
  minTouches: 2,
  minHeightAtr: 4,
  bandAtr: 0.5,
}

export interface RangeBounds {
  top: number
  bottom: number
  /** Band width in price (bandAtr × ATR). */
  band: number
}

export function rangeBoundsAt(
  candles: ReadonlyArray<{ close: number }>,
  swings: readonly ConfirmedSwingPoint[],
  index: number,
  atr: number,
  o: RangeOptions,
): RangeBounds | null {
  if (!(atr > 0) || index < 0) return null
  let top = Number.NEGATIVE_INFINITY
  let bottom = Number.POSITIVE_INFINITY
  for (const s of confirmedSince(swings, index, index - o.lookback + 1)) {
    if (s.type === 'high' && s.price > top) top = s.price
    if (s.type === 'low' && s.price < bottom) bottom = s.price
  }
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) return null
  const band = o.bandAtr * atr
  const ok = inRangeRegime(candles, swings, index, {
    lookback: o.lookback,
    minTouches: o.minTouches,
    band,
    minHeight: o.minHeightAtr * atr,
  })
  return ok ? { top, bottom, band } : null
}

/** Support band (long) or resistance band (short) as [low, high]. */
export function boundaryBand(r: RangeBounds, long: boolean): { low: number; high: number } {
  return long ? { low: r.bottom, high: r.bottom + r.band } : { low: r.top - r.band, high: r.top }
}
