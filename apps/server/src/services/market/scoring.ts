import {
  analyzeMtfStructure,
  analyzeFvgs,
  buildMarketConfidence,
  CONFIDENCE_CACHE_TTL_MS,
  confidenceToLevel,
  detectSetups,
  detectTrend,
  findSwingPoints,
  type Candle,
  type ConfidenceBreakdown,
  type MarketStructure,
  type MarketTrend,
  type SetupTag,
} from '@alertrade/core'
import { fetchKlines } from '../../exchanges/mexc/client.js'

const scoreCache = new Map<string, { data: MtfMarketScore; expiresAt: number }>()
const listScoreCache = new Map<string, { data: ListMarketScore; expiresAt: number }>()

function allZonesFromStructure(structure: MarketStructure) {
  return [
    structure.majorSupport,
    structure.majorResistance,
    structure.midSupport,
    structure.midResistance,
    structure.minorSupport,
    structure.minorResistance,
  ].filter(Boolean) as NonNullable<
    | MarketStructure['majorSupport']
    | MarketStructure['majorResistance']
    | MarketStructure['midSupport']
    | MarketStructure['midResistance']
    | MarketStructure['minorSupport']
    | MarketStructure['minorResistance']
  >[]
}

export type ListMarketScore = {
  confidence: number
  confidenceLevel: ReturnType<typeof confidenceToLevel>
  confidenceUpdatedAt: string
  trend: MarketTrend
  setups: SetupTag[]
}

export type MtfMarketScore = {
  structure: MarketStructure
  mtfLastPrice: number
  candles1d: Candle[]
  candles4h: Candle[]
  candles1h: Candle[]
  confidence: number
  confidenceLevel: ReturnType<typeof confidenceToLevel>
  confidenceBreakdown: ConfidenceBreakdown
  setups: SetupTag[]
  confidenceUpdatedAt: string
}

export async function fetchMtfMarketScore(symbol: string): Promise<MtfMarketScore> {
  const cacheKey = `mexc:mtfScore:${symbol}`
  const hit = scoreCache.get(cacheKey)
  if (hit && hit.expiresAt > Date.now()) {
    return hit.data
  }

  const [candles1d, candles4h, candles1h] = await Promise.all([
    fetchKlines(symbol, '1d', 90),
    fetchKlines(symbol, '4h', 120),
    fetchKlines(symbol, '1h', 200),
  ])

  const mtfLastPrice = candles1h[candles1h.length - 1]?.close ?? 0
  const structure = analyzeMtfStructure(
    candles1d,
    candles4h,
    candles1h,
    mtfLastPrice,
    detectTrend,
    findSwingPoints,
  )
  const zones = allZonesFromStructure(structure)
  const fvgs = analyzeFvgs(candles1h, '1h', mtfLastPrice, {
    trend1d: structure.trend['1d'],
    trend1h: structure.trend['1h'],
    zones,
    requireTrendAlignment: true,
  })
  const { confidence, confidenceLevel, confidenceBreakdown } = buildMarketConfidence(
    structure,
    mtfLastPrice,
  )
  const setups = detectSetups(structure, mtfLastPrice, fvgs)
  const confidenceUpdatedAt = new Date().toISOString()

  const result: MtfMarketScore = {
    structure,
    mtfLastPrice,
    candles1d,
    candles4h,
    candles1h,
    confidence,
    confidenceLevel,
    confidenceBreakdown,
    setups,
    confidenceUpdatedAt,
  }

  scoreCache.set(cacheKey, { data: result, expiresAt: Date.now() + CONFIDENCE_CACHE_TTL_MS })
  return result
}

export async function fetchListMarketScore(symbol: string): Promise<ListMarketScore> {
  const cacheKey = `mexc:listScore:${symbol}`
  const hit = listScoreCache.get(cacheKey)
  if (hit && hit.expiresAt > Date.now()) {
    return hit.data
  }

  const candles1h = await fetchKlines(symbol, '1h', 200)
  const lastPrice = candles1h[candles1h.length - 1]?.close ?? 0
  const structure = analyzeMtfStructure(
    candles1h,
    candles1h,
    candles1h,
    lastPrice,
    detectTrend,
    findSwingPoints,
  )
  const zones = allZonesFromStructure(structure)
  const fvgs = analyzeFvgs(candles1h, '1h', lastPrice, {
    trend1d: structure.trend['1d'],
    trend1h: structure.trend['1h'],
    zones,
    requireTrendAlignment: true,
  })
  const { confidence, confidenceLevel } = buildMarketConfidence(structure, lastPrice)
  const setups = detectSetups(structure, lastPrice, fvgs)
  const confidenceUpdatedAt = new Date().toISOString()

  const result: ListMarketScore = {
    confidence,
    confidenceLevel,
    confidenceUpdatedAt,
    trend: structure.trend['1d'],
    setups,
  }

  listScoreCache.set(cacheKey, { data: result, expiresAt: Date.now() + CONFIDENCE_CACHE_TTL_MS })
  return result
}

export function clearScoringCache(): void {
  scoreCache.clear()
  listScoreCache.clear()
}
