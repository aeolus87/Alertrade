import type { FvgAnalysis } from './fvg.js'
import type { MtfMarketStructure, SrZone } from './market-zones.js'
import { zonesOverlap } from './market-zones.js'
import type { MarketSignals, MarketTrend } from './market.js'
import { volumeConfirmsEntry } from './volume.js'

export const SETUP_TYPES = [
  'near_1d_support',
  'near_1d_resistance',
  'open_fvg',
  'bull_near_support',
  'bear_near_resistance',
  'confluence',
  'demand_sniper',
  'falling_knife',
  'volume_confirmed',
  'rsi_bull_div',
  'rsi_bear_div',
] as const

export type SetupType = (typeof SETUP_TYPES)[number]
export type SetupMatchMode = 'and' | 'or'

export type SetupTag = {
  type: SetupType
  label: string
}

export const SETUP_LABELS: Record<SetupType, string> = {
  near_1d_support: 'Near 1D S',
  near_1d_resistance: 'Near 1D R',
  open_fvg: 'Open FVG',
  bull_near_support: 'Bull + S',
  bear_near_resistance: 'Bear + R',
  confluence: 'Confluence',
  demand_sniper: 'Demand Sniper',
  falling_knife: 'Falling Knife',
  volume_confirmed: 'Volume Confirmed',
  rsi_bull_div: 'Bull Divergence',
  rsi_bear_div: 'Bear Divergence',
}

const DEFAULT_NEAR_PCT = 1.5
const SNIPER_NEAR_PCT = 0.75

function pctDistance(price: number, level: number): number {
  return Math.abs((price - level) / level) * 100
}

function nearZone(zone: SrZone | null, price: number, pct = DEFAULT_NEAR_PCT): boolean {
  if (!zone) return false
  const inside = price >= zone.low && price <= zone.high
  if (inside) return true
  return Math.min(pctDistance(price, zone.low), pctDistance(price, zone.high)) <= pct
}

function hasConfluence(
  structure: MtfMarketStructure,
  price: number,
  pct = DEFAULT_NEAR_PCT,
): boolean {
  const pairs: [SrZone | null, SrZone | null][] = [
    [structure.minorSupport, structure.majorSupport],
    [structure.minorResistance, structure.majorResistance],
    [structure.midSupport, structure.majorSupport],
    [structure.midResistance, structure.majorResistance],
    [structure.midSupport, structure.minorSupport],
    [structure.midResistance, structure.minorResistance],
  ]

  for (const [a, b] of pairs) {
    if (!a || !b) continue
    if (!zonesOverlap(a, b)) continue
    if (nearZone(a, price, pct) || nearZone(b, price, pct)) return true
  }
  return false
}

function supportZones(structure: MtfMarketStructure): SrZone[] {
  return [structure.majorSupport, structure.midSupport, structure.minorSupport].filter(
    (z): z is SrZone => z !== null,
  )
}

function countNearbySupportZones(
  structure: MtfMarketStructure,
  price: number,
  pct: number,
): number {
  return supportZones(structure).filter((z) => nearZone(z, price, pct)).length
}

function hasBullishFvgAtDemand(fvgs: FvgAnalysis | undefined, price: number, pct: number): boolean {
  if (!fvgs) return false
  const pool = [...fvgs.actionable, ...fvgs.nearbyUnmitigated]
  return pool.some((f) => {
    if (f.direction !== 'bullish' || f.status !== 'unmitigated') return false
    const inside = price >= f.low && price <= f.high
    if (inside) return true
    return Math.min(pctDistance(price, f.low), pctDistance(price, f.high)) <= pct
  })
}

function isDemandSniper(
  structure: MtfMarketStructure,
  lastPrice: number,
  fvgs?: FvgAnalysis,
): boolean {
  if (structure.trend['1d'] === 'bearish') return false
  if (countNearbySupportZones(structure, lastPrice, SNIPER_NEAR_PCT) === 0) return false

  if (nearZone(structure.majorSupport, lastPrice, SNIPER_NEAR_PCT)) return true
  if (countNearbySupportZones(structure, lastPrice, SNIPER_NEAR_PCT) >= 2) return true

  const bullAligned = structure.trend['1d'] === 'bullish' && structure.trend['4h'] !== 'bearish'
  if (bullAligned && hasBullishFvgAtDemand(fvgs, lastPrice, SNIPER_NEAR_PCT)) return true

  return false
}

const SETUP_ENTRY_POINTS: Partial<Record<SetupType, number>> = {
  demand_sniper: 40,
  confluence: 25,
  bull_near_support: 20,
  bear_near_resistance: 20,
  near_1d_support: 12,
  near_1d_resistance: 12,
  open_fvg: 10,
}

