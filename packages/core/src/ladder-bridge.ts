import type { Candle, MarketTrend } from './market.js'
import type { ChartInterval } from './chart-intervals.js'
import type { MtfMarketStructure, SrZone } from './market-zones.js'
import {
  distributeEntryPrices,
  ladderEntryPrices,
  entryWeights,
  type LadderEntryCount,
  type StrategyMode,
} from './ladder-sim.js'

export type LadderPrefill = {
  mode: StrategyMode
  rangeStart: number
  rangeEnd: number
  stopLoss: number
  takeProfit: number
}

/** When building the non-suggested direction, pass the suggested setup so SL/TP are not mirrored. */
export type LadderPrefillContext = {
  suggestedMode?: StrategyMode
  suggestedPrefill?: LadderPrefill
}

export type LadderBridgePayload = {
  symbol: string
  exchange: string
  /** TradingView advanced-chart symbol, e.g. MEXC:GRASSUSDT */
  tradingViewSymbol: string
  /** Chart interval when bridged from market detail */
  chartInterval: ChartInterval
  lastPrice: number
  changePct: number
  confidence: number
  trends: { '1d': MarketTrend; '4h': MarketTrend; '1h': MarketTrend }
  sparkline: number[]
  prefill: LadderPrefill
  applyFields: 'full' | 'range'
  conflictingSignals: boolean
  structureWarnings: string[]
  /** MTF zones saved from chart — used to re-prefill when toggling long/short */
  structure?: MtfMarketStructure
  /** Zone/trend suggested direction from chart (does not change when user toggles) */
  suggestedMode?: StrategyMode
  /** Left edge of ladder SL/TP bands — rejection or setup extreme on bridge interval */
  confirmationTimeMs?: number | null
}

/** Ladder span: entry 1 near price → last entry ~5.6% away (matches TV short tool). */
const FIRST_ENTRY_OFFSET_PCT = 0.002
const LAST_ENTRY_OFFSET_PCT = 0.056
/** SL must sit at least this far beyond the last entry. */
const SL_BEYOND_ENTRY_PCT = 0.021
const ZONE_NEAR_PCT = 1.5
const ZONE_MID_PCT = 4
const TIGHT_LADDER_MIN_SPAN_PCT = 0.003
const TIGHT_LADDER_MAX_SPAN_PCT = 0.008
const DEFAULT_LADDER_ENTRIES = 5 as LadderEntryCount
/** Price recently rejected from / approaching HTF level (e.g. ZEC at 657 after 700 rejection). */
const SETUP_CONTEXT_PCT = 10

type MtfTrends = { '1d': MarketTrend; '4h': MarketTrend; '1h'?: MarketTrend }

function collectZones(structure: MtfMarketStructure): SrZone[] {
  return [
    structure.majorSupport,
    structure.majorResistance,
    structure.midSupport,
    structure.midResistance,
    structure.minorSupport,
    structure.minorResistance,
  ].filter((z): z is SrZone => z !== null)
}

function distanceToZone(zone: SrZone, price: number): number {
  if (price >= zone.low && price <= zone.high) return 0
  if (price < zone.low) return zone.low - price
  return price - zone.high
}

function zoneDistancePct(zone: SrZone, price: number): number {
  return (distanceToZone(zone, price) / price) * 100
}

function isAtZone(zone: SrZone, price: number, nearPct = ZONE_NEAR_PCT): boolean {
  if (price >= zone.low && price <= zone.high) return true
  return zoneDistancePct(zone, price) <= nearPct
}

function zoneTimeframeWeight(zone: SrZone): number {
  return zone.timeframe === '1d' ? 3 : zone.timeframe === '4h' ? 2 : 1
}

/** Closest resistance price is sitting at or approaching (includes inside the zone). */
function resistanceContext(zones: SrZone[], price: number): SrZone | null {
  let best: SrZone | null = null
  let bestScore = -Infinity
  for (const zone of zones) {
    if (zone.kind !== 'resistance') continue
    const distPct = zoneDistancePct(zone, price)
    if (distPct > ZONE_MID_PCT) continue
    const score = zoneTimeframeWeight(zone) * 10 - distPct
    if (score > bestScore) {
      bestScore = score
      best = zone
    }
  }
  return best
}

/** Closest support price is sitting at or approaching (includes inside the zone). */
function supportContext(zones: SrZone[], price: number): SrZone | null {
  let best: SrZone | null = null
  let bestScore = -Infinity
  for (const zone of zones) {
    if (zone.kind !== 'support') continue
    const distPct = zoneDistancePct(zone, price)
    if (distPct > ZONE_MID_PCT) continue
    const score = zoneTimeframeWeight(zone) * 10 - distPct
    if (score > bestScore) {
      bestScore = score
      best = zone
    }
  }
  return best
}

