/**
 * Fibonacci retracement band of the latest impulse leg (candlestick-bible.md CB-04), from
 * CONFIRMED swing pivots only.
 *
 * Long (short mirrors): B = the last swing high confirmed at `index`, A = the last confirmed swing
 * low before B; leg = B − A. Band = [B − fibHigh·leg, B − fibLow·leg]. The leg is void once any bar
 * after B (through `index`) has traded past its origin A.
 */
import { confirmedSwingCount, type Candle, type ConfirmedSwingPoint } from '@alertrade/core'
import { lastConfirmed } from './frame.js'

export interface FibBand {
  /** Band bounds in price (low < high for both sides). */
  low: number
  high: number
  /** Leg origin A and extreme B. */
  origin: ConfirmedSwingPoint
  extreme: ConfirmedSwingPoint
  /** |B − A|. */
  leg: number
}

export function fibBandAt(
  swings: readonly ConfirmedSwingPoint[],
  candles: readonly Candle[],
  index: number,
  long: boolean,
  fibLow: number,
  fibHigh: number,
): FibBand | null {
  if (index < 0) return null
  const B = lastConfirmed(swings, index, long ? 'high' : 'low', 1)[0]
  if (B === undefined) return null
  let A: ConfirmedSwingPoint | undefined
  for (let k = confirmedSwingCount(swings as ConfirmedSwingPoint[], index) - 1; k >= 0; k--) {
    const s = swings[k]
    if (s.index < B.index && s.type === (long ? 'low' : 'high')) {
      A = s
      break
    }
  }
  if (A === undefined) return null
  const d = long ? 1 : -1
  const leg = (B.price - A.price) * d
  if (!(leg > 0)) return null
  for (let k = B.index + 1; k <= index; k++) {
    if (long ? candles[k].low < A.price : candles[k].high > A.price) return null
  }
  const shallow = B.price - d * fibLow * leg
  const deep = B.price - d * fibHigh * leg
  return {
    low: Math.min(shallow, deep),
    high: Math.max(shallow, deep),
    origin: A,
    extreme: B,
    leg,
  }
}
