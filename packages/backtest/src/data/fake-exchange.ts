/**
 * Network-free fakes of the three kline endpoints, for tests. Each handler answers a request URL
 * from an in-memory candle list exactly the way the real API shapes its response.
 */
import type { Candle } from '../types.js'

export interface FakeResponse {
  status?: number
  body: unknown
  headers?: Record<string, string>
}

export interface FakeFetch {
  fetch: typeof fetch
  urls: URL[]
  userAgents: Array<string | null>
}

export function fakeFetch(
  handler: (url: URL, call: number) => FakeResponse | Promise<FakeResponse>,
): FakeFetch {
  const urls: URL[] = []
  const userAgents: Array<string | null> = []
  const impl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    urls.push(url)
    userAgents.push(new Headers(init?.headers).get('user-agent'))
    const res = await handler(url, urls.length)
    return new Response(JSON.stringify(res.body), {
      status: res.status ?? 200,
      headers: res.headers,
    })
  }
  return { fetch: impl as typeof fetch, urls, userAgents }
}

/** Deterministic synthetic candles: open = 100 + i, high = open + 2, low = open - 1, close = open + 1. */
export function makeCandles(start: number, count: number, stepMs: number): Candle[] {
  return Array.from({ length: count }, (_, i) => ({
    openTime: start + i * stepMs,
    open: 100 + i,
    high: 102 + i,
    low: 99 + i,
    close: 101 + i,
    volume: 10 + i,
  }))
}

const num = (url: URL, name: string) => Number(url.searchParams.get(name))

/** Binance: startTime/endTime inclusive on openTime, ascending, at most `limit` rows, prices as strings. */
export function binanceResponse(
  candles: readonly Candle[],
  url: URL,
  intervalMs: number,
): FakeResponse {
  const start = num(url, 'startTime')
  const end = url.searchParams.has('endTime') ? num(url, 'endTime') : Number.POSITIVE_INFINITY
  const limit = num(url, 'limit') || 500
  const rows = candles
    .filter((c) => c.openTime >= start && c.openTime <= end)
    .slice(0, limit)
    .map((c) => [
      c.openTime,
      String(c.open),
      String(c.high),
      String(c.low),
      String(c.close),
      String(c.volume),
      c.openTime + intervalMs - 1,
      '0',
      1,
      '0',
      '0',
      '0',
    ])
  return { body: rows }
}

/** Coinbase: start/end ISO, both inclusive, newest-first [timeSec, low, high, open, close, volume]. */
export function coinbaseResponse(candles: readonly Candle[], url: URL): FakeResponse {
  const start = Date.parse(url.searchParams.get('start') ?? '')
  const end = Date.parse(url.searchParams.get('end') ?? '')
  const rows = candles
    .filter((c) => c.openTime >= start && c.openTime <= end)
    .map((c) => [c.openTime / 1000, c.low, c.high, c.open, c.close, c.volume])
    .reverse()
  if (rows.length > 300)
    return { status: 400, body: { message: 'granularity too small for the requested time range' } }
  return { body: rows }
}

/**
 * MEXC: like Binance, but reproduces the quirk: when the window holds no data it returns the most
 * RECENT `limit` rows instead of an empty array.
 */
export function mexcResponse(
  candles: readonly Candle[],
  url: URL,
  intervalMs: number,
): FakeResponse {
  const start = num(url, 'startTime')
  const end = num(url, 'endTime')
  const limit = num(url, 'limit') || 500
  let selected = candles.filter((c) => c.openTime >= start && c.openTime <= end).slice(0, limit)
  if (selected.length === 0) selected = candles.slice(-limit)
  const rows = selected.map((c) => [
    c.openTime,
    String(c.open),
    String(c.high),
    String(c.low),
    String(c.close),
    String(c.volume),
    c.openTime + intervalMs,
    '0',
  ])
  return { body: rows }
}