/** Price at or below resistance — rejection / fade setup (entries above price). */
function belowResistance(
  zones: SrZone[],
  price: number,
): { zone: SrZone; distPct: number } | null {
  let best: { zone: SrZone; distPct: number } | null = null
  for (const zone of zones) {
    if (zone.kind !== 'resistance') continue
    if (price > zone.high * 1.005) continue
    const distPct =
      price >= zone.low ? zoneDistancePct(zone, price) : ((zone.low - price) / price) * 100
    if (distPct > SETUP_CONTEXT_PCT) continue
    if (!best || distPct < best.distPct) best = { zone, distPct }
  }
  return best
}

/** Price at or above support — bounce / long setup (entries below price). */
function aboveSupport(
  zones: SrZone[],
  price: number,
): { zone: SrZone; distPct: number } | null {
  let best: { zone: SrZone; distPct: number } | null = null
  for (const zone of zones) {
    if (zone.kind !== 'support') continue
    if (price < zone.low) continue
    const distPct =
      price <= zone.high ? zoneDistancePct(zone, price) : ((price - zone.high) / price) * 100
    if (distPct > SETUP_CONTEXT_PCT) continue
    if (!best || distPct < best.distPct) best = { zone, distPct }
  }
  return best
}

function trendsConflict(trends: MtfTrends): boolean {
  const t1d = trends['1d']
  const t4h = trends['4h']
  const t1h = trends['1h']
  if (t1d === 'ranging' || t4h === 'ranging') return true
  if (t1d !== t4h) return true
  if (t1h && t1h !== 'ranging' && t1h !== t1d) return true
  return false
}

export function suggestStrategyMode(
  trends: MtfTrends,
  structure?: MtfMarketStructure,
  lastPrice?: number,
): { mode: StrategyMode; conflictingSignals: boolean } {
  const conflictingSignals = trendsConflict(trends)
  const t1h = trends['1h'] ?? 'ranging'

  if (structure && lastPrice && lastPrice > 0) {
    const zones = collectZones(structure)
    const atResistance = resistanceContext(zones, lastPrice)
    const atSupport = supportContext(zones, lastPrice)

    // Zone position beats trend: fade resistance, buy support
    if (atResistance && atSupport) {
      const resDist = zoneDistancePct(atResistance, lastPrice)
      const supDist = zoneDistancePct(atSupport, lastPrice)
      if (resDist <= supDist) {
        return { mode: 'short', conflictingSignals }
      }
      return { mode: 'long', conflictingSignals }
    }
    if (atResistance) {
      return { mode: 'short', conflictingSignals }
    }
    if (atSupport) {
      return { mode: 'long', conflictingSignals }
    }

    // Rejection from resistance / bounce from support (wider context, e.g. ZEC @ 657 after 700 reject)
    const rejected = belowResistance(zones, lastPrice)
    const bounced = aboveSupport(zones, lastPrice)

    if (rejected && bounced) {
      if (rejected.distPct < bounced.distPct * 0.75) {
        return { mode: 'short', conflictingSignals }
      }
      if (bounced.distPct < rejected.distPct * 0.75) {
        return { mode: 'long', conflictingSignals }
      }
    } else if (rejected) {
      return { mode: 'short', conflictingSignals }
    } else if (bounced) {
      return { mode: 'long', conflictingSignals }
    }

    // Between zones — whichever HTF level is closer
    const resistances = zones.filter((z) => z.kind === 'resistance')
    const supports = zones.filter((z) => z.kind === 'support')
    let nearestRes: SrZone | null = null
    let nearestResDist = Infinity
    for (const z of resistances) {
      const d = zoneDistancePct(z, lastPrice)
      if (d < nearestResDist) {
        nearestResDist = d
        nearestRes = z
      }
    }
    let nearestSup: SrZone | null = null
    let nearestSupDist = Infinity
    for (const z of supports) {
      const d = zoneDistancePct(z, lastPrice)
      if (d < nearestSupDist) {
        nearestSupDist = d
        nearestSup = z
      }
    }
    if (nearestRes && nearestSup && nearestResDist <= SETUP_CONTEXT_PCT && nearestSupDist <= SETUP_CONTEXT_PCT) {
      if (nearestResDist < nearestSupDist * 0.85) {
        return { mode: 'short', conflictingSignals }
      }
      if (nearestSupDist < nearestResDist * 0.85) {
        return { mode: 'long', conflictingSignals }
      }
    }
  }

  const t1d = trends['1d']
  const t4h = trends['4h']

  // 1H structure matters when HTF is mixed or ranging (don't long into bearish 1H)
  if (t1h === 'bearish') {
    return { mode: 'short', conflictingSignals: true }
  }
  if (t1h === 'bullish' && t1d === 'bearish') {
    return { mode: 'long', conflictingSignals: true }
  }

  if (t1d === 'bearish' && t4h === 'bearish') {
    return { mode: 'short', conflictingSignals: false }
  }
  if (t1d === 'bullish' && t4h === 'bullish') {
    return { mode: 'long', conflictingSignals: false }
  }
  if (t1d === 'ranging' || t4h === 'ranging') {
    if (t1h === 'bullish') return { mode: 'long', conflictingSignals: true }
    return { mode: 'long', conflictingSignals: true }
  }
  return { mode: 'long', conflictingSignals: true }
}

