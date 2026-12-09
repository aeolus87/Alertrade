import {
  analyzeFvgs,
  analyzeHtfFvgs,
  buildAlerts,
  buildFvgAlerts,
  confidenceToLevel,
  detectAllStructureEvents,
  detectTrend,
  findLiquidityLevels,
  findOrderBlocks,
  findSwingPoints,
  normalizeChartInterval,
  DEFAULT_EXCHANGE,
  type Candle,
  type ConfidenceBreakdown,
  type ExchangeId,
  type FvgAnalysis,
  type LiquidityLevel,
  type MarketAlert,
  type MarketStructure,
  type OrderBlock,
  type SetupTag,
  type StructureEvent,
} from '@alertrade/core'
import { fetchKlines, fetchTicker, type Ticker24h } from '../../exchanges/mexc/client.js'
import { fetchMtfMarketScore } from './scoring.js'
import type { NewsRiskResult } from '../news/index.js'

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

export type StructureResult = {
  exchange: ExchangeId
  symbol: string
  interval: string
  lastPrice: number
  confidence: number
  confidenceLevel: ReturnType<typeof confidenceToLevel>
  confidenceBreakdown: ConfidenceBreakdown
  confidenceUpdatedAt: string
  ticker: Ticker24h
  structure: MarketStructure
  fvgs: FvgAnalysis
  structureEvents: StructureEvent[]
  liquidityLevels: LiquidityLevel[]
  orderBlocks: OrderBlock[]
  alerts: MarketAlert[]
  setups: SetupTag[]
  newsRisk: NewsRiskResult
  entryScore: number
  candles: Candle[]
}

function buildSignalAlerts(score: Awaited<ReturnType<typeof fetchMtfMarketScore>>): MarketAlert[] {
  const alerts: MarketAlert[] = []
  const knife = score.signals.knife
  if (knife?.isFallingKnife) {
    alerts.push({
      level: 'caution',
      message: knife.reversalConfirmed
        ? 'Falling knife detected — reversal confirmation has printed'
        : `${knife.severity === 'severe' ? 'Severe falling' : 'Falling'} knife — no reversal confirmation yet, avoid catching`,
    })
  }

  const news = score.newsRisk
  if (news.level !== 'none') {
    const next = news.nextHighImpact
    const hours = next ? Math.max(0, Math.round((next.time - Date.now()) / 3_600_000)) : null
    const detail = next ? `${next.title} (${next.country}) ~${hours}h away` : 'high-impact window'
    alerts.push({
      level: news.level === 'high' ? 'caution' : 'watch',
      message: `Elevated news risk: ${detail}`,
    })
  }

  return alerts
}

export async function fetchMarketStructure(
  symbol: string,
  interval: string,
  limit: number,
): Promise<StructureResult> {
  const chartInterval = normalizeChartInterval(interval)
  const chartLimit = Math.min(Math.max(limit, 10), 1000)

  const [score, chartCandles, ticker] = await Promise.all([
    fetchMtfMarketScore(symbol),
    fetchKlines(symbol, chartInterval, chartLimit),
    fetchTicker(symbol),
  ])

  const structure = score.structure
  const lastPrice = chartCandles[chartCandles.length - 1]?.close ?? ticker.lastPrice
  const zones = allZonesFromStructure(structure)
  const fvgOpts = {
    trend1d: structure.trend['1d'],
    trend1h: structure.trend['1h'],
    zones,
    requireTrendAlignment: true,
  }
  const fvgs = analyzeFvgs(chartCandles, chartInterval, lastPrice, fvgOpts)
  const htf = analyzeHtfFvgs(score.candles1h, score.candles4h, lastPrice, fvgOpts)
  fvgs.htf = htf

  const structureEvents = detectAllStructureEvents(
    score.candles1d,
    score.candles4h,
    score.candles1h,
    findSwingPoints,
    detectTrend,
  )
  const liquidityLevels = findLiquidityLevels(chartCandles, findSwingPoints(chartCandles))
  const orderBlocks = findOrderBlocks(chartCandles)

  const alerts = [
    ...buildAlerts(structure, score.mtfLastPrice),
    ...buildFvgAlerts(fvgs.actionable, lastPrice),
    ...buildSignalAlerts(score),
  ]

  return {
    exchange: DEFAULT_EXCHANGE,
    symbol,
    interval: chartInterval,
    lastPrice,
    confidence: score.confidence,
    confidenceLevel: score.confidenceLevel,
    confidenceBreakdown: score.confidenceBreakdown,
    confidenceUpdatedAt: score.confidenceUpdatedAt,
    ticker,
    structure,
    fvgs,
    structureEvents,
    liquidityLevels,
    orderBlocks,
    alerts,
    setups: score.setups,
    newsRisk: score.newsRisk,
    entryScore: score.entryScore,
    candles: chartCandles,
  }
}
