import {
  analyzeMtfStructure,
  formatZoneRange,
  type MtfMarketStructure,
  type SrZone,
  zoneStrengthLabel,
} from './market-zones.js'
import type { SetupTag, SetupType, SetupMatchMode } from './setups.js'
import type { ExchangeId } from './exchanges.js'
import type { VolumeAnalysis } from './volume.js'
import type { FallingKnifeResult } from './falling-knife.js'
import type { DivergenceResult } from './divergence.js'

export type Candle = {
  open: number
  high: number
  low: number
  close: number
  volume: number
  openTime: number
}

export type SwingPoint = {
  price: number
  time: number
  type: 'high' | 'low'
}

export type MarketTrend = 'bullish' | 'bearish' | 'ranging'

export type MarketStructure = MtfMarketStructure

export type { SrZone, SrTimeframe, SrZoneKind } from './market-zones.js'
export {
  analyzeMtfStructure,
  formatZoneRange,
  zoneStrengthLabel,
  zonesOverlap,
} from './market-zones.js'

export type MarketAlertLevel = 'info' | 'watch' | 'caution'

export type MarketAlert = {
  level: MarketAlertLevel
  message: string
  price?: number
}

export type ConfidenceLevel = 'high' | 'medium' | 'low'

export type NewsRiskLevel = 'none' | 'elevated' | 'high'

export type MarketSignals = {
  volume?: VolumeAnalysis
  knife?: FallingKnifeResult
  divergence?: DivergenceResult
  newsRisk?: NewsRiskLevel
}

export type MarketTickerItem = {
  symbol: string
  baseAsset: string
  lastPrice: number
  priceChangePercent: number
  quoteVolume: number
  exchange: ExchangeId
}

export type MarketListItem = MarketTickerItem & {
  confidence: number
  confidenceLevel: ConfidenceLevel
  /** ISO timestamp when confidence was last calculated (shared with detail page). */
  confidenceUpdatedAt: string
  trend: MarketTrend
  setups: SetupTag[]
  entryScore: number
}

export type MarketListFilter = 'all' | 'gainers' | 'losers'
export type MarketListConfidenceFilter = 'all' | 'high' | 'medium' | 'low'
export type MarketListSort = 'confidence' | 'volume' | 'change' | 'name' | 'entry'

export type MarketListQuery = {
  page: number
  limit: number
  exchange?: ExchangeId
  search?: string
  filter?: MarketListFilter
  confidence?: MarketListConfidenceFilter
  sort?: MarketListSort
  setup?: SetupType[]
  setupMode?: SetupMatchMode
}

export type ConfidenceFactor = {
  label: string
  points: number
}

export type ConfidenceBreakdown = {
  total: number
  factors: ConfidenceFactor[]
}

export type MarketListMeta = {
  page: number
  limit: number
  total: number
  totalPages: number
  exchange: ExchangeId
  updatedAt: string
  stale?: boolean
}

export type MarketListResponse = {
  markets: MarketListItem[]
  meta: MarketListMeta
}

export const DEFAULT_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT'] as const

/** Server + client poll interval for confidence scores (10 minutes). */
export const CONFIDENCE_CACHE_TTL_MS = 10 * 60 * 1000

export type MarketSymbol = (typeof DEFAULT_SYMBOLS)[number]

/** Parse REST kline rows (MEXC-compatible array format). */
export function parseKlines(raw: unknown[]): Candle[] {
  return raw.map((row) => {
    if (!Array.isArray(row) || row.length < 6) {
      throw new Error('Invalid kline row')
    }
    return {
      openTime: Number(row[0]),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5]),
    }
  })
}

export function findSwingPoints(candles: Candle[], lookback = 5): SwingPoint[] {
  if (candles.length < lookback * 2 + 1) return []

  const swings: SwingPoint[] = []

  for (let i = lookback; i < candles.length - lookback; i++) {
    const candle = candles[i]
    let isHigh = true
    let isLow = true

    for (let j = 1; j <= lookback; j++) {
      if (candles[i - j].high >= candle.high || candles[i + j].high >= candle.high) {
        isHigh = false
      }
      if (candles[i - j].low <= candle.low || candles[i + j].low <= candle.low) {
        isLow = false
      }
    }

    if (isHigh) {
      swings.push({ price: candle.high, time: candle.openTime, type: 'high' })
    }
    if (isLow) {
      swings.push({ price: candle.low, time: candle.openTime, type: 'low' })
    }
  }

  return swings.sort((a, b) => a.time - b.time)
}