/** Tight entry band anchored at current price — TradingView short/long tool style. */
export function buildEntryRange(
  lastPrice: number,
  mode: StrategyMode,
): { rangeStart: number; rangeEnd: number } {
  if (mode === 'short') {
    const rangeStart = lastPrice * (1 + FIRST_ENTRY_OFFSET_PCT)
    const rangeEnd = lastPrice * (1 + LAST_ENTRY_OFFSET_PCT)
    return { rangeStart, rangeEnd }
  }

  const rangeEnd = lastPrice * (1 - FIRST_ENTRY_OFFSET_PCT)
  const rangeStart = lastPrice * (1 - LAST_ENTRY_OFFSET_PCT)
  return { rangeStart, rangeEnd }
}


function weightedAvgEntry(
  rangeStart: number,
  rangeEnd: number,
  mode: StrategyMode,
  count: LadderEntryCount = DEFAULT_LADDER_ENTRIES,
): number {
  const prices = ladderEntryPrices(mode, rangeStart, rangeEnd, count)
  const weights = entryWeights(count)
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0)
  return prices.reduce((sum, price, index) => sum + price * weights[index], 0) / totalWeight
}

function tightenLadderSpan(
  rangeStart: number,
  rangeEnd: number,
  anchorPrice: number,
  mode: StrategyMode,
): { rangeStart: number; rangeEnd: number } {
  const lo = Math.min(rangeStart, rangeEnd)
  const hi = Math.max(rangeStart, rangeEnd)
  const minSpan = anchorPrice * TIGHT_LADDER_MIN_SPAN_PCT
  const maxSpan = anchorPrice * TIGHT_LADDER_MAX_SPAN_PCT
  const span = hi - lo

  if (span < minSpan) {
    if (mode === 'long') {
      return { rangeStart: hi - minSpan, rangeEnd: hi }
    }
    return { rangeStart: lo, rangeEnd: lo + minSpan }
  }

  if (span > maxSpan) {
    if (mode === 'long') {
      return { rangeStart: hi - maxSpan, rangeEnd: hi }
    }
    return { rangeStart: lo, rangeEnd: lo + maxSpan }
  }

  return { rangeStart: lo, rangeEnd: hi }
}

function minPositivePrice(lastPrice: number): number {
  return Math.max(lastPrice * 1e-8, 1e-12)
}

function enforceMinRiskReward(
  mode: StrategyMode,
  rangeStart: number,
  rangeEnd: number,
  stopLoss: number,
  takeProfit: number,
  minRR = 1,
  lastPrice = rangeEnd,
): number {
  const avgEntry = weightedAvgEntry(rangeStart, rangeEnd, mode)
  const risk = mode === 'short' ? stopLoss - avgEntry : avgEntry - stopLoss
  if (risk <= 0) return takeProfit

  if (mode === 'short') {
    const floor = avgEntry - risk * minRR
    const eps = minPositivePrice(lastPrice)
    if (floor <= eps || floor >= rangeStart) return takeProfit
    return takeProfit <= floor ? takeProfit : floor
  }
  const floor = avgEntry + risk * minRR
  if (floor <= rangeEnd) return takeProfit
  return takeProfit >= floor ? takeProfit : floor
}

function sanitizePrefill(prefill: LadderPrefill, lastPrice: number): LadderPrefill {
  const eps = minPositivePrice(lastPrice)
  const lo = Math.min(prefill.rangeStart, prefill.rangeEnd)
  const hi = Math.max(prefill.rangeStart, prefill.rangeEnd)

  if (prefill.mode === 'long') {
    const stopLoss = Math.max(
      eps,
      Math.min(prefill.stopLoss, lo * (1 - SL_BEYOND_ENTRY_PCT)),
    )
    let takeProfit = Math.max(prefill.takeProfit, hi * 1.001)
    if (takeProfit <= hi) takeProfit = hi * 1.03
    return { ...prefill, rangeStart: lo, rangeEnd: hi, stopLoss, takeProfit }
  }

  const stopLoss = Math.max(hi * (1 + SL_BEYOND_ENTRY_PCT), prefill.stopLoss)
  let takeProfit = Math.max(eps, Math.min(prefill.takeProfit, lo * 0.999))
  if (takeProfit >= lo) takeProfit = lo * 0.97
  if (takeProfit <= eps) takeProfit = lo * 0.5
  return { ...prefill, rangeStart: lo, rangeEnd: hi, stopLoss, takeProfit }
}