export type EntryContext = MarketSignals & { trend4h?: MarketTrend }

function entryBias(types: Set<SetupType>): 'long' | 'short' {
  return types.has('bear_near_resistance') ? 'short' : 'long'
}

function baseEntryScore(
  confidence: number,
  types: Set<SetupType>,
  setupCount: number,
  trend: MarketTrend,
  context?: EntryContext,
): number {
  let score = 0
  for (const type of types) {
    score += SETUP_ENTRY_POINTS[type] ?? 0
  }

  if (setupCount >= 2) score += 5
  if (setupCount >= 3) score += 5

  if (trend === 'bullish' && (types.has('bull_near_support') || types.has('demand_sniper'))) {
    score += 5
  }
  if (trend === 'bearish' && types.has('bear_near_resistance')) {
    score += 5
  }

  if (context) {
    const bias = entryBias(types)
    if (context.volume && volumeConfirmsEntry(context.volume)) score += 8
    if (bias === 'long' && context.divergence?.bullish) score += 8
    if (bias === 'short' && context.divergence?.bearish) score += 8
  }

  score += confidence * 0.25
  return score
}

function vetoMultiplier(types: Set<SetupType>, trend: MarketTrend, context: EntryContext): number {
  let multiplier = 1
  const bias = entryBias(types)
  const opposes = (t?: MarketTrend) => (bias === 'long' ? t === 'bearish' : t === 'bullish')

  if (opposes(trend)) multiplier *= 0.6
  if (opposes(context.trend4h)) multiplier *= 0.75

  if (context.knife?.isFallingKnife && !context.knife.reversalConfirmed) {
    multiplier *= context.knife.severity === 'severe' ? 0.35 : 0.6
  }

  if (context.volume?.isDeadVolume) multiplier *= 0.8

  if (context.newsRisk === 'high') multiplier *= 0.6
  else if (context.newsRisk === 'elevated') multiplier *= 0.85

  return multiplier
}

export function computeEntryScore(
  confidence: number,
  setups: SetupTag[],
  trend: MarketTrend,
  context?: EntryContext,
): number {
  const types = new Set(setups.map((s) => s.type))
  const base = baseEntryScore(confidence, types, setups.length, trend, context)
  const scored = context ? base * vetoMultiplier(types, trend, context) : base
  return Math.max(0, Math.min(100, Math.round(scored)))
}

export function detectSetups(
  structure: MtfMarketStructure,
  lastPrice: number,
  fvgs?: FvgAnalysis,
  nearPct = DEFAULT_NEAR_PCT,
): SetupTag[] {
  const tags: SetupTag[] = []
  const add = (type: SetupType) => {
    if (!tags.some((t) => t.type === type)) {
      tags.push({ type, label: SETUP_LABELS[type] })
    }
  }

  if (nearZone(structure.majorSupport, lastPrice, nearPct)) add('near_1d_support')
  if (nearZone(structure.majorResistance, lastPrice, nearPct)) add('near_1d_resistance')

  const openFvg =
    fvgs?.actionable.some((f) => f.status === 'unmitigated') || fvgs?.nearbyUnmitigated.length
  if (openFvg) add('open_fvg')

  if (structure.trend['1d'] === 'bullish' && nearZone(structure.majorSupport, lastPrice, nearPct)) {
    add('bull_near_support')
  }
  if (
    structure.trend['1d'] === 'bearish' &&
    nearZone(structure.majorResistance, lastPrice, nearPct)
  ) {
    add('bear_near_resistance')
  }

  if (hasConfluence(structure, lastPrice, nearPct)) add('confluence')

  if (isDemandSniper(structure, lastPrice, fvgs)) add('demand_sniper')

  return tags
}

export function matchesSetupFilter(
  activeSetups: SetupType[],
  filterSetups: SetupType[],
  mode: SetupMatchMode = 'or',
): boolean {
  if (!filterSetups.length) return true
  if (!activeSetups.length) return false

  if (mode === 'or') {
    return filterSetups.some((f) => activeSetups.includes(f))
  }
  return filterSetups.every((f) => activeSetups.includes(f))
}

export function parseSetupFilter(raw: string | undefined): SetupType[] {
  if (!raw?.trim()) return []
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s): s is SetupType => (SETUP_TYPES as readonly string[]).includes(s))
}

export function trendLabel(trend: MarketTrend): string {
  if (trend === 'bullish') return 'Bullish'
  if (trend === 'bearish') return 'Bearish'
  return 'Ranging'
}