export function detectTrend(swingHighs: SwingPoint[], swingLows: SwingPoint[]): MarketTrend {
  if (swingHighs.length < 2 || swingLows.length < 2) return 'ranging'

  const lastTwoHighs = swingHighs.slice(-2)
  const lastTwoLows = swingLows.slice(-2)

  const higherHighs = lastTwoHighs[1].price > lastTwoHighs[0].price
  const higherLows = lastTwoLows[1].price > lastTwoLows[0].price
  const lowerHighs = lastTwoHighs[1].price < lastTwoHighs[0].price
  const lowerLows = lastTwoLows[1].price < lastTwoLows[0].price

  if (higherHighs && higherLows) return 'bullish'
  if (lowerHighs && lowerLows) return 'bearish'
  return 'ranging'
}

/** Single-TF wrapper — uses same candles for all TFs (tests). Prefer analyzeMtfStructure in production. */
export function analyzeStructure(candles: Candle[]): MarketStructure {
  const lastPrice = candles[candles.length - 1]?.close ?? 0
  return analyzeMtfStructure(candles, candles, candles, lastPrice, detectTrend, findSwingPoints)
}

function pctDistance(price: number, level: number): number {
  return Math.abs((price - level) / level) * 100
}

function nearZoneAlert(zone: SrZone, lastPrice: number, thresholdPct: number): MarketAlert | null {
  const dist = Math.min(pctDistance(lastPrice, zone.low), pctDistance(lastPrice, zone.high))
  if (dist > thresholdPct) return null

  const label = zone.kind === 'support' ? 'support' : 'resistance'
  const tf = zone.timeframe.toUpperCase()
  const range = formatZoneRange(zone.low, zone.high)
  const strength = zoneStrengthLabel(zone.strength)

  return {
    level: 'watch',
    message: `Near ${tf} ${label} zone ${range} (${zone.touchCount} touches, ${strength}) — ${dist.toFixed(2)}% away`,
    price: zone.mid,
  }
}

export function buildAlerts(
  structure: MarketStructure,
  lastPrice: number,
  thresholdPct = 0.75,
): MarketAlert[] {
  const alerts: MarketAlert[] = []

  alerts.push({
    level: 'info',
    message: `1D trend: ${structure.trend['1d']} · 4H trend: ${structure.trend['4h']} · 1H trend: ${structure.trend['1h']}`,
  })

  const zoneChecks: (SrZone | null)[] = [
    structure.majorSupport,
    structure.majorResistance,
    structure.midSupport,
    structure.midResistance,
    structure.minorSupport,
    structure.minorResistance,
  ]

  for (const zone of zoneChecks) {
    if (!zone) continue
    const alert = nearZoneAlert(zone, lastPrice, thresholdPct)
    if (alert) alerts.push(alert)
  }

  const majorS = structure.majorSupport
  const majorR = structure.majorResistance
  if (majorS && majorR) {
    const range = majorR.mid - majorS.mid
    const position = (lastPrice - majorS.mid) / range
    if (position >= 0.4 && position <= 0.6) {
      alerts.push({
        level: 'caution',
        message: 'Price mid-range between major 1D zones — wait for clearer setup',
      })
    }
  }

  if (structure.trend['1d'] === 'ranging' && structure.trend['1h'] === 'ranging') {
    alerts.push({
      level: 'caution',
      message: 'No clear trend on 1D or 1H — verify manually',
    })
  }

  return alerts
}

