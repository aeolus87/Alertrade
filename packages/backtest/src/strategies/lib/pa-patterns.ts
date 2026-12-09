/**
 * Price Action Trading Secrets D3 triggers (T_bull / T_bear), exactly as the extraction defines
 * them (docs/research/sources/price-action-secrets.md, D1–D3). These differ from the candlestick
 * bible's P-xx detector (different thresholds), so they live here rather than in core.
 *
 * Bearish patterns are evaluated as the bullish pattern on price-mirrored candles
 * (o,h,l,c) -> (-o,-l,-h,-c), which keeps the two sides exactly symmetric.
 */
import type { Candle } from '@alertrade/core'

export type PaPatternName = 'hammer' | 'engulfing' | 'piercing' | 'tweezer' | 'morningStar'

export const PA_PATTERNS: readonly PaPatternName[] = [
  'hammer',
  'engulfing',
  'piercing',
  'tweezer',
  'morningStar',
]

export interface PaPatternOptions {
  /** Hammer: also require a bullish close (C > O). Not in the book's checklist; sweepable. */
  requireBullClose: boolean
  /** Engulfing: 'body' = C2 >= O1 (checklist); 'high' = C2 > H1 (the book's explanation). */
  engulfMode: 'body' | 'high'
  /** PriorMove(n): the pattern's low must be the lowest low of the last n + patternLength bars. 0 = off. */
  priorMoveBars: number
}

export interface PaPatternMatch {
  name: PaPatternName
  /** Bars in the pattern; the oldest is index − bars + 1. */
  bars: number
  /** Pattern extreme on the trade's losing side: lowest low (long) / highest high (short). */
  extreme: number
}

interface Bar {
  o: number
  h: number
  l: number
  c: number
}

function bar(c: Candle, mirror: boolean): Bar {
  return mirror
    ? { o: -c.open, h: -c.low, l: -c.high, c: -c.close }
    : { o: c.open, h: c.high, l: c.low, c: c.close }
}

const range = (b: Bar) => b.h - b.l
const body = (b: Bar) => Math.abs(b.c - b.o)
const upperWick = (b: Bar) => b.h - Math.max(b.o, b.c)
const lowerWick = (b: Bar) => Math.min(b.o, b.c) - b.l
const bull = (b: Bar) => b.c > b.o
const bear = (b: Bar) => b.c < b.o

function hammer(b: Bar, o: PaPatternOptions): boolean {
  const r = range(b)
  if (!(r > 0)) return false
  const clv = (b.c - b.l) / r
  if (clv < 0.75) return false
  if (lowerWick(b) < 2 * body(b)) return false
  if (upperWick(b) > 0.1 * r) return false
  return !o.requireBullClose || bull(b)
}

function engulfing(b1: Bar, b2: Bar, atr: number, o: PaPatternOptions): boolean {
  if (!bear(b1) || !bull(b2)) return false
  if (!(b2.o <= b1.c + 0.05 * atr)) return false
  return o.engulfMode === 'high' ? b2.c > b1.h : b2.c >= b1.o
}

function piercing(b1: Bar, b2: Bar): boolean {
  if (!bear(b1) || !bull(b2)) return false
  const mid = (b1.o + b1.c) / 2
  return b2.c > mid && b2.c < b1.o
}

function tweezer(b1: Bar, b2: Bar, atr: number): boolean {
  if (lowerWick(b1) < 0.5 * range(b1)) return false
  if (Math.abs(b2.l - b1.l) > 0.1 * atr) return false
  return b2.c > b2.o && b2.c > b1.c
}

function morningStar(b1: Bar, b2: Bar, b3: Bar, atr: number): boolean {
  if (!bear(b1) || body(b1) < 0.5 * atr) return false
  if (range(b2) > 0.5 * range(b1)) return false
  return b3.c > b3.o && b3.c > (b1.o + b1.c) / 2
}

/**
 * First pattern of T_bull (long) or T_bear (short) whose signal bar is `index`, in the book's
 * order: hammer, engulfing, piercing, tweezer, morning star. Every pattern bar needs range > 0
 * (D1). `atr` is the ATR at the signal bar.
 */
export function paTrigger(
  candles: readonly Candle[],
  index: number,
  atr: number,
  long: boolean,
  o: PaPatternOptions,
): PaPatternMatch | null {
  if (!(atr > 0) || index < 0) return null
  const mirror = !long
  const get = (i: number): Bar | null => (i >= 0 ? bar(candles[i], mirror) : null)
  const b3 = get(index) as Bar
  const b2 = get(index - 1)
  const b1 = get(index - 2)
  const ok = (...bs: Array<Bar | null>): boolean => bs.every((b) => b !== null && range(b) > 0)

  const tryMatch = (name: PaPatternName, bars: number, matched: boolean): PaPatternMatch | null => {
    if (!matched) return null
    let low = Number.POSITIVE_INFINITY
    for (let i = index - bars + 1; i <= index; i++) low = Math.min(low, bar(candles[i], mirror).l)
    if (o.priorMoveBars > 0) {
      const from = index - o.priorMoveBars - bars + 1
      if (from < 0) return null
      for (let i = from; i <= index; i++) if (bar(candles[i], mirror).l < low) return null
    }
    return { name, bars, extreme: mirror ? -low : low }
  }

  return (
    tryMatch('hammer', 1, ok(b3) && hammer(b3, o)) ??
    tryMatch('engulfing', 2, ok(b2, b3) && engulfing(b2 as Bar, b3, atr, o)) ??
    tryMatch('piercing', 2, ok(b2, b3) && piercing(b2 as Bar, b3)) ??
    tryMatch('tweezer', 2, ok(b2, b3) && tweezer(b2 as Bar, b3, atr)) ??
    tryMatch('morningStar', 3, ok(b1, b2, b3) && morningStar(b1 as Bar, b2 as Bar, b3, atr))
  )
}
