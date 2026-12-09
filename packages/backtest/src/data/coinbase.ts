/**
 * Coinbase Exchange public candles. Max 300 candles per request, rows newest-first as
 * [timeSec, low, high, open, close, volume]; `start` and `end` are both inclusive.
 * Only 1m/5m/15m/1h/6h/1d granularities exist: 4h and 1w are resampled from 1h / 1d by the
 * downloader. Coinbase emits no candle for a bucket without trades, so those show up as gaps.
 */
import { INTERVAL_MS, type Candle, type Interval } from '../types.js'
import { alignUp, bucketStart } from './time.js'
import {
  expectRows,
  finishPage,
  makeHttp,
  toNumber,
  type CandleSource,
  type SourceOptions,
} from './source.js'

export const COINBASE_PRODUCTS_URL = 'https://api.exchange.coinbase.com/products'
export const COINBASE_MAX_CANDLES = 300

export const COINBASE_GRANULARITY: Partial<Record<Interval, number>> = {
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '1d': 86400,
}

const NATIVE = Object.keys(COINBASE_GRANULARITY) as Interval[]

/** Longest quote first so BTCUSDT → BTC-USDT, not BTCU-SDT. */
const QUOTES = ['USDT', 'USDC', 'USD', 'EUR', 'GBP', 'BTC', 'ETH', 'DAI']

/** Canonical symbol → Coinbase product id: BTCUSD → BTC-USD. */
export function toCoinbaseProduct(symbol: string): string {
  for (const quote of QUOTES) {
    if (symbol.endsWith(quote) && symbol.length > quote.length) {
      return `${symbol.slice(0, -quote.length)}-${quote}`
    }
  }
  throw new Error(
    `Cannot map '${symbol}' to a Coinbase product (expected a quote of ${QUOTES.join('/')})`,
  )
}

/** Row: [timeSec, low, high, open, close, volume]. */
export function parseCoinbaseRow(row: unknown[], context: string): Candle {
  return {
    openTime: toNumber(row[0], `${context} time`) * 1000,
    low: toNumber(row[1], `${context} low`),
    high: toNumber(row[2], `${context} high`),
    open: toNumber(row[3], `${context} open`),
    close: toNumber(row[4], `${context} close`),
    volume: toNumber(row[5], `${context} volume`),
  }
}

export function createCoinbaseSource(options: SourceOptions = {}): CandleSource {
  const http = makeHttp('coinbase', 250, options)
  const now = options.now ?? Date.now
  return {
    exchange: 'coinbase',
    nativeIntervals: NATIVE,
    http,
    async *pages({ symbol, interval, start, end }) {
      const granularity = COINBASE_GRANULARITY[interval]
      if (granularity === undefined) {
        throw new Error(
          `coinbase has no native ${interval} candles (native: ${NATIVE.join(', ')}); resample instead`,
        )
      }
      const ms = INTERVAL_MS[interval]
      const product = toCoinbaseProduct(symbol)
      const context = `coinbase ${product} ${interval}`
      const stop = Math.min(end, now())
      for (
        let cursor = alignUp(start, interval);
        cursor < stop;
        cursor += COINBASE_MAX_CANDLES * ms
      ) {
        const windowEnd = Math.min(cursor + COINBASE_MAX_CANDLES * ms, stop)
        // `end` is inclusive on Coinbase: ask for the open time of the last bucket in the window.
        const lastBucket = bucketStart(windowEnd - 1, interval)
        const params = new URLSearchParams({
          granularity: String(granularity),
          start: new Date(cursor).toISOString(),
          end: new Date(lastBucket).toISOString(),
        })
        const url = `${COINBASE_PRODUCTS_URL}/${product}/candles?${params}`
        const rows = expectRows(await http.getJson(url), context)
        const mapped = rows.map((row, i) => parseCoinbaseRow(row, `${context} row ${i}`))
        // finishPage sorts ascending: Coinbase returns newest-first.
        yield finishPage(mapped, cursor, windowEnd, interval, now())
      }
    },
  }
}