function signalConfidenceFactors(signals: MarketSignals): ConfidenceFactor[] {
  const factors: ConfidenceFactor[] = []

  const volume = signals.volume
  if (volume) {
    if (volume.level === 'climax') factors.push({ label: 'Climax volume', points: 10 })
    else if (volume.level === 'high') factors.push({ label: 'High relative volume', points: 6 })
    else if (volume.isDeadVolume) factors.push({ label: 'Dead volume', points: -8 })
  }

  const knife = signals.knife
  if (knife?.isFallingKnife) {
    if (knife.reversalConfirmed) {
      factors.push({ label: 'Falling knife (reversal confirmed)', points: -5 })
    } else if (knife.severity === 'severe') {
      factors.push({ label: 'Severe falling knife (no confirmation)', points: -25 })
    } else {
      factors.push({ label: 'Falling knife (no confirmation)', points: -15 })
    }
  }

  if (signals.divergence?.bullish) factors.push({ label: 'Bullish RSI divergence', points: 6 })
  if (signals.divergence?.bearish) factors.push({ label: 'Bearish RSI divergence', points: 6 })

  if (signals.newsRisk === 'high') factors.push({ label: 'High-impact news window', points: -15 })
  else if (signals.newsRisk === 'elevated')
    factors.push({ label: 'Elevated news risk', points: -8 })

  return factors
}

export function computeConfidenceBreakdown(
  structure: MarketStructure,
  alerts: MarketAlert[],
  signals?: MarketSignals,
): ConfidenceBreakdown {
  const factors: ConfidenceFactor[] = [{ label: 'Base score', points: 35 }]

  if (structure.trend['1d'] === 'bullish' || structure.trend['1d'] === 'bearish') {
    factors.push({ label: `Clear 1D trend (${structure.trend['1d']})`, points: 15 })
  }

  if (structure.trend['4h'] === structure.trend['1d'] && structure.trend['1d'] !== 'ranging') {
    factors.push({ label: '4H aligned with 1D', points: 8 })
  }

  if (structure.trend['1h'] === structure.trend['1d'] && structure.trend['1d'] !== 'ranging') {
    factors.push({ label: '1H aligned with 1D', points: 10 })
  }

  const zones = [
    structure.majorSupport,
    structure.majorResistance,
    structure.midSupport,
    structure.midResistance,
    structure.minorSupport,
    structure.minorResistance,
  ].filter(Boolean) as SrZone[]

  if (zones.length >= 2) {
    factors.push({ label: 'Multiple S/R zones identified', points: 10 })
  }

  const bestStrength = zones.reduce((max, z) => Math.max(max, z.strength), 0)
  const strengthPts = Math.round(bestStrength * 0.2)
  if (strengthPts > 0) {
    factors.push({ label: `Zone strength (${bestStrength})`, points: strengthPts })
  }

  if (alerts.some((a) => a.level === 'watch')) {
    factors.push({ label: 'Price near key level', points: 12 })
  }

  if (alerts.some((a) => a.level === 'caution')) {
    factors.push({ label: 'Caution flags', points: -20 })
  }

  if (structure.trend['1d'] === 'ranging') {
    factors.push({ label: '1D ranging', points: -8 })
  }

  if (signals) {
    factors.push(...signalConfidenceFactors(signals))
  }

  const total = Math.max(
    0,
    Math.min(100, Math.round(factors.reduce((sum, f) => sum + f.points, 0))),
  )

  return { total, factors }
}

export function computeConfidence(structure: MarketStructure, alerts: MarketAlert[]): number {
  return computeConfidenceBreakdown(structure, alerts).total
}

/** Canonical confidence from MTF structure + zone proximity alerts (list + detail). */
export function buildMarketConfidence(
  structure: MarketStructure,
  lastPrice: number,
  signals?: MarketSignals,
): {
  confidence: number
  confidenceLevel: ConfidenceLevel
  confidenceBreakdown: ConfidenceBreakdown
} {
  const alerts = buildAlerts(structure, lastPrice)
  const confidenceBreakdown = computeConfidenceBreakdown(structure, alerts, signals)
  return {
    confidence: confidenceBreakdown.total,
    confidenceLevel: confidenceToLevel(confidenceBreakdown.total),
    confidenceBreakdown,
  }
}

export function confidenceToLevel(score: number): ConfidenceLevel {
  if (score >= 70) return 'high'
  if (score >= 45) return 'medium'
  return 'low'
}
