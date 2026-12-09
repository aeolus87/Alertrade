/**
 * Binance spot klines via the public market-data mirror (no key). Pages forward by startTime;
 * a start before the listing simply returns bars from the first available one.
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

export const BINANCE_KLINES_URL = 'https://data-api.binance.vision/api/v3/klines'
export const BINANCE_LIMIT = 1000

const NATIVE: readonly Interval[] = ['5m', '15m', '1h', '4h', '1d', '1w']

/** Row: [openTime, "open", "high", "low", "close", "volume", closeTime, ...]. */
export function parseBinanceRow(row: unknown[], context: string): Candle {
  return {
    openTime: toNumber(row[0], `${context} openTime`),
    open: toNumber(row[1], `${context} open`),
    high: toNumber(row[2], `${context} high`),
    low: toNumber(row[3], `${context} low`),
    close: toNumber(row[4], `${context} close`),
    volume: toNumber(row[5], `${context} volume`),
  }
}

export function createBinanceSource(options: SourceOptions = {}): CandleSource {
  const http = makeHttp('binance', 200, options)
  const now = options.now ?? Date.now
  return {
    exchange: 'binance',
    nativeIntervals: NATIVE,
    http,
    async *pages({ symbol, interval, start, end }) {
      const ms = INTERVAL_MS[interval]
      const stop = Math.min(end, now())
      let cursor = alignUp(start, interval)
      while (cursor < stop) {
        const params = new URLSearchParams({
          symbol,
          interval,
          startTime: String(cursor),
          endTime: String(stop - 1),
          limit: String(BINANCE_LIMIT),
        })
        const url = `${BINANCE_KLINES_URL}?${params}`
        const context = `binance ${symbol} ${interval}`
        const rows = expectRows(await http.getJson(url), context)
        if (rows.length === 0) return
        const mapped = rows.map((row, i) => parseBinanceRow(row, `${context} row ${i}`))
        yield finishPage(mapped, cursor, stop, interval, now())
        if (rows.length < BINANCE_LIMIT) return
        const next = Math.max(...mapped.map((c) => c.openTime)) + ms
        if (next <= cursor) throw new Error(`${context}: paging did not advance past ${cursor}`)
        cursor = next
      }
    },
  }
}
