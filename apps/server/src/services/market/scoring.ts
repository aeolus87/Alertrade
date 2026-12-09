import {
  analyzeMtfStructure,
  analyzeFvgs,
  analyzeVolume,
  buildMarketConfidence,
  computeEntryScore,
  CONFIDENCE_CACHE_TTL_MS,
  confidenceToLevel,
  detectFallingKnife,
  detectRsiDivergence,
  detectSetups,
  detectTrend,
  divergenceSetupTags,
  fallingKnifeSetupTag,
  findSwingPoints,
  SETUP_LABELS,
  volumeConfirmsEntry,
  volumeStrengthBonus,
  type Candle,
  type ConfidenceBreakdown,
  type MarketSignals,
  type MarketStructure,
  type MarketTrend,
  type SetupTag,
} from '@alertrade/core'
import { fetchKlines } from '../../exchanges/mexc/client.js'
import { getNewsRisk, type NewsRiskResult } from '../news/index.js'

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
  signals: MarketSignals
  newsRisk: NewsRiskResult
  entryScore: number
  confidenceUpdatedAt: string
}

function nearestSupportBelow(structure: MarketStructure, price: number): number | null {
  const mids = [structure.majorSupport, structure.midSupport, structure.minorSupport]
    .filter((z): z is NonNullable<typeof z> => z !== null)
    .map((z) => z.mid)
    .filter((mid) => mid < price)
  return mids.length ? Math.max(...mids) : null
}

function appendSignalTags(
  setups: SetupTag[],
  signals: MarketSignals,
  bias: 'long' | 'short',
): SetupTag[] {
  const tags = [...setups]
  const knifeTag = signals.knife ? fallingKnifeSetupTag(signals.knife) : null
  if (knifeTag) tags.push(knifeTag)
  if (signals.volume && volumeConfirmsEntry(signals.volume)) {
    tags.push({ type: 'volume_confirmed', label: SETUP_LABELS.volume_confirmed })
  }
  if (signals.divergence) {
    for (const tag of divergenceSetupTags(signals.divergence)) {
      if (bias === 'long' && tag.type === 'rsi_bull_div') tags.push(tag)
      if (bias === 'short' && tag.type === 'rsi_bear_div') tags.push(tag)
    }
  }
  return tags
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
  const volume = analyzeVolume(candles1h)
  const structure = analyzeMtfStructure(
    candles1d,
    candles4h,
    candles1h,
    mtfLastPrice,
    detectTrend,
    findSwingPoints,
    volumeStrengthBonus(volume),
  )
  const zones = allZonesFromStructure(structure)
  const fvgs = analyzeFvgs(candles1h, '1h', mtfLastPrice, {
    trend1d: structure.trend['1d'],
    trend1h: structure.trend['1h'],
    zones,
    requireTrendAlignment: true,
  })

  const knife = detectFallingKnife(candles1h, nearestSupportBelow(structure, mtfLastPrice))
  const divergence = detectRsiDivergence(candles1h)
  const newsRisk = await getNewsRisk()
  const signals: MarketSignals = { volume, knife, divergence, newsRisk: newsRisk.level }

  const { confidence, confidenceLevel, confidenceBreakdown } = buildMarketConfidence(
    structure,
    mtfLastPrice,
    signals,
  )

  const bias: 'long' | 'short' = structure.trend['1d'] === 'bearish' ? 'short' : 'long'
  const setups = appendSignalTags(detectSetups(structure, mtfLastPrice, fvgs), signals, bias)
  const entryScore = computeEntryScore(confidence, setups, structure.trend['1d'], {
    ...signals,
    trend4h: structure.trend['4h'],
  })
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
    signals,
    newsRisk,
    entryScore,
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
