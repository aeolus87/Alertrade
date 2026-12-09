import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INTERVAL_MS, type Candle } from '../types.js'
import { createBinanceSource, parseBinanceRow } from './binance.js'
import { createCoinbaseSource, parseCoinbaseRow, toCoinbaseProduct } from './coinbase.js'
import {
  binanceResponse,
  coinbaseResponse,
  fakeFetch,
  makeCandles,
  mexcResponse,
} from './fake-exchange.js'
import { createMexcSource } from './mexc.js'
import { filterClosed, type CandlePage, type CandleSource, type FetchRequest } from './source.js'

const H = INTERVAL_MS['1h']
const D = INTERVAL_MS['1d']
const noSleep = async () => {}

beforeEach(() => {
  vi.stubGlobal('fetch', () => {
    throw new Error('network access is disabled in tests')
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

async function collect(
  source: CandleSource,
  request: FetchRequest,
): Promise<{ pages: CandlePage[]; candles: Candle[] }> {
  const pages: CandlePage[] = []
  for await (const page of source.pages(request)) pages.push(page)
  return { pages, candles: pages.flatMap((p) => p.candles) }
}

describe('filterClosed', () => {
  it('keeps a bar whose close equals now and drops bars that close later', () => {
    const t0 = Date.UTC(2024, 0, 1)
    const bars = makeCandles(t0, 3, H)
    expect(filterClosed(bars, '1h', t0 + 2 * H).map((c) => c.openTime)).toEqual([t0, t0 + H])
    expect(filterClosed(bars, '1h', t0 + 2 * H - 1).map((c) => c.openTime)).toEqual([t0])
    expect(filterClosed(bars, '1h', t0 + 3 * H)).toHaveLength(3)
  })
})

describe('binance source', () => {
  it('maps string rows to numbers', () => {
    const c = parseBinanceRow(
      [1502928000000, '4261.48', '4485.39', '4200.74', '4285.08', '795.15', 1503014399999],
      'row',
    )
    expect(c).toEqual({
      openTime: 1502928000000,
      open: 4261.48,
      high: 4485.39,
      low: 4200.74,
      close: 4285.08,
      volume: 795.15,
    })
    expect(() => parseBinanceRow([1, 'x', '1', '1', '1', '1'], 'row')).toThrow(
      /row open: expected a finite number/,
    )
  })

  it('pages forward by startTime from the listing, drops the unclosed bar, sends the User-Agent', async () => {
    const listing = Date.UTC(2017, 7, 17)
    const all = makeCandles(listing, 2501, H) // the last bar is still forming at `now`
    const now = listing + 2500 * H + 30 * 60_000
    const fake = fakeFetch((url) => binanceResponse(all, url, H))
    const source = createBinanceSource({ fetch: fake.fetch, sleep: noSleep, now: () => now })

    const { pages, candles } = await collect(source, {
      symbol: 'BTCUSDT',
      interval: '1h',
      start: Date.UTC(2017, 0, 1), // before the listing
      end: Number.POSITIVE_INFINITY,
    })

    expect(fake.urls.map((u) => Number(u.searchParams.get('startTime')))).toEqual([
      Date.UTC(2017, 0, 1),
      listing + 1000 * H,
      listing + 2000 * H,
    ])
    expect(fake.urls[0].origin + fake.urls[0].pathname).toBe(
      'https://data-api.binance.vision/api/v3/klines',
    )
    expect(fake.urls[0].searchParams.get('limit')).toBe('1000')
    expect(fake.urls[0].searchParams.get('symbol')).toBe('BTCUSDT')
    expect(fake.urls[0].searchParams.get('interval')).toBe('1h')
    expect(Number(fake.urls[0].searchParams.get('endTime'))).toBe(now - 1)
    expect(fake.userAgents).toEqual([
      'alertrade-backtest',
      'alertrade-backtest',
      'alertrade-backtest',
    ])
    expect(candles).toHaveLength(2500)
    expect(candles[0]).toEqual(all[0])
    expect(candles[2499]).toEqual(all[2499])
    expect(pages[2].unclosed).toBe(1)
    expect(source.http.requests).toBe(3)
  })

  it('stops at the end bound and returns nothing for an empty range', async () => {
    const t0 = Date.UTC(2020, 0, 1)
    const all = makeCandles(t0, 100, D)
    const fake = fakeFetch((url) => binanceResponse(all, url, D))
    const source = createBinanceSource({
      fetch: fake.fetch,
      sleep: noSleep,
      now: () => t0 + 1000 * D,
    })
    const { candles } = await collect(source, {
      symbol: 'BTCUSDT',
      interval: '1d',
      start: t0 + 10 * D,
      end: t0 + 20 * D,
    })
    expect(candles.map((c) => c.openTime)).toEqual(all.slice(10, 20).map((c) => c.openTime))
    expect(fake.urls).toHaveLength(1)
  })

  it('surfaces API errors instead of returning partial data', async () => {
    const fake = fakeFetch(() => ({ status: 400, body: { code: -1121, msg: 'Invalid symbol.' } }))
    const source = createBinanceSource({
      fetch: fake.fetch,
      sleep: noSleep,
      now: () => Date.UTC(2024, 0, 1),
    })
    await expect(
      collect(source, { symbol: 'NOPEUSDT', interval: '1d', start: 0, end: Date.UTC(2023, 0, 1) }),
    ).rejects.toThrow(/binance: HTTP 400 .*Invalid symbol/)
  })
})

describe('coinbase source', () => {
  it('maps [time, low, high, open, close, volume] with time in seconds', () => {
    expect(
      parseCoinbaseRow([1577836800, 7136.05, 7238.14, 7165.72, 7174.33, 3350.63], 'row'),
    ).toEqual({
      openTime: 1577836800000,
      low: 7136.05,
      high: 7238.14,
      open: 7165.72,
      close: 7174.33,
      volume: 3350.63,
    })
  })

  it('maps canonical symbols to product ids', () => {
    expect(toCoinbaseProduct('BTCUSD')).toBe('BTC-USD')
    expect(toCoinbaseProduct('ETHUSD')).toBe('ETH-USD')
    expect(toCoinbaseProduct('BTCUSDT')).toBe('BTC-USDT')
    expect(() => toCoinbaseProduct('USD')).toThrow(/Cannot map/)
  })

  it('reverses newest-first rows and walks 300-candle windows with an inclusive end', async () => {
    const t0 = Date.UTC(2016, 11, 1)
    const all = makeCandles(t0, 700, H)
    const fake = fakeFetch((url) => coinbaseResponse(all, url))
    const now = t0 + 700 * H
    const source = createCoinbaseSource({ fetch: fake.fetch, sleep: noSleep, now: () => now })

    const { candles } = await collect(source, {
      symbol: 'BTCUSD',
      interval: '1h',
      start: t0,
      end: Number.POSITIVE_INFINITY,
    })

    expect(fake.urls).toHaveLength(3)
    expect(fake.urls[0].pathname).toBe('/products/BTC-USD/candles')
    expect(fake.urls[0].searchParams.get('granularity')).toBe('3600')
    expect(fake.urls.map((u) => [u.searchParams.get('start'), u.searchParams.get('end')])).toEqual([
      [new Date(t0).toISOString(), new Date(t0 + 299 * H).toISOString()],
      [new Date(t0 + 300 * H).toISOString(), new Date(t0 + 599 * H).toISOString()],
      [new Date(t0 + 600 * H).toISOString(), new Date(t0 + 699 * H).toISOString()],
    ])
    expect(candles).toHaveLength(700)
    expect(candles.map((c) => c.openTime)).toEqual(all.map((c) => c.openTime))
    // Field order survived the round trip: open/high/low/close are not swapped.
    expect(candles[5]).toEqual({
      openTime: t0 + 5 * H,
      open: 105,
      high: 107,
      low: 104,
      close: 106,
      volume: 15,
    })
  })

  it('has no native 4h or 1w candles', async () => {
    const source = createCoinbaseSource({
      fetch: fakeFetch(() => ({ body: [] })).fetch,
      sleep: noSleep,
    })
    expect(source.nativeIntervals).toEqual(['5m', '15m', '1h', '1d'])
    await expect(
      collect(source, { symbol: 'BTCUSD', interval: '4h', start: 0, end: D }),
    ).rejects.toThrow(/no native 4h/)
  })
})

describe('mexc source', () => {
  it('sends bounded windows with MEXC interval names and drops rows outside the window', async () => {
    const listing = Date.UTC(2019, 0, 1)
    const all = makeCandles(listing, 400, D)
    const now = listing + 400 * D
    const fake = fakeFetch((url) => mexcResponse(all, url, D))
    const source = createMexcSource({ fetch: fake.fetch, sleep: noSleep, now: () => now })
    const start = listing - 600 * D // two windows before the listing → the API answers with recent data

    const { pages, candles } = await collect(source, {
      symbol: 'BTCUSDT',
      interval: '1d',
      start,
      end: Number.POSITIVE_INFINITY,
    })

    for (const url of fake.urls) {
      expect(url.searchParams.get('interval')).toBe('1d')
      expect(url.searchParams.get('limit')).toBe('500')
      expect(url.searchParams.has('startTime') && url.searchParams.has('endTime')).toBe(true)
    }
    expect(fake.urls.map((u) => Number(u.searchParams.get('startTime')))).toEqual([
      start,
      start + 500 * D,
    ])
    expect(Number(fake.urls[0].searchParams.get('endTime'))).toBe(start + 500 * D - 1)
    // Window 1 lies entirely before the listing: MEXC returned 400 recent rows, all rejected.
    expect(pages[0]).toMatchObject({ received: 400, outOfWindow: 400, candles: [] })
    // Window 2 holds the first 400 days of real data.
    expect(pages[1].outOfWindow).toBe(0)
    expect(candles).toEqual(all)
  })

  it('maps 1h to 60m and 1w to 1W', async () => {
    const fake = fakeFetch(() => ({ body: [] }))
    const now = Date.UTC(2024, 0, 8)
    const source = createMexcSource({ fetch: fake.fetch, sleep: noSleep, now: () => now })
    await collect(source, { symbol: 'BTCUSDT', interval: '1h', start: now - 10 * H, end: now })
    await collect(source, { symbol: 'BTCUSDT', interval: '1w', start: now - 14 * D, end: now })
    expect(fake.urls.map((u) => u.searchParams.get('interval'))).toEqual(['60m', '1W'])
  })
})
