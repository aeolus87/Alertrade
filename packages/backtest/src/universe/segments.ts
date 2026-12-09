/**
 * Listing segments: a stored series split wherever more than `gapMs` passes without a bar. Each
 * segment is treated as its own listing (Binance reuses tickers and resumes long-halted pairs),
 * keyed by the symbol for the first segment and `SYMBOL#n` for later ones.
 */
import type { Candle } from '../types.js'

export interface SegmentRange {
  /** 1-based, in time order. */
  segment: number
  /** Index range in the input array: [startIndex, endIndex). */
  startIndex: number
  endIndex: number
  /** openTime of the first and last bar. */
  first: number
  last: number
  bars: number
}

/** Split ascending candles where the step between consecutive openTimes exceeds interval + gapMs. */
export function splitSegments(
  candles: readonly Candle[],
  intervalMs: number,
  gapMs: number,
): SegmentRange[] {
  const out: SegmentRange[] = []
  if (candles.length === 0) return out
  let start = 0
  const close = (end: number) => {
    out.push({
      segment: out.length + 1,
      startIndex: start,
      endIndex: end,
      first: candles[start].openTime,
      last: candles[end - 1].openTime,
      bars: end - start,
    })
  }
  for (let i = 1; i < candles.length; i++) {
    const step = candles[i].openTime - candles[i - 1].openTime
    if (step <= 0) throw new Error(`splitSegments: candles must ascend (index ${i})`)
    // Missing time = step − one interval; split when it is longer than the allowed gap.
    if (step - intervalMs > gapMs) {
      close(i)
      start = i
    }
  }
  close(candles.length)
  return out
}

const SEPARATOR = '#'

export function segmentKey(symbol: string, segment: number): string {
  return segment === 1 ? symbol : `${symbol}${SEPARATOR}${segment}`
}

export function parseSegmentKey(key: string): { symbol: string; segment: number } {
  const i = key.lastIndexOf(SEPARATOR)
  if (i < 0) return { symbol: key, segment: 1 }
  const segment = Number(key.slice(i + 1))
  if (!Number.isInteger(segment) || segment < 2) throw new Error(`Invalid segment key '${key}'`)
  return { symbol: key.slice(0, i), segment }
}

/** True for `SYMBOL#n` keys (a later listing of a reused or resumed ticker). */
export function isLaterSegment(key: string): boolean {
  return key.includes(SEPARATOR)
}