function nearestSupportStrictlyBelow(zones: SrZone[], price: number): SrZone | null {
  const below = zones.filter((z) => z.kind === 'support' && z.high < price * 0.998)
  if (!below.length) return null
  return below.sort((a, b) => b.mid - a.mid)[0]
}

/**
 * Anchor entry ladder to the active scenario — fade at resistance, bounce fade from
 * support toward resistance, or default % band when no nearby zone context.
 */
function buildScenarioEntryRange(
  zones: SrZone[],
  lastPrice: number,
  mode: StrategyMode,
): { rangeStart: number; rangeEnd: number } {
  const fallback = buildEntryRange(lastPrice, mode)

  if (mode === 'short') {
    const res =
      resistanceContext(zones, lastPrice) ?? nearestResistanceAbove(zones, lastPrice)
    const atRes = res !== null && isAtZone(res, lastPrice)
    const atSup = supportContext(zones, lastPrice)

    if (atRes && res) {
      const rangeStart = Math.max(lastPrice * (1 + FIRST_ENTRY_OFFSET_PCT), res.low * 1.002)
      let zoneHigh = res.high
      if (res.high - res.low < lastPrice * 0.001) {
        zoneHigh = res.high * 1.002
      }
      const rangeEnd = Math.max(
        lastPrice * (1 + FIRST_ENTRY_OFFSET_PCT),
        Math.min(lastPrice * (1 + TIGHT_LADDER_MAX_SPAN_PCT), zoneHigh * 1.002),
      )
      const tightened = tightenLadderSpan(rangeStart, rangeEnd, lastPrice, 'short')
      if (tightened.rangeEnd > tightened.rangeStart * 1.001) {
        return tightened
      }
    }

    if (atSup && res && res.low > lastPrice) {
      const rangeStart = lastPrice * (1 + FIRST_ENTRY_OFFSET_PCT)
      const towardRes = lastPrice + (res.low - lastPrice) * 0.82
      const rangeEnd = Math.min(
        towardRes,
        lastPrice * (1 + LAST_ENTRY_OFFSET_PCT),
        res.low * 0.999,
      )
      if (rangeEnd > rangeStart * 1.005) {
        return { rangeStart, rangeEnd }
      }
    }

    return fallback
  }

  const sup = supportContext(zones, lastPrice) ?? nearestSupportBelow(zones, lastPrice)
  const res = resistanceContext(zones, lastPrice)
  const atRes = res !== null && isAtZone(res, lastPrice)

  if (sup && isAtZone(sup, lastPrice)) {
    const zoneLow = sup.low * 0.998
    const rangeEnd = Math.min(lastPrice * (1 - FIRST_ENTRY_OFFSET_PCT), sup.high * 0.998)
    const rangeStart = Math.max(zoneLow, rangeEnd * (1 - TIGHT_LADDER_MAX_SPAN_PCT))
    const tightened = tightenLadderSpan(rangeStart, rangeEnd, lastPrice, 'long')
    if (tightened.rangeEnd > tightened.rangeStart * 1.001 && tightened.rangeStart < lastPrice) {
      return tightened
    }
  }

  if (atRes && sup && sup.high < lastPrice) {
    const rangeEnd = lastPrice * (1 - FIRST_ENTRY_OFFSET_PCT)
    const towardSup = lastPrice - (lastPrice - sup.high) * 0.82
    const rangeStart = Math.max(
      towardSup,
      lastPrice * (1 - LAST_ENTRY_OFFSET_PCT),
      sup.low * 1.002,
    )
    if (rangeEnd > rangeStart * 1.005 && rangeStart < lastPrice) {
      return { rangeStart, rangeEnd }
    }
  }

  return fallback
}

