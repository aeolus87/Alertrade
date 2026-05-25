import type { Candle } from '@alertrade/core'
import type { CandlestickData, ISeriesApi, Time, UTCTimestamp } from 'lightweight-charts'
import { mergeLiveCandle } from './merge-live-candle'

export function candleToSeriesPoint(c: Candle): CandlestickData<Time> {
  return {
    time: Math.floor(c.openTime / 1000) as UTCTimestamp,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  }
}

export function candlesToSeriesData(candles: Candle[]): CandlestickData<Time>[] {
  return candles.map(candleToSeriesPoint)
}

export function candlesWithLiveTail(candles: Candle[], live: Candle | null | undefined): Candle[] {
  return mergeLiveCandle(candles, live ?? null)
}

/** Only update when live bar matches or extends the REST tail — avoids lightweight-charts crash. */
export function canApplyLiveCandle(candles: Candle[], live: Candle): boolean {
  if (candles.length === 0) return false
  return live.openTime >= candles[candles.length - 1].openTime
}

export function applyLiveCandleUpdate(
  series: ISeriesApi<'Candlestick'>,
  candles: Candle[],
  live: Candle,
): void {
  if (!canApplyLiveCandle(candles, live)) return
  try {
    series.update(candleToSeriesPoint(live))
  } catch {
    /* stale interval/symbol tail — full setData will reconcile */
  }
}

export function applyLiveLineUpdate(
  series: ISeriesApi<'Line'>,
  candles: Candle[],
  live: Candle,
): void {
  if (!canApplyLiveCandle(candles, live)) return
  try {
    series.update({
      time: candleToSeriesPoint(live).time,
      value: live.close,
    })
  } catch {
    /* ignore */
  }
}

export function liveClosePrice(candles: Candle[], live: Candle | null | undefined): number | undefined {
  if (live && canApplyLiveCandle(candles, live)) return live.close
  if (candles.length === 0) return undefined
  return candles[candles.length - 1].close
}
