/**
 * Reversal-candle triggers from the core candlestick detector (candlestick-bible.md P-08/P-09 pin
 * bars and P-01/P-02 engulfing, detector defaults, ATR(14)), packaged with the pattern extremes the
 * family strategies need for touches, stops and confirmation entries.
 */
import type { Frame } from './frame.js'
import { cbPatternsOf } from './frame.js'

export const REJECTION_PATTERNS = ['either', 'pin', 'engulfing'] as const
export type RejectionPattern = (typeof REJECTION_PATTERNS)[number]

export interface Rejection {
  kind: 'pin' | 'engulfing'
  bars: 1 | 2
  /** Extreme on the losing side: lowest low (long) / highest high (short) of the pattern bars. */
  extreme: number
  /** Far end in the trade direction: highest high (long) / lowest low (short) of the pattern bars. */
  far: number
}

/**
 * The pin bar or engulfing pattern in the trade direction whose signal bar is `t`. When both
 * match under 'either', the pin is used (as in CB-02).
 */
export function rejectionAt(
  f: Frame,
  t: number,
  long: boolean,
  allow: RejectionPattern,
): Rejection | null {
  if (t < 0) return null
  const matches = cbPatternsOf(f)[t]
  const c = f.candles
  if (allow !== 'engulfing' && matches.some((m) => m.id === (long ? 'P-08' : 'P-09'))) {
    return {
      kind: 'pin',
      bars: 1,
      extreme: long ? c[t].low : c[t].high,
      far: long ? c[t].high : c[t].low,
    }
  }
  if (t >= 1 && allow !== 'pin' && matches.some((m) => m.id === (long ? 'P-01' : 'P-02'))) {
    return {
      kind: 'engulfing',
      bars: 2,
      extreme: long ? Math.min(c[t - 1].low, c[t].low) : Math.max(c[t - 1].high, c[t].high),
      far: long ? Math.max(c[t - 1].high, c[t].high) : Math.min(c[t - 1].low, c[t].low),
    }
  }
  return null
}

/** P-12 inside bar at `t` (mother = t − 1), core detector defaults (mother range >= 0.8·ATR). */
export function insideBarAt(f: Frame, t: number): boolean {
  return t >= 1 && cbPatternsOf(f)[t].some((m) => m.id === 'P-12')
}