function resolveShortTakeProfit(
  zones: SrZone[],
  lastPrice: number,
  rangeStart: number,
  rangeEnd: number,
  stopLoss: number,
  trends?: MtfTrends,
): number {
  const supCtx = supportContext(zones, lastPrice)
  const onSupport = supCtx && isAtZone(supCtx, lastPrice) ? supCtx : null
  let tp: number

  if (onSupport) {
    tp =
      lastPrice <= onSupport.mid
        ? onSupport.low * 0.998
        : onSupport.mid * 0.998

    if (lastPrice <= onSupport.low * 1.025) {
      const lower = nearestSupportStrictlyBelow(zones, onSupport.low)
      tp = lower ? lower.mid * 0.998 : onSupport.low * 0.995
    }
  } else {
    const support = bestSupportTarget(zones, lastPrice, trends) ?? nearestSupportBelow(zones, lastPrice)
    tp = support ? support.mid * 0.998 : rangeStart * 0.85
  }

  tp = enforceMinRiskReward('short', rangeStart, rangeEnd, stopLoss, tp, 1, lastPrice)
  if (tp >= rangeStart) tp = rangeStart * 0.97
  return tp
}

function resolveLongTakeProfit(
  zones: SrZone[],
  lastPrice: number,
  rangeStart: number,
  rangeEnd: number,
  stopLoss: number,
  trends?: MtfTrends,
): number {
  const supCtx = supportContext(zones, lastPrice)
  const resCtx = resistanceContext(zones, lastPrice)
  const onResistance =
    resCtx && isAtZone(resCtx, lastPrice) && !(supCtx && isAtZone(supCtx, lastPrice))
      ? resCtx
      : null
  let tp: number

  if (onResistance) {
    tp =
      lastPrice >= onResistance.mid
        ? onResistance.high * 1.002
        : onResistance.mid * 1.002

    if (lastPrice >= onResistance.high * 0.975) {
      const higher = zones
        .filter((z) => z.kind === 'resistance' && z.low > onResistance.high)
        .sort((a, b) => {
          const preferHtf =
            trends != null && (trends['1d'] === 'bullish' || trends['4h'] === 'bullish')
          if (preferHtf) {
            const weightDiff = zoneTimeframeWeight(b) - zoneTimeframeWeight(a)
            if (weightDiff !== 0) return weightDiff
          }
          return a.mid - b.mid
        })[0]
      tp = higher ? higher.mid * 1.002 : onResistance.high * 1.005
    }
  } else {
    const resistance =
      bestResistanceTarget(zones, lastPrice, trends) ?? nearestResistanceAbove(zones, lastPrice)
    tp = resistance ? resistance.mid * 1.002 : rangeEnd * 1.15
  }

  tp = enforceMinRiskReward('long', rangeStart, rangeEnd, stopLoss, tp, 1, lastPrice)
  if (tp <= rangeEnd) tp = rangeEnd * 1.03
  return tp
}

export function stopLossFromEntries(
  mode: StrategyMode,
  rangeStart: number,
  rangeEnd: number,
): number {
  if (mode === 'short') {
    return rangeEnd * (1 + SL_BEYOND_ENTRY_PCT)
  }
  return rangeStart * (1 - SL_BEYOND_ENTRY_PCT)
}

export function ensureLongStopBelowEntries(rangeStart: number, stopLoss: number): number {
  return Math.min(stopLoss, rangeStart * (1 - SL_BEYOND_ENTRY_PCT))
}

export function ensureShortStopAboveEntries(rangeEnd: number, stopLoss: number): number {
  return Math.max(stopLoss, rangeEnd * (1 + SL_BEYOND_ENTRY_PCT))
}

function nearestSupportBelow(zones: SrZone[], price: number): SrZone | null {
  const below = zones.filter((z) => z.kind === 'support' && z.mid < price)
  if (!below.length) return null
  return below.sort((a, b) => b.mid - a.mid)[0]
}

function nearestResistanceAbove(zones: SrZone[], price: number): SrZone | null {
  const above = zones.filter((z) => z.kind === 'resistance' && z.mid > price)
  if (!above.length) return null
  return above.sort((a, b) => a.mid - b.mid)[0]
}

function bestResistanceTarget(
  zones: SrZone[],
  price: number,
  trends?: MtfTrends,
): SrZone | null {
  const above = zones.filter((z) => z.kind === 'resistance' && z.mid > price)
  if (!above.length) return null

  const preferHtf = trends != null && (trends['1d'] === 'bullish' || trends['4h'] === 'bullish')

  return above.sort((a, b) => {
    if (preferHtf) {
      const weightDiff = zoneTimeframeWeight(b) - zoneTimeframeWeight(a)
      if (weightDiff !== 0) return weightDiff
    }
    return a.mid - b.mid
  })[0]
}

