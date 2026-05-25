import { performance } from 'node:perf_hooks'
import { fetchMarketListPage } from '../src/services/market/list.js'
import { fetchMarketStructure } from '../src/services/market/structure.js'
import { resetMarketCachesForTests } from '../src/services/market/index.js'
import { resetMexcRateLimit } from '../src/exchanges/mexc/rate-limit.js'
import { resetMexcBudget } from '../src/exchanges/mexc/budget.js'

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

const mockExchangeInfo = {
  symbols: Array.from({ length: 30 }, (_, i) => ({
    symbol: `SYM${i}USDT`,
    baseAsset: `SYM${i}`,
    quoteAsset: 'USDT',
    status: '1',
    isSpotTradingAllowed: true,
  })).concat([
    {
      symbol: 'BTCUSDT',
      baseAsset: 'BTC',
      quoteAsset: 'USDT',
      status: '1',
      isSpotTradingAllowed: true,
    },
  ]),
}

function buildTickers() {
  return mockExchangeInfo.symbols.map((s, i) => ({
    symbol: s.symbol,
    lastPrice: String(100 + i),
    priceChangePercent: String(i % 2 === 0 ? 1 : -1),
    quoteVolume: String(1_000_000 - i * 1000),
  }))
}

let mexcCalls = 0

function installMockFetch() {
  mexcCalls = 0
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = String(input)
    mexcCalls++

    if (url.includes('/exchangeInfo')) {
      return new Response(JSON.stringify(mockExchangeInfo), { status: 200 })
    }
    if (url.includes('/klines')) {
      return new Response(JSON.stringify([mockKline]), { status: 200 })
    }
    if (url.includes('/ticker/24hr?symbol=')) {
      return new Response(
        JSON.stringify({
          symbol: 'BTCUSDT',
          lastPrice: '42200',
          priceChangePercent: '1.5',
          highPrice: '43000',
          lowPrice: '41000',
        }),
        { status: 200 },
      )
    }
    if (url.endsWith('/ticker/24hr')) {
      return new Response(JSON.stringify(buildTickers()), { status: 200 })
    }
    return new Response('not found', { status: 404 })
  }
}

async function timed<T>(fn: () => Promise<T>): Promise<{ ms: number; result: T; calls: number }> {
  const startCalls = mexcCalls
  const t0 = performance.now()
  const result = await fn()
  return { ms: performance.now() - t0, result, calls: mexcCalls - startCalls }
}

async function main() {
  installMockFetch()
  resetMarketCachesForTests()
  resetMexcRateLimit()
  resetMexcBudget()

  const listQuery = { page: 1, limit: 25, sort: 'volume' as const }

  const coldList = await timed(() => fetchMarketListPage(listQuery))
  const warmList = await timed(() => fetchMarketListPage(listQuery))

  resetMarketCachesForTests()
  resetMexcRateLimit()
  resetMexcBudget()
  installMockFetch()

  const coldDetail = await timed(() => fetchMarketStructure('BTCUSDT', '1h', 200))
  const warmDetail = await timed(() => fetchMarketStructure('BTCUSDT', '1h', 200))

  const report = {
    generatedAt: new Date().toISOString(),
    scenarios: {
      dashboardListCold: {
        mexcCalls: coldList.calls,
        durationMs: Math.round(coldList.ms),
        pageItems: coldList.result.markets.length,
      },
      dashboardListWarm: {
        mexcCalls: warmList.calls,
        durationMs: Math.round(warmList.ms),
        pageItems: warmList.result.markets.length,
      },
      marketDetailCold: {
        mexcCalls: coldDetail.calls,
        durationMs: Math.round(coldDetail.ms),
      },
      marketDetailWarm: {
        mexcCalls: warmDetail.calls,
        durationMs: Math.round(warmDetail.ms),
      },
    },
    baselineBeforeOptimization: {
      dashboardListColdMexcCalls: 77,
      dashboardListWarmMexcCalls: 0,
      marketDetailColdMexcCalls: 5,
      marketDetailWarmMexcCalls: 0,
      notes:
        'Pre-pass baseline: full MTF scoring (3 klines/symbol) on every list row, no in-flight dedup, no circuit breaker, frontend polled while tab hidden',
    },
  }

  console.log(JSON.stringify(report, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
