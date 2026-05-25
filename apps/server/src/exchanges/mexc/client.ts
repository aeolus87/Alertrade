import {
  DEFAULT_EXCHANGE,
  parseKlines,
  toExchangeKlineInterval,
  type Candle,
  type MarketTickerItem,
} from '@alertrade/core'
import {
  buildDevFallbackKlines,
  buildDevFallbackTickers,
  getDevFallbackPair,
  getDevFallbackSymbols,
} from './dev-fallback.js'
import { isMarketSymbolFormat } from './symbol.js'
import { acquireMexcBudget, mexcPathWeight, resetMexcBudget } from './budget.js'
import {
  clearMexcCache,
  EXCHANGE_INFO_TTL_MS,
  getMexcCacheEntry,
  mexcCachedFetch,
  MEXC_CACHE_TTL_MS,
  setMexcCacheEntry,
  type MexcCachedResult,
} from './cache.js'
import {
  isMexcCircuitOpenError,
  mexcCircuitIsOpen,
  mexcCircuitRecordHttpFailure,
  mexcCircuitRecordSuccess,
  resetMexcCircuitBreaker,
} from './circuit-breaker.js'
import { withMexcRateLimit } from './rate-limit.js'

export type { MexcCachedResult }

export const MEXC_BASE = 'https://api.mexc.com'
const MEXC_USER_AGENT = 'Alertrade/1.0 (market-data; +https://github.com/alertrade)'

const RETRY_BACKOFF_MS = 500
const RATE_LIMIT_BACKOFF_MS = 2_000

class MexcHttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

function isDevFallbackEnabled(): boolean {
  return process.env.MEXC_DEV_FALLBACK === '1'
}

let allowedSymbols: Set<string> | null = null
let allowedSymbolsExpiresAt = 0

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  if (mexcCircuitIsOpen()) {
    throw new MexcHttpError(403, 'MEXC circuit open')
  }

  try {
    const result = await fn()
    mexcCircuitRecordSuccess()
    return result
  } catch (err) {
    if (err instanceof MexcHttpError) {
      if (err.status === 429) {
        await sleep(RATE_LIMIT_BACKOFF_MS)
        if (mexcCircuitIsOpen()) throw err
        return fn()
      }
      if (err.status === 403) {
        throw err
      }
      if (err.status >= 400 && err.status < 500) {
        throw err
      }
    }
    await sleep(RETRY_BACKOFF_MS)
    if (mexcCircuitIsOpen()) throw err
    return fn()
  }
}