function bestSupportTarget(
  zones: SrZone[],
  price: number,
  trends?: MtfTrends,
): SrZone | null {
  const below = zones.filter((z) => z.kind === 'support' && z.mid < price)
  if (!below.length) return null

  const preferHtf = trends != null && (trends['1d'] === 'bearish' || trends['4h'] === 'bearish')

  return below.sort((a, b) => {
    if (preferHtf) {
      const weightDiff = zoneTimeframeWeight(b) - zoneTimeframeWeight(a)
      if (weightDiff !== 0) return weightDiff
    }
    return b.mid - a.mid
  })[0]
}

/** Alternate setup must not reuse suggested TP as its SL (and vice versa) — target outer zones. */
const ALTERNATE_MIN_SEP_PCT = 0.012

function decoupleAlternateLevels(
  mode: StrategyMode,
  prefill: LadderPrefill,
  suggested: LadderPrefill,
  zones: SrZone[],
  lastPrice: number,
): { stopLoss: number; takeProfit: number } {
  let { stopLoss, takeProfit } = prefill

  if (mode === 'short') {
    const minSl = suggested.takeProfit * (1 + ALTERNATE_MIN_SEP_PCT)
    if (stopLoss <= minSl) {
      const outer = zones
        .filter((z) => z.kind === 'resistance' && z.low > suggested.takeProfit)
        .sort((a, b) => a.mid - b.mid)[0]
      stopLoss = outer ? outer.high * 1.005 : minSl
    }

    const maxTp = suggested.stopLoss * (1 - ALTERNATE_MIN_SEP_PCT)
    if (takeProfit >= maxTp) {
      const outer = nearestSupportStrictlyBelow(zones, suggested.stopLoss)
      takeProfit = outer ? outer.mid * 0.998 : suggested.stopLoss * 0.92
    }
  } else {
    const maxSl = suggested.takeProfit * (1 - ALTERNATE_MIN_SEP_PCT)
    if (stopLoss >= maxSl) {
      const outer = zones
        .filter((z) => z.kind === 'support' && z.high < suggested.takeProfit)
        .sort((a, b) => b.mid - a.mid)[0]
      const zoneSl = outer ? outer.low * 0.995 : maxSl
      stopLoss = Math.max(minPositivePrice(lastPrice), zoneSl, maxSl)
    }

    const minTp = suggested.stopLoss * (1 + ALTERNATE_MIN_SEP_PCT)
    if (takeProfit <= minTp) {
      const outer = zones
        .filter((z) => z.kind === 'resistance' && z.low > suggested.stopLoss)
        .sort((a, b) => a.mid - b.mid)[0]
      takeProfit = outer ? outer.mid * 1.002 : suggested.stopLoss * 1.08
    }
  }

  const avgEntry = weightedAvgEntry(prefill.rangeStart, prefill.rangeEnd, mode)
  if (mode === 'short') {
    stopLoss = Math.max(stopLoss, avgEntry * 1.001)
  } else {
    stopLoss = Math.min(stopLoss, avgEntry * 0.999)
  }

  takeProfit = enforceMinRiskReward(
    mode,
    prefill.rangeStart,
    prefill.rangeEnd,
    stopLoss,
    takeProfit,
    1,
    lastPrice,
  )

  if (mode === 'short' && takeProfit >= prefill.rangeStart) {
    takeProfit = prefill.rangeStart * 0.97
  }
  if (mode === 'long' && takeProfit <= prefill.rangeEnd) {
    takeProfit = prefill.rangeEnd * 1.03
  }

  return { stopLoss, takeProfit }
}

