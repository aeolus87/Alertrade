import type { Candle, MarketTrend, SwingPoint } from './market.js'

export type SrTimeframe = '1d' | '4h' | '1h'

export type SrZoneKind = 'support' | 'resistance'

export type SrZone = {
  low: number
  high: number
  mid: number
  timeframe: SrTimeframe
  touchCount: number
  ageBars: number
  strength: number
  kind: SrZoneKind
  firstTouchTime?: number
  lastTouchTime?: number
}

export type MtfMarketStructure = {
  trend: { '1d': MarketTrend; '4h': MarketTrend; '1h': MarketTrend }
  majorSupport: SrZone | null
  majorResistance: SrZone | null
  midSupport: SrZone | null
  midResistance: SrZone | null
  minorSupport: SrZone | null
  minorResistance: SrZone | null
  nearbyZones: SrZone[]
  swings: SwingPoint[]
}

const CLUSTER_PCT = 0.3
const MTF_OVERLAP_PCT = 0.5
const NEARBY_PCT = 1.5

export function zonesOverlap(a: SrZone, b: SrZone, pct = MTF_OVERLAP_PCT): boolean {
  const gap = Math.max(0, Math.max(a.low, b.low) - Math.min(a.high, b.high))
  const ref = Math.min(a.mid, b.mid)
  return (gap / ref) * 100 <= pct || (a.low <= b.high && a.high >= b.low)
}

function pctDistance(price: number, level: number): number {
  return Math.abs((price - level) / level) * 100
}

function barsSince(candles: Candle[], time: number): number {
  const idx = candles.findIndex((c) => c.openTime >= time)
  if (idx === -1) return 0
  return Math.max(0, candles.length - 1 - idx)
}

function countWickTouches(candles: Candle[], low: number, high: number): number {
  return candles.filter((c) => c.low <= high && c.high >= low).length
}

export function clusterSwingsIntoZones(
  swings: SwingPoint[],
  kind: SrZoneKind,
  candles: Candle[],
  timeframe: SrTimeframe,
  clusterPct = CLUSTER_PCT,
): SrZone[] {
  const filtered =
    kind === 'support'
      ? swings.filter((s) => s.type === 'low')
      : swings.filter((s) => s.type === 'high')

  if (!filtered.length) return []

  const sorted = [...filtered].sort((a, b) => a.price - b.price)
  const clusters: SwingPoint[][] = [[sorted[0]]]

  for (let i = 1; i < sorted.length; i++) {
    const prev = clusters[clusters.length - 1][clusters[clusters.length - 1].length - 1]
    const pctDiff = (Math.abs(sorted[i].price - prev.price) / prev.price) * 100
    if (pctDiff <= clusterPct) {
      clusters[clusters.length - 1].push(sorted[i])
    } else {
      clusters.push([sorted[i]])
    }
  }

  return clusters.map((cluster) => {
    const prices = cluster.map((s) => s.price)
    const low = Math.min(...prices)
    const high = Math.max(...prices)
    const mid = (low + high) / 2
    const firstTouch = Math.min(...cluster.map((s) => s.time))
    const lastTouch = Math.max(...cluster.map((s) => s.time))
    const wickTouches = countWickTouches(candles, low, high)

    return {
      low,
      high,
      mid,
      timeframe,
      touchCount: cluster.length + Math.max(0, wickTouches - cluster.length),
      ageBars: barsSince(candles, lastTouch),
      strength: 0,
      kind,
      firstTouchTime: firstTouch,
      lastTouchTime: lastTouch,
    }
  })
}

export function scoreZone(
  zone: SrZone,
  price: number,
  trend: MarketTrend,
  higherTfZones: SrZone[],
  volumeBonus = 0,
): number {
  let score = Math.min(45, zone.touchCount * 15)

  if (zone.timeframe === '1h' && zone.ageBars >= 48) score += 10
  if (zone.timeframe === '4h' && zone.ageBars >= 24) score += 10
  if (zone.timeframe === '1d' && zone.ageBars >= 14) score += 10

  for (const hz of higherTfZones) {
    if (zonesOverlap(zone, hz)) score += 25
  }

  if (pctDistance(price, zone.mid) <= 1) score += 10

  if (zone.kind === 'support' && trend === 'bullish') score += 10
  if (zone.kind === 'resistance' && trend === 'bearish') score += 10

  if (pctDistance(price, zone.mid) <= 1.5) score += volumeBonus

  return Math.min(100, score)
}

function applyScores(
  zones: SrZone[],
  price: number,
  trend: MarketTrend,
  higherTf: SrZone[],
  volumeBonus = 0,
): SrZone[] {
  return zones.map((z) => ({ ...z, strength: scoreZone(z, price, trend, higherTf, volumeBonus) }))
}

