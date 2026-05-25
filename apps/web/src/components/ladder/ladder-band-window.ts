import type { Candle } from '@alertrade/core'

export type LadderBandTimeWindow = {
  timeFrom: number
  timeTo: number
}

/** Fallback band width when confirmation time is unknown (bars). */
const FALLBACK_BAND_BARS = 8

function barDurationMs(candles: Candle[]): number {
  if (candles.length < 2) return 3_600_000
  const a = candles[candles.length - 2].openTime
  const b = candles[candles.length - 1].openTime
  return Math.max(b - a, 60_000)
}

function confirmationStartIdx(candles: Candle[], confirmationTimeMs: number): number {
  let idx = candles.findIndex((c) => c.openTime >= confirmationTimeMs)
  if (idx === -1) {
    for (let i = candles.length - 1; i >= 0; i--) {
      if (candles[i].openTime <= confirmationTimeMs) {
        idx = i
        break
      }
    }
  }
  if (idx === -1) idx = Math.max(0, candles.length - FALLBACK_BAND_BARS)
  return idx
}

/** Right-side window for ladder SL/TP/entry boxes — starts at confirmation candle when known. */
export function ladderBandTimeWindow(
  candles: Candle[],
  confirmationTimeMs?: number | null,
): LadderBandTimeWindow {
  if (candles.length === 0) return { timeFrom: 0, timeTo: 0 }

  const barMs = barDurationMs(candles)
  const last = candles[candles.length - 1]
  const timeTo = Math.floor((last.openTime + barMs * 8) / 1000)

  if (confirmationTimeMs != null && confirmationTimeMs > 0) {
    const startIdx = confirmationStartIdx(candles, confirmationTimeMs)
    return {
      timeFrom: Math.floor(candles[startIdx].openTime / 1000),
      timeTo,
    }
  }

  const startIdx = Math.max(0, candles.length - FALLBACK_BAND_BARS)

  return {
    timeFrom: Math.floor(candles[startIdx].openTime / 1000),
    timeTo,
  }
}