export function buildLadderPrefillForMode(
  structure: MtfMarketStructure,
  lastPrice: number,
  mode: StrategyMode,
  context?: LadderPrefillContext,
): { prefill: LadderPrefill; structureWarnings: string[] } {
  const zones = collectZones(structure)
  const { rangeStart, rangeEnd } = buildScenarioEntryRange(zones, lastPrice, mode)
  const support = nearestSupportBelow(zones, lastPrice)
  const resistance = nearestResistanceAbove(zones, lastPrice)
  const resCtx = resistanceContext(zones, lastPrice)
  const supCtx = supportContext(zones, lastPrice)

  const structureWarnings: string[] = []
  const bufferSl = stopLossFromEntries(mode, rangeStart, rangeEnd)
  let stopLoss = bufferSl
  let takeProfit: number

  if (mode === 'long') {
    if (resCtx && isAtZone(resCtx, lastPrice)) {
      structureWarnings.push(
        'Pullback long — entries scale toward support below; TP targets next resistance.',
      )
    } else if (supCtx && isAtZone(supCtx, lastPrice)) {
      structureWarnings.push(
        'Long at support — entries fill on dip; TP targets nearest resistance above.',
      )
    }
    if (supCtx && isAtZone(supCtx, lastPrice)) {
      stopLoss = ensureLongStopBelowEntries(
        rangeStart,
        Math.min(supCtx.low * 0.995, bufferSl),
      )
    } else {
      const zoneSl = supCtx ? supCtx.low * 0.995 : support ? support.low * 0.995 : null
      if (zoneSl !== null && zoneSl < bufferSl) {
        stopLoss = zoneSl
      }
      stopLoss = ensureLongStopBelowEntries(rangeStart, stopLoss)
    }
    takeProfit = resolveLongTakeProfit(
      zones,
      lastPrice,
      rangeStart,
      rangeEnd,
      stopLoss,
      structure.trend,
    )
  } else {
    if (supCtx && isAtZone(supCtx, lastPrice)) {
      structureWarnings.push(
        'Short fade from support — entries scale toward resistance on bounce; TP targets support shelf.',
      )
    } else if (resCtx && isAtZone(resCtx, lastPrice)) {
      structureWarnings.push(
        'Short at resistance — entries ladder into rejection zone; TP targets support below.',
      )
    }
    if (resCtx && isAtZone(resCtx, lastPrice)) {
      stopLoss = ensureShortStopAboveEntries(
        rangeEnd,
        Math.max(resCtx.high * 1.005, bufferSl),
      )
    } else {
      const slZone = resCtx ?? resistance
      const zoneSl = slZone ? slZone.high * 1.005 : null
      if (zoneSl !== null && zoneSl > bufferSl) {
        stopLoss = zoneSl
      }
      stopLoss = ensureShortStopAboveEntries(rangeEnd, stopLoss)
    }
    takeProfit = resolveShortTakeProfit(
      zones,
      lastPrice,
      rangeStart,
      rangeEnd,
      stopLoss,
      structure.trend,
    )
  }

  let prefill: LadderPrefill = { mode, rangeStart, rangeEnd, stopLoss, takeProfit }

  const isAlternate =
    context?.suggestedMode != null &&
    context.suggestedMode !== mode &&
    context.suggestedPrefill != null

  if (isAlternate) {
    const decoupled = decoupleAlternateLevels(mode, prefill, context.suggestedPrefill!, zones, lastPrice)
    prefill = { ...prefill, ...decoupled }
    structureWarnings.push(
      'Alternate setup uses outer zone targets — not mirrored from the suggested trade.',
    )
  }

  if (mode === 'long') {
    prefill = { ...prefill, stopLoss: ensureLongStopBelowEntries(prefill.rangeStart, prefill.stopLoss) }
  } else {
    prefill = { ...prefill, stopLoss: ensureShortStopAboveEntries(prefill.rangeEnd, prefill.stopLoss) }
  }

  prefill = sanitizePrefill(prefill, lastPrice)

  return { prefill, structureWarnings }
}

export function buildLadderPrefill(
  structure: MtfMarketStructure,
  lastPrice: number,
): { prefill: LadderPrefill; conflictingSignals: boolean; structureWarnings: string[] } {
  const { mode, conflictingSignals } = suggestStrategyMode(structure.trend, structure, lastPrice)
  const { prefill, structureWarnings } = buildLadderPrefillForMode(structure, lastPrice, mode)

  if (conflictingSignals) {
    structureWarnings.unshift('1D and 4H trends conflict — verify direction manually.')
  }

  const zones = collectZones(structure)
  if (belowResistance(zones, lastPrice) && prefill.mode === 'short') {
    structureWarnings.push(
      'Price below recent resistance — short ladder waits for pullback into entries above price.',
    )
  }
  if (aboveSupport(zones, lastPrice) && prefill.mode === 'long') {
    structureWarnings.push(
      'Price at/near support — long ladder waits for dip into entries below price.',
    )
  }

  return { prefill, conflictingSignals, structureWarnings }
}

function pctDistance(a: number, b: number): number {
  return (Math.abs(a - b) / b) * 100
}