function pickBestZone(zones: SrZone[], price: number, kind: SrZoneKind): SrZone | null {
  const candidates =
    kind === 'support' ? zones.filter((z) => z.mid < price) : zones.filter((z) => z.mid > price)

  if (!candidates.length) return null

  return candidates.sort((a, b) => {
    if (b.strength !== a.strength) return b.strength - a.strength
    const distA = Math.abs(price - a.mid)
    const distB = Math.abs(price - b.mid)
    return distA - distB
  })[0]
}

function nearbyZones(all: SrZone[], price: number, pct = NEARBY_PCT): SrZone[] {
  return all.filter((z) => pctDistance(price, z.mid) <= pct).sort((a, b) => b.strength - a.strength)
}

export function analyzeMtfStructure(
  candles1d: Candle[],
  candles4h: Candle[],
  candles1h: Candle[],
  lastPrice: number,
  detectTrend: (swingHighs: SwingPoint[], swingLows: SwingPoint[]) => MarketTrend,
  findSwings: (candles: Candle[]) => SwingPoint[],
  volumeBonus = 0,
): MtfMarketStructure {
  const swings1d = findSwings(candles1d)
  const swings4h = findSwings(candles4h)
  const swings1h = findSwings(candles1h)

  const trend1d = detectTrend(
    swings1d.filter((s) => s.type === 'high'),
    swings1d.filter((s) => s.type === 'low'),
  )
  const trend4h = detectTrend(
    swings4h.filter((s) => s.type === 'high'),
    swings4h.filter((s) => s.type === 'low'),
  )
  const trend1h = detectTrend(
    swings1h.filter((s) => s.type === 'high'),
    swings1h.filter((s) => s.type === 'low'),
  )

  const majorSupportRaw = clusterSwingsIntoZones(swings1d, 'support', candles1d, '1d')
  const majorResistanceRaw = clusterSwingsIntoZones(swings1d, 'resistance', candles1d, '1d')
  const midSupportRaw = clusterSwingsIntoZones(swings4h, 'support', candles4h, '4h')
  const midResistanceRaw = clusterSwingsIntoZones(swings4h, 'resistance', candles4h, '4h')
  const minorSupportRaw = clusterSwingsIntoZones(swings1h, 'support', candles1h, '1h')
  const minorResistanceRaw = clusterSwingsIntoZones(swings1h, 'resistance', candles1h, '1h')

  const majorAll = [
    ...applyScores(majorSupportRaw, lastPrice, trend1d, []),
    ...applyScores(majorResistanceRaw, lastPrice, trend1d, []),
  ]

  const midSupportScored = applyScores(midSupportRaw, lastPrice, trend4h, majorAll)
  const midResistanceScored = applyScores(midResistanceRaw, lastPrice, trend4h, majorAll)
  const minorSupportScored = applyScores(
    minorSupportRaw,
    lastPrice,
    trend1h,
    [...majorAll, ...midSupportScored, ...midResistanceScored],
    volumeBonus,
  )
  const minorResistanceScored = applyScores(
    minorResistanceRaw,
    lastPrice,
    trend1h,
    [...majorAll, ...midSupportScored, ...midResistanceScored],
    volumeBonus,
  )

  const majorSupportScored = applyScores(majorSupportRaw, lastPrice, trend1d, [])
  const majorResistanceScored = applyScores(majorResistanceRaw, lastPrice, trend1d, [])

  const majorSupport = pickBestZone(majorSupportScored, lastPrice, 'support')
  const majorResistance = pickBestZone(majorResistanceScored, lastPrice, 'resistance')
  const midSupport = pickBestZone(midSupportScored, lastPrice, 'support')
  const midResistance = pickBestZone(midResistanceScored, lastPrice, 'resistance')
  const minorSupport = pickBestZone(minorSupportScored, lastPrice, 'support')
  const minorResistance = pickBestZone(minorResistanceScored, lastPrice, 'resistance')

  const allZones = [
    ...majorSupportScored,
    ...majorResistanceScored,
    ...midSupportScored,
    ...midResistanceScored,
    ...minorSupportScored,
    ...minorResistanceScored,
  ]

  return {
    trend: { '1d': trend1d, '4h': trend4h, '1h': trend1h },
    majorSupport,
    majorResistance,
    midSupport,
    midResistance,
    minorSupport,
    minorResistance,
    nearbyZones: nearbyZones(allZones, lastPrice),
    swings: swings1h,
  }
}

export function zoneStrengthLabel(strength: number): 'Strong' | 'Moderate' | 'Weak' {
  if (strength >= 70) return 'Strong'
  if (strength >= 45) return 'Moderate'
  return 'Weak'
}

export function formatZoneRange(low: number, high: number): string {
  const fmt = (n: number) =>
    n >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : n.toFixed(2)
  if (Math.abs(low - high) / low < 0.002) return `$${fmt(low)}`
  return `$${fmt(low)} – $${fmt(high)}`
}

export function fvgOverlapsZone(fvgLow: number, fvgHigh: number, zone: SrZone | null): boolean {
  if (!zone) return false
  return fvgLow <= zone.high && fvgHigh >= zone.low
}
