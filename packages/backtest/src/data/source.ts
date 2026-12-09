/** Common contract and helpers for exchange candle sources. */
import { INTERVAL_MS, type Candle, type Exchange, type Interval } from '../types.js'
import { HttpClient } from './http.js'

export interface FetchRequest {
  /** Canonical symbol, e.g. BTCUSDT (binance, mexc) or BTCUSD (coinbase). */
  symbol: string
  interval: Interval
  /** Inclusive open-time lower bound (ms). */
  start: number
  /** Exclusive open-time upper bound (ms). Clamped to "now"; only closed bars are returned. */
  end: number
}

/** One API response, already mapped, window-checked and filtered to closed bars. */
export interface CandlePage {
  /** Closed candles with openTime inside [windowStart, windowEnd), ascending, unique. */
  candles: Candle[]
  windowStart: number
  windowEnd: number
  /** Rows the API returned before filtering. */
  received: number
  /** Rows dropped because their openTime was outside the requested window. */
  outOfWindow: number
  /** Rows dropped because the bar had not closed yet. */
  unclosed: number
}

export interface CandleSource {
  readonly exchange: Exchange
  /** Intervals served directly by the API; any other interval must be resampled. */
  readonly nativeIntervals: readonly Interval[]
  readonly http: HttpClient
  /** Pages forward through [start, end). Throws on API errors (after retries) or malformed rows. */
  pages(request: FetchRequest): AsyncGenerator<CandlePage>
}

export interface SourceOptions {
  http?: HttpClient
  /** Used for the default HttpClient when `http` is not given (tests inject a mock). */
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  /** Clock for the closed-bar filter (default Date.now). */
  now?: () => number
}

/** Drop every bar that has not closed by `now` (close = openTime + interval). */
export function filterClosed(
  candles: readonly Candle[],
  interval: Interval,
  now: number,
): Candle[] {
  const ms = INTERVAL_MS[interval]
  return candles.filter((c) => c.openTime + ms <= now)
}

export function toNumber(value: unknown, context: string): number {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : NaN
  if (!Number.isFinite(n))
    throw new Error(`${context}: expected a finite number, got ${JSON.stringify(value)}`)
  return n
}

export function expectRows(raw: unknown, context: string): unknown[][] {
  if (!Array.isArray(raw)) {
    throw new Error(
      `${context}: expected an array of klines, got ${JSON.stringify(raw).slice(0, 200)}`,
    )
  }
  return raw.map((row, i) => {
    if (!Array.isArray(row) || row.length < 6) {
      throw new Error(`${context}: malformed kline row ${i}: ${JSON.stringify(row).slice(0, 200)}`)
    }
    return row as unknown[]
  })
}

/** Window-check, closed-filter, sort and de-duplicate one page of mapped candles. */
export function finishPage(
  mapped: readonly Candle[],
  windowStart: number,
  windowEnd: number,
  interval: Interval,
  now: number,
): CandlePage {
  const inWindow = mapped.filter((c) => c.openTime >= windowStart && c.openTime < windowEnd)
  const closed = filterClosed(inWindow, interval, now)
  const byTime = new Map<number, Candle>()
  for (const c of closed) byTime.set(c.openTime, c)
  const candles = [...byTime.values()].sort((a, b) => a.openTime - b.openTime)
  return {
    candles,
    windowStart,
    windowEnd,
    received: mapped.length,
    outOfWindow: mapped.length - inWindow.length,
    unclosed: inWindow.length - closed.length,
  }
}

export function makeHttp(name: string, minIntervalMs: number, options: SourceOptions): HttpClient {
  return (
    options.http ??
    new HttpClient({ name, minIntervalMs, fetch: options.fetch, sleep: options.sleep })
  )
}

/** Uppercase and strip separators: 'btc-usd' → 'BTCUSD'. */
export function canonicalSymbol(input: string): string {
  const symbol = input.trim().toUpperCase().replace(/[-_/]/g, '')
  if (!/^[A-Z0-9]{2,30}$/.test(symbol)) throw new Error(`Invalid symbol '${input}'`)
  return symbol
}