export function computeLadderWarnings(
  mode: StrategyMode,
  lastPrice: number,
  rangeStart: number,
  rangeEnd: number,
  stopLoss: number,
  trends: { '1d': MarketTrend; '4h': MarketTrend; '1h': MarketTrend },
): string[] {
  const warnings: string[] = []
  const rangeLo = Math.min(rangeStart, rangeEnd)
  const rangeHi = Math.max(rangeStart, rangeEnd)
  const rangeMid = (rangeLo + rangeHi) / 2

  if (pctDistance(rangeMid, lastPrice) > 5) {
    warnings.push('Entry range center is more than 5% from current price.')
  }

  const rangeWidthPct = ((rangeHi - rangeLo) / lastPrice) * 100
  if (rangeWidthPct > LAST_ENTRY_OFFSET_PCT * 100 + 1) {
    warnings.push('Entry range span is wider than expected ladder band.')
  }

  const extremeEntry = mode === 'short' ? rangeHi : rangeLo
  const slGapPct = pctDistance(stopLoss, extremeEntry)
  if (slGapPct < SL_BEYOND_ENTRY_PCT * 100) {
    warnings.push('Stop loss is too close to the last entry (<2.5%).')
  }

  const slDist = pctDistance(stopLoss, lastPrice)
  if (slDist < 0.5) {
    warnings.push('Stop loss is very close to current price (<0.5%).')
  }

  const trendForMode =
    mode === 'long'
      ? trends['1d'] === 'bullish' || trends['4h'] === 'bullish'
      : trends['1d'] === 'bearish' || trends['4h'] === 'bearish'

  if (!trendForMode && trends['1d'] !== 'ranging') {
    warnings.push(`Trade direction may be against 1D/4H trend (${mode}).`)
  }

  if (mode === 'long' && rangeEnd >= lastPrice * (1 - FIRST_ENTRY_OFFSET_PCT * 0.5)) {
    warnings.push('Long entries should fill below current price — wait for pullback.')
  }
  if (mode === 'short' && rangeStart <= lastPrice * (1 + FIRST_ENTRY_OFFSET_PCT * 0.5)) {
    warnings.push('Short entries should fill above current price — wait for bounce.')
  }

  return warnings
}

function zoneForConfirmation(
  zones: SrZone[],
  mode: StrategyMode,
  lastPrice: number,
): SrZone | null {
  if (mode === 'short') {
    return (
      belowResistance(zones, lastPrice)?.zone ??
      resistanceContext(zones, lastPrice) ??
      null
    )
  }
  return (
    aboveSupport(zones, lastPrice)?.zone ?? supportContext(zones, lastPrice) ?? null
  )
}

/** Max bars to scan for a fresh rejection / setup extreme (not ancient zone touches). */
export const LADDER_CONFIRMATION_LOOKBACK = 30

function recentSetupExtremeTime(
  candles: Candle[],
  mode: StrategyMode,
  lookback = LADDER_CONFIRMATION_LOOKBACK,
): number {
  const start = Math.max(0, candles.length - lookback)
  let idx = start
  if (mode === 'short') {
    let bestHigh = -Infinity
    for (let i = start; i < candles.length; i++) {
      if (candles[i].high > bestHigh) {
        bestHigh = candles[i].high
        idx = i
      }
    }
  } else {
    let bestLow = Infinity
    for (let i = start; i < candles.length; i++) {
      if (candles[i].low < bestLow) {
        bestLow = candles[i].low
        idx = i
      }
    }
  }
  return candles[idx].openTime
}

/**
 * Open time (ms) of the candle that confirmed the setup — rejection at resistance (short)
 * or bounce at support (long). Falls back to the recent swing extreme (pump high / dip low).
 */
export function findLadderConfirmationTime(
  candles: Candle[],
  mode: StrategyMode,
  structure: MtfMarketStructure,
  lastPrice: number,
): number | null {
  if (!candles.length) return null

  const start = Math.max(0, candles.length - LADDER_CONFIRMATION_LOOKBACK)
  const zone = zoneForConfirmation(collectZones(structure), mode, lastPrice)

  if (zone) {
    if (mode === 'short') {
      for (let i = candles.length - 1; i >= start; i--) {
        const c = candles[i]
        if (c.high >= zone.low && c.close < zone.low) return c.openTime
      }
      for (let i = candles.length - 1; i >= start; i--) {
        const c = candles[i]
        if (c.high >= zone.mid && c.close < zone.mid) return c.openTime
      }
    } else {
      for (let i = candles.length - 1; i >= start; i--) {
        const c = candles[i]
        if (c.low <= zone.high && c.close > zone.high) return c.openTime
      }
      for (let i = candles.length - 1; i >= start; i--) {
        const c = candles[i]
        if (c.low <= zone.mid && c.close > zone.mid) return c.openTime
      }
    }
  }

  return recentSetupExtremeTime(candles, mode, LADDER_CONFIRMATION_LOOKBACK)
}

export function isTradeWithTrend(mode: StrategyMode, trend: MarketTrend): boolean | null {
  if (trend === 'ranging') return null
  return mode === 'long' ? trend === 'bullish' : trend === 'bearish'
}

/** On 1H, counter-trend momentum helps price reach ladder entries before the HTF move. */
export function helpsFillLadderEntries(mode: StrategyMode, trend: MarketTrend): boolean {
  if (trend === 'ranging') return false
  return mode === 'short' ? trend === 'bullish' : trend === 'bearish'
}
