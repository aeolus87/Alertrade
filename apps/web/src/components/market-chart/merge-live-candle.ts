import type { Candle } from '@alertrade/core'

/** Merge WS tail into REST history — update forming bar or append new bar. */
export function mergeLiveCandle(candles: Candle[], live: Candle | null): Candle[] {
  if (!live || candles.length === 0) return candles

  const last = candles[candles.length - 1]
  if (live.openTime === last.openTime) {
    return [...candles.slice(0, -1), live]
  }
  if (live.openTime > last.openTime) {
    return [...candles, live]
  }
  return candles
}
