/**
 * Trendline through the last two CONFIRMED swing pivots (candlestick-bible.md CB-05; crypto-part1
 * "trendlines"). Long (short mirrors with swing highs and a falling line):
 *  - anchors: the last two swing lows confirmed at `index`; the newer must be higher and at least
 *    `minGapBars` bars after the older;
 *  - no close below line − `violation` from the first anchor through index − 1 (the book's
 *    "don't force a trendline"); the signal bar is left to the caller's touch rule.
 * The line value is extrapolated to `index`.
 */
import type { Candle, ConfirmedSwingPoint } from '@alertrade/core'
import { lastConfirmed } from './frame.js'

export interface Trendline {
  /** Line price at `index`. */
  value: number
  /** Price change per bar. */
  slope: number
  first: ConfirmedSwingPoint
  second: ConfirmedSwingPoint
}

export function trendlineAt(
  swings: readonly ConfirmedSwingPoint[],
  candles: readonly Candle[],
  index: number,
  long: boolean,
  minGapBars: number,
  violation: number,
): Trendline | null {
  if (index < 0) return null
  const anchors = lastConfirmed(swings, index, long ? 'low' : 'high', 2)
  if (anchors.length < 2) return null
  const [first, second] = anchors
  if ((second.price - first.price) * (long ? 1 : -1) <= 0) return null
  if (second.index - first.index < minGapBars) return null
  const slope = (second.price - first.price) / (second.index - first.index)
  const at = (i: number) => first.price + slope * (i - first.index)
  for (let k = first.index; k < index; k++) {
    const close = candles[k].close
    if (long ? close < at(k) - violation : close > at(k) + violation) return null
  }
  return { value: at(index), slope, first, second }
}