async function mexcFetch(path: string, init?: RequestInit): Promise<Response> {
  if (mexcCircuitIsOpen()) {
    throw new MexcHttpError(403, 'MEXC circuit open')
  }

  await acquireMexcBudget(mexcPathWeight(path))

  return withMexcRateLimit(async () => {
    const res = await fetch(`${MEXC_BASE}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'User-Agent': MEXC_USER_AGENT,
        ...init?.headers,
      },
    })
    if (res.status === 429) {
      mexcCircuitRecordHttpFailure(429)
      const retryAfterSec = Number(res.headers.get('Retry-After') ?? '0')
      if (retryAfterSec > 0) {
        await sleep(Math.min(retryAfterSec, 60) * 1000)
      }
      throw new MexcHttpError(429, 'MEXC rate limited: 429')
    }
    if (res.status === 403) {
      mexcCircuitRecordHttpFailure(403)
      throw new MexcHttpError(403, 'MEXC blocked: 403')
    }
    return res
  })
}

type ExchangeSymbol = {
  symbol: string
  baseAsset: string
  quoteAsset: string
  status: string
  isSpotTradingAllowed?: boolean
}

function filterUsdtSpotSymbols(symbols: ExchangeSymbol[]): ExchangeSymbol[] {
  return symbols.filter(
    (s) => s.quoteAsset === 'USDT' && s.isSpotTradingAllowed !== false && s.status === '1',
  )
}

async function fetchUsdtSymbols(): Promise<ExchangeSymbol[]> {
  const res = await mexcFetch('/api/v3/exchangeInfo')
  if (!res.ok) {
    throw new MexcHttpError(res.status, `MEXC exchangeInfo error: ${res.status}`)
  }
  const raw = (await res.json()) as { symbols: ExchangeSymbol[] }
  return filterUsdtSpotSymbols(raw.symbols)
}

async function loadExchangeSymbolMap(): Promise<Map<string, string> | null> {
  try {
    const symbols = await mexcCachedFetch(
      'mexc:exchangeInfo:usdt',
      () => withRetry(() => fetchUsdtSymbols()),
      EXCHANGE_INFO_TTL_MS,
    )
    return new Map(symbols.map((s) => [s.symbol, s.baseAsset]))
  } catch {
    return null
  }
}

async function loadAllowedSymbols(): Promise<Set<string>> {
  if (allowedSymbols && allowedSymbolsExpiresAt > Date.now()) {
    return allowedSymbols
  }

  const symbolMap = await loadExchangeSymbolMap()
  if (symbolMap) {
    allowedSymbols = new Set(symbolMap.keys())
    allowedSymbolsExpiresAt = Date.now() + EXCHANGE_INFO_TTL_MS
    return allowedSymbols
  }

  if (allowedSymbols) {
    return allowedSymbols
  }

  const { data: tickers } = await fetchMarketTickers()
  allowedSymbols = new Set(tickers.map((t) => t.symbol))
  allowedSymbolsExpiresAt = Date.now() + EXCHANGE_INFO_TTL_MS
  return allowedSymbols
}

export async function isValidSymbol(symbol: string): Promise<boolean> {
  const normalized = symbol.toUpperCase()
  if (isDevFallbackEnabled() && getDevFallbackSymbols().has(normalized)) {
    return true
  }
  try {
    const set = await loadAllowedSymbols()
    return set.has(normalized)
  } catch {
    return isMarketSymbolFormat(normalized)
  }
}

export type Ticker24h = {
  symbol: string
  lastPrice: number
  priceChangePercent: number
  highPrice: number
  lowPrice: number
}

function parseTickerRow(raw: Record<string, string>): Ticker24h {
  return {
    symbol: raw.symbol,
    lastPrice: Number(raw.lastPrice),
    priceChangePercent: Number(raw.priceChangePercent),
    highPrice: Number(raw.highPrice),
    lowPrice: Number(raw.lowPrice),
  }
}

function parseMarketTickerRow(
  raw: Record<string, string>,
  baseBySymbol: Map<string, string> | null,
): MarketTickerItem | null {
  const symbol = raw.symbol
  if (!symbol.endsWith('USDT')) return null
  if (baseBySymbol && !baseBySymbol.has(symbol)) return null

  return {
    symbol,
    baseAsset: baseBySymbol?.get(symbol) ?? symbol.slice(0, -4),
    lastPrice: Number(raw.lastPrice),
    priceChangePercent: Number(raw.priceChangePercent),
    quoteVolume: Number(raw.quoteVolume),
    exchange: DEFAULT_EXCHANGE,
  }
}

export async function fetchKlines(symbol: string, interval: string, limit: number): Promise<Candle[]> {
  const apiInterval = toExchangeKlineInterval(DEFAULT_EXCHANGE, interval)
  const url = `/api/v3/klines?symbol=${symbol}&interval=${apiInterval}&limit=${limit}`
  const cacheKey = `mexc:klines:${symbol}:${apiInterval}:${limit}`

  try {
    return await mexcCachedFetch(cacheKey, async () => {
      const res = await withRetry(async () => {
        const response = await mexcFetch(url)
        if (!response.ok) {
          throw new MexcHttpError(response.status, `MEXC klines error: ${response.status}`)
        }
        return response
      })
      const raw = (await res.json()) as unknown[]
      return parseKlines(raw)
    })
  } catch (err) {
    if (isDevFallbackEnabled()) {
      const hit = getMexcCacheEntry(cacheKey)
      if (hit && hit.expiresAt > Date.now()) {
        return hit.data as Candle[]
      }
      const candles = buildDevFallbackKlines(symbol, apiInterval, limit)
      if (candles) {
        setMexcCacheEntry(cacheKey, candles, MEXC_CACHE_TTL_MS)
        return candles
      }
    }
    if (isMexcCircuitOpenError(err)) {
      const hit = getMexcCacheEntry(cacheKey)
      if (hit) return hit.data as Candle[]
    }
    throw err
  }
}

export async function fetchTicker(symbol: string): Promise<Ticker24h> {
  const cacheKey = `mexc:ticker:${symbol}`

  try {
    return await mexcCachedFetch(cacheKey, async () => {
      const res = await withRetry(async () => {
        const response = await mexcFetch(`/api/v3/ticker/24hr?symbol=${symbol}`)
        if (!response.ok) {
          throw new MexcHttpError(response.status, `MEXC ticker error: ${response.status}`)
        }
        return response
      })
      const raw = (await res.json()) as Record<string, string>
      return parseTickerRow(raw)
    })
  } catch (err) {
    if (isDevFallbackEnabled()) {
      const pair = getDevFallbackPair(symbol)
      if (pair) {
        const spread = pair.lastPrice * 0.01
        return {
          symbol: symbol.toUpperCase(),
          lastPrice: pair.lastPrice,
          priceChangePercent: pair.priceChangePercent,
          highPrice: pair.lastPrice + spread,
          lowPrice: pair.lastPrice - spread,
        }
      }
    }
    if (isMexcCircuitOpenError(err)) {
      const hit = getMexcCacheEntry(cacheKey)
      if (hit) return hit.data as Ticker24h
    }
    throw err
  }
}

export async function fetchMarketTickers(): Promise<MexcCachedResult<MarketTickerItem[]>> {
  const cacheKey = 'mexc:marketTickers'
  const prior = getMexcCacheEntry(cacheKey)
  if (prior && prior.expiresAt > Date.now()) {
    return { data: prior.data as MarketTickerItem[], stale: false }
  }

  try {
    const data = await mexcCachedFetch(cacheKey, async () => {
      const baseBySymbol = await loadExchangeSymbolMap()

      const res = await withRetry(async () => {
        const response = await mexcFetch('/api/v3/ticker/24hr')
        if (!response.ok) {
          throw new MexcHttpError(response.status, `MEXC tickers error: ${response.status}`)
        }
        return response
      })

      const tickersRaw = (await res.json()) as Record<string, string>[]
      const items = tickersRaw
        .map((ticker) => parseMarketTickerRow(ticker, baseBySymbol))
        .filter((item): item is MarketTickerItem => item !== null)

      return items.sort((a, b) => b.quoteVolume - a.quoteVolume)
    })
    const entry = getMexcCacheEntry(cacheKey)
    const stale = !!(entry && entry.expiresAt <= Date.now())
    return { data, stale }
  } catch (err) {
    if (isDevFallbackEnabled()) {
      return { data: buildDevFallbackTickers(), stale: false }
    }
    const hit = getMexcCacheEntry(cacheKey) ?? prior
    if (hit) {
      return { data: hit.data as MarketTickerItem[], stale: true }
    }
    throw err
  }
}

export function clearMarketCache(): void {
  clearMexcCache()
  allowedSymbols = null
  allowedSymbolsExpiresAt = 0
  resetMexcCircuitBreaker()
  resetMexcBudget()
}
