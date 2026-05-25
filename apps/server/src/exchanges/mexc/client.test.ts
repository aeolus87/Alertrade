import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  clearMarketCache,
  fetchKlines,
  fetchMarketTickers,
  fetchTicker,
  isValidSymbol,
} from './client.js'
import { getMexcCacheEntry } from './cache.js'
import { DEV_FALLBACK_PAIR_COUNT } from './dev-fallback.js'

const mockExchangeInfo = {
  symbols: [
    {
      symbol: 'BTCUSDT',
      baseAsset: 'BTC',
      quoteAsset: 'USDT',
      status: '1',
      isSpotTradingAllowed: true,
    },
    {
      symbol: 'ETHUSDT',
      baseAsset: 'ETH',
      quoteAsset: 'USDT',
      status: '1',
      isSpotTradingAllowed: true,
    },
  ],
}

const mockTickers = [
  {
    symbol: 'BTCUSDT',
    lastPrice: '42000',
    priceChangePercent: '1.5',
    quoteVolume: '1000000000',
  },
  {
    symbol: 'ETHUSDT',
    lastPrice: '2200',
    priceChangePercent: '-0.5',
    quoteVolume: '500000000',
  },
  {
    symbol: 'SOLUSDC',
    lastPrice: '100',
    priceChangePercent: '2',
    quoteVolume: '9999999999',
  },
]

function mockFetch(url: string) {
  if (url.includes('/exchangeInfo')) {
    return new Response(JSON.stringify(mockExchangeInfo), { status: 200 })
  }
  if (url.endsWith('/ticker/24hr')) {
    return new Response(JSON.stringify(mockTickers), { status: 200 })
  }
  return new Response('Not found', { status: 404 })
}

function stubBlockedMexc() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('blocked', { status: 403 })),
  )
}

import { resetMexcRateLimit } from './rate-limit.js'
import { resetMexcBudget } from './budget.js'
import { resetMexcCircuitBreaker } from './circuit-breaker.js'

describe('mexc client', () => {
  beforeEach(() => {
    clearMarketCache()
    resetMexcRateLimit()
    resetMexcBudget()
    resetMexcCircuitBreaker()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => mockFetch(url)),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('fetchMarketTickers uses exchangeInfo baseAsset when available', async () => {
    const { data: tickers } = await fetchMarketTickers()
    expect(tickers.map((t) => t.symbol)).toEqual(['BTCUSDT', 'ETHUSDT'])
    expect(tickers[0].baseAsset).toBe('BTC')
  })

  it('fetchMarketTickers falls back to ticker data when exchangeInfo fails', async () => {
    clearMarketCache()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/exchangeInfo')) {
          return new Response('blocked', { status: 403 })
        }
        if (url.endsWith('/ticker/24hr')) {
          return new Response(JSON.stringify(mockTickers), { status: 200 })
        }
        return new Response('Not found', { status: 404 })
      }),
    )

    const { data: tickers } = await fetchMarketTickers()
    expect(tickers.map((t) => t.symbol)).toEqual(['BTCUSDT', 'ETHUSDT'])
    expect(tickers.find((t) => t.symbol === 'BTCUSDT')?.baseAsset).toBe('BTC')
  })

  it('fetchMarketTickers serves stale cache when upstream fails', async () => {
    const first = await fetchMarketTickers()
    expect(first.data.length).toBe(2)
    expect(first.stale).toBe(false)

    const entry = getMexcCacheEntry('mexc:marketTickers')
    if (entry) entry.expiresAt = Date.now() - 1

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('blocked', { status: 403 })),
    )

    const second = await fetchMarketTickers()
    expect(second.data).toEqual(first.data)
    expect(second.stale).toBe(true)
  })

  it('fetchMarketTickers uses dev fallback when upstream fails and MEXC_DEV_FALLBACK=1', async () => {
    vi.stubEnv('MEXC_DEV_FALLBACK', '1')
    clearMarketCache()
    stubBlockedMexc()

    const { data: tickers } = await fetchMarketTickers()
    expect(tickers).toHaveLength(DEV_FALLBACK_PAIR_COUNT)
    expect(tickers[0].symbol).toBe('BTCUSDT')
    expect(tickers.map((t) => t.symbol)).toContain('KAGUSDT')
    expect(tickers.map((t) => t.symbol)).toContain('XAUTUSDT')
    expect(tickers.every((t) => t.quoteVolume > 0)).toBe(true)
    expect(tickers.every((t, i, arr) => i === 0 || arr[i - 1].quoteVolume >= t.quoteVolume)).toBe(true)
  })

  it('fetchTicker uses dev fallback for known mock symbols', async () => {
    vi.stubEnv('MEXC_DEV_FALLBACK', '1')
    clearMarketCache()
    stubBlockedMexc()

    const ticker = await fetchTicker('SOLUSDT')
    expect(ticker.symbol).toBe('SOLUSDT')
    expect(ticker.lastPrice).toBe(168.4)
    expect(ticker.highPrice).toBeGreaterThan(ticker.lastPrice)
    expect(ticker.lowPrice).toBeLessThan(ticker.lastPrice)
  })

  it('fetchKlines uses dev fallback with deterministic candles', async () => {
    vi.stubEnv('MEXC_DEV_FALLBACK', '1')
    clearMarketCache()
    stubBlockedMexc()

    const candles = await fetchKlines('ETHUSDT', '1h', 50)
    expect(candles).toHaveLength(50)
    expect(candles[49].close).toBe(3720)
    expect(candles.every((c) => c.high >= c.low)).toBe(true)

    const again = await fetchKlines('ETHUSDT', '1h', 50)
    expect(again).toEqual(candles)
  })

  it('isValidSymbol accepts dev fallback symbols when MEXC is blocked', async () => {
    vi.stubEnv('MEXC_DEV_FALLBACK', '1')
    clearMarketCache()
    stubBlockedMexc()

    expect(await isValidSymbol('FETUSDT')).toBe(true)
    expect(await isValidSymbol('FAKECOINUSDT')).toBe(false)
  })
})
