/**
 * MEXC spot klines. Quirk: a startTime the API considers invalid makes it silently return the
 * most RECENT bars, so every request carries a bounded [startTime, endTime] window of at most
 * 500 bars and every returned openTime is checked against it; rows outside are dropped and counted.
 */
import { INTERVAL_MS, type Candle, type Interval } from '../types.js'
import { alignUp } from './time.js'
import {
  expectRows,
  finishPage,
  makeHttp,
  toNumber,
  type CandleSource,
  type SourceOptions,
} from './source.js'

export const MEXC_KLINES_URL = 'https://api.mexc.com/api/v3/klines'
export const MEXC_LIMIT = 500

export const MEXC_INTERVAL: Record<Interval, string> = {
  '5m': '5m',
  '15m': '15m',
  '1h': '60m',
  '4h': '4h',
  '1d': '1d',
  '1w': '1W',
}

/** Row: [openTime, "open", "high", "low", "close", "volume", closeTime, quoteVolume]. */
export function parseMexcRow(row: unknown[], context: string): Candle {
  return {
    openTime: toNumber(row[0], `${context} openTime`),
    open: toNumber(row[1], `${context} open`),
    high: toNumber(row[2], `${context} high`),
    low: toNumber(row[3], `${context} low`),
    close: toNumber(row[4], `${context} close`),
    volume: toNumber(row[5], `${context} volume`),
  }
}

export function createMexcSource(options: SourceOptions = {}): CandleSource {
  const http = makeHttp('mexc', 250, options)
  const now = options.now ?? Date.now
  return {
    exchange: 'mexc',
    nativeIntervals: Object.keys(MEXC_INTERVAL) as Interval[],
    http,
    async *pages({ symbol, interval, start, end }) {
      const ms = INTERVAL_MS[interval]
      const context = `mexc ${symbol} ${interval}`
      const stop = Math.min(end, now())
      for (let cursor = alignUp(start, interval); cursor < stop; ) {
        const windowEnd = Math.min(cursor + MEXC_LIMIT * ms, stop)
        const params = new URLSearchParams({
          symbol,
          interval: MEXC_INTERVAL[interval],
          startTime: String(cursor),
          endTime: String(windowEnd - 1),
          limit: String(MEXC_LIMIT),
        })
        const rows = expectRows(await http.getJson(`${MEXC_KLINES_URL}?${params}`), context)
        const mapped = rows.map((row, i) => parseMexcRow(row, `${context} row ${i}`))
        yield finishPage(mapped, cursor, windowEnd, interval, now())
        cursor = windowEnd
      }
    },
  }
}
