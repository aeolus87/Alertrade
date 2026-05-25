import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import Fastify from 'fastify'
import { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import { apiRoutes } from './api-routes.js'
import { resetMarketCachesForTests } from './services/market/index.js'
import { resetMexcCircuitBreaker } from './exchanges/mexc/circuit-breaker.js'
import { resetMarketApiRateLimit } from './plugins/market-api-rate-limit.js'

const mockKline = [
  1700000000000,
  '42000',
  '42500',
  '41800',
  '42200',
  '100',
  1700003599999,
  '4200000',
  500,
  '21000',
  '105000',
  '0',
]

const mockTicker = {
  symbol: 'BTCUSDT',
  lastPrice: '42200',
  priceChangePercent: '1.5',
  highPrice: '43000',
  lowPrice: '41000',
  quoteVolume: '1000000000',
}

const mockExchangeInfo = {
  symbols: [
    { symbol: 'BTCUSDT', baseAsset: 'BTC', quoteAsset: 'USDT', status: '1' },
    { symbol: 'ETHUSDT', baseAsset: 'ETH', quoteAsset: 'USDT', status: '1' },
    { symbol: 'HUSDT', baseAsset: 'H', quoteAsset: 'USDT', status: '1' },
  ],
}

function mockFetch(url: string) {
  if (url.includes('/exchangeInfo')) {
    return new Response(JSON.stringify(mockExchangeInfo), { status: 200 })
  }
  if (url.includes('/klines')) {
    return new Response(JSON.stringify([mockKline]), { status: 200 })
  }
  if (url.includes('/ticker/24hr?symbol=')) {
    return new Response(JSON.stringify(mockTicker), { status: 200 })
  }
  if (url.endsWith('/ticker/24hr')) {
    return new Response(JSON.stringify([mockTicker]), { status: 200 })
  }
  return new Response('Not found', { status: 404 })
}

describe('market routes', () => {
  beforeEach(() => {
    resetMarketCachesForTests()
    resetMexcCircuitBreaker()
    resetMarketApiRateLimit()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => mockFetch(url)),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  async function createApp() {
    const app = Fastify().withTypeProvider<TypeBoxTypeProvider>()
    await app.register(apiRoutes, { prefix: '/api', jwtSecret: 'test-jwt-secret-min-16-chars' })
    return app
  }

  it('GET /api/markets/list returns paginated USDT pairs with confidence', async () => {
    const app = await createApp()
    const res = await app.inject({
      method: 'GET',
      url: '/api/markets/list?page=1&limit=25&sort=volume',
    })
    expect(res.statusCode).toBe(200)
    const body = JSON.parse(res.body) as {
      markets: { symbol: string; confidence: number; confidenceLevel: string }[]
      meta: { page: number; limit: number; total: number; totalPages: number }
    }
    expect(body.markets.length).toBeLessThanOrEqual(25)
    expect(body.meta.page).toBe(1)
    expect(body.meta.limit).toBe(25)
    expect(body.meta.total).toBeGreaterThan(0)
    if (body.markets.length > 0) {
      expect(body.markets[0].confidence).toBeGreaterThanOrEqual(0)
      expect(['high', 'medium', 'low']).toContain(body.markets[0].confidenceLevel)
    }
    await app.close()
  })

  it('GET /api/markets/:symbol/structure returns analysis', async () => {
    const app = await createApp()
    const res = await app.inject({
      method: 'GET',
      url: '/api/markets/BTCUSDT/structure?interval=1h&limit=50',
    })
    expect(res.statusCode).toBe(200)
    const body = JSON.parse(res.body) as {
      symbol: string
      confidence: number
      structure: { trend: { '1d': string }; majorSupport: unknown }
      alerts: unknown[]
      setups: unknown[]
      candles: unknown[]
    }
    expect(body.symbol).toBe('BTCUSDT')
    expect(body.confidence).toBeGreaterThanOrEqual(0)
    expect(body.structure.trend['1d']).toBeDefined()
    expect(body.alerts.length).toBeGreaterThan(0)
    expect(Array.isArray(body.setups)).toBe(true)
    expect(body.candles.length).toBe(1)
    await app.close()
  })

  it('rejects unknown symbols', async () => {
    const app = await createApp()
    const res = await app.inject({ method: 'GET', url: '/api/markets/FAKECOINUSDT/structure' })
    expect(res.statusCode).toBe(400)
    await app.close()
  })

  it('rejects invalid symbol format', async () => {
    const app = await createApp()
    const res = await app.inject({ method: 'GET', url: '/api/markets/not-a-symbol/structure' })
    expect(res.statusCode).toBe(400)
    await app.close()
  })

  it('accepts single-letter base symbols like HUSDT', async () => {
    const app = await createApp()
    const res = await app.inject({
      method: 'GET',
      url: '/api/markets/HUSDT/structure?interval=1h&limit=50',
    })
    expect(res.statusCode).toBe(200)
    const body = JSON.parse(res.body) as { symbol: string }
    expect(body.symbol).toBe('HUSDT')
    await app.close()
  })

  it('returns 502 when MEXC fails', async () => {
    resetMarketCachesForTests()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('error', { status: 500 })),
    )
    const app = await createApp()
    const res = await app.inject({ method: 'GET', url: '/api/markets/BTCUSDT/ticker' })
    expect(res.statusCode).toBe(502)
    expect(JSON.parse(res.body)).toEqual({ error: 'MEXC ticker error: 500' })
    await app.close()
  })

  it('returns 502 with upstream message when market list fails', async () => {
    resetMarketCachesForTests()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('blocked', { status: 403 })),
    )
    const app = await createApp()
    const res = await app.inject({
      method: 'GET',
      url: '/api/markets/list?page=1&limit=25&filter=gainers&sort=volume',
    })
    expect(res.statusCode).toBe(502)
    expect(JSON.parse(res.body)).toEqual({
      error: 'Market data provider temporarily unavailable (403). Try again shortly.',
    })
    await app.close()
  })
})
