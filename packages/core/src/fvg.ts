import type { Candle, MarketAlert, MarketTrend } from './market.js'
import { formatZoneRange, fvgOverlapsZone, type SrZone } from './market-zones.js'
import { isChartInterval, type ChartInterval } from './chart-intervals.js'

export type FvgTimeframe = ChartInterval
export type FvgDirection = 'bullish' | 'bearish'
export type FvgStatus = 'unmitigated' | 'mitigated'

export type FairValueGap = {
  low: number
  high: number
  mid: number
  direction: FvgDirection
  timeframe: FvgTimeframe
  formedAt: number
  status: FvgStatus
  mitigatedAt?: number
  ageBars: number
  confluenceScore?: number
}

export type FvgAnalysisOptions = {
  trend1d?: MarketTrend
  trend1h?: MarketTrend
  zones?: SrZone[]
  requireDisplacement?: boolean
  requireTrendAlignment?: boolean
  mitigationMode?: FvgMitigationMode
}

export type FvgMitigationMode = 'wick' | 'ce50'

export type FvgAnalysis = {
  all: FairValueGap[]
  nearbyUnmitigated: FairValueGap[]
  /** Best 1–3 unmitigated gaps (nearest bull + bear, actionable only) */
  actionable: FairValueGap[]
  htf: { '1h': FairValueGap[]; '4h': FairValueGap[] }
}

const MIN_GAP_PCT = 0.08
const NEARBY_PCT = 1.5
const MAX_NEARBY = 4
const MAX_DISPLAY = 3
const DISPLACEMENT_MULT = 1.2

function bodySize(c: Candle): number {
  return Math.abs(c.close - c.open)
}

function avgBody(candles: Candle[], endIdx: number, lookback = 20): number {
  const start = Math.max(0, endIdx - lookback)
  const slice = candles.slice(start, endIdx)
  if (!slice.length) return 0
  return slice.reduce((sum, c) => sum + bodySize(c), 0) / slice.length
}

function isTrendAligned(fvg: FairValueGap, trend1d?: MarketTrend, trend1h?: MarketTrend): boolean {
  if (!trend1d && !trend1h) return true
  const trends = [trend1d, trend1h].filter((t): t is MarketTrend => t !== undefined && t !== 'ranging')
  if (!trends.length) return true
  if (fvg.direction === 'bullish') return trends.some((t) => t === 'bullish')
  return trends.some((t) => t === 'bearish')
}

function scoreFvgConfluence(fvg: FairValueGap, zones: SrZone[]): number {
  let score = 0
  for (const zone of zones) {
    if (fvgOverlapsZone(fvg.low, fvg.high, zone)) {
      score += zone.timeframe === '1d' ? 30 : zone.timeframe === '4h' ? 20 : 10
    }
  }
  return Math.min(50, score)
}

function gapTouchesCandle(c: Candle, low: number, high: number): boolean {
  return c.low <= high && c.high >= low
}

export function isFvgMitigated(
  low: number,
  high: number,
  mid: number,
  candle: Candle,
  mode: FvgMitigationMode,
): boolean {
  if (mode === 'ce50') return candle.low <= mid && candle.high >= mid
  return gapTouchesCandle(candle, low, high)
}

export function recomputeFvgMitigation(
  fvgs: FairValueGap[],
  candles: Candle[],
  mode: FvgMitigationMode,
): FairValueGap[] {
  if (mode === 'wick') return fvgs
  return fvgs.map((fvg) => {
    let status: FvgStatus = 'unmitigated'
    let mitigatedAt: number | undefined
    const startIdx = candles.findIndex((c) => c.openTime >= fvg.formedAt)
    for (let j = Math.max(startIdx + 1, 0); j < candles.length; j++) {
      if (isFvgMitigated(fvg.low, fvg.high, fvg.mid, candles[j], mode)) {
        status = 'mitigated'
        mitigatedAt = candles[j].openTime
        break
      }
    }
    return { ...fvg, status, mitigatedAt }
  })
}

function pctDistance(price: number, level: number): number {
  return Math.abs((price - level) / level) * 100
}

function gapSizePct(fvg: FairValueGap): number {
  return ((fvg.high - fvg.low) / fvg.mid) * 100
}

function fvgsOverlap(a: FairValueGap, b: FairValueGap): boolean {
  return a.low <= b.high && a.high >= b.low
}

function isChartTimeframe(interval: string): interval is FvgTimeframe {
  return isChartInterval(interval)
}

export function dedupeFvgs(fvgs: FairValueGap[]): FairValueGap[] {
  const sorted = [...fvgs].sort((a, b) => b.formedAt - a.formedAt)
  const kept: FairValueGap[] = []

  for (const fvg of sorted) {
    const overlap = kept.find(
      (k) => k.direction === fvg.direction && fvgsOverlap(k, fvg),
    )
    if (!overlap) {
      kept.push(fvg)
      continue
    }
    if (gapSizePct(fvg) > gapSizePct(overlap)) {
      kept[kept.indexOf(overlap)] = fvg
    }
  }

  return kept
}

/** Gaps price can still interact with — not ones already left behind */
export function isActionableFvg(
  fvg: FairValueGap,
  price: number,
  unmitigatedOnly: boolean,
): boolean {
  if (unmitigatedOnly && fvg.status !== 'unmitigated') return false

  const inside = price >= fvg.low && price <= fvg.high
  if (inside) return true

  if (fvg.status === 'mitigated') {
    return pctDistance(price, fvg.mid) <= NEARBY_PCT
  }

  // Bullish gap below price = potential retrace support
  if (fvg.direction === 'bullish' && fvg.high <= price) return true
  // Bearish gap above price = potential bounce resistance
  if (fvg.direction === 'bearish' && fvg.low >= price) return true

  return false
}

export function findFvgs(
  candles: Candle[],
  timeframe: FvgTimeframe,
  requireDisplacement = true,
  mitigationMode: FvgMitigationMode = 'wick',
): FairValueGap[] {
  if (candles.length < 3) return []

  const fvgs: FairValueGap[] = []

  for (let i = 1; i < candles.length - 1; i++) {
    const prev = candles[i - 1]
    const next = candles[i + 1]
    const middle = candles[i]

    if (requireDisplacement) {
      const avg = avgBody(candles, i)
      if (avg > 0 && bodySize(middle) < avg * DISPLACEMENT_MULT) continue
    }

    let low = 0
    let high = 0
    let direction: FvgDirection | null = null

    if (prev.high < next.low) {
      direction = 'bullish'
      low = prev.high
      high = next.low
    } else if (prev.low > next.high) {
      direction = 'bearish'
      low = next.high
      high = prev.low
    }

    if (!direction) continue

    const mid = (low + high) / 2
    const gapPct = ((high - low) / mid) * 100
    if (gapPct < MIN_GAP_PCT) continue

    let status: FvgStatus = 'unmitigated'
    let mitigatedAt: number | undefined

    for (let j = i + 2; j < candles.length; j++) {
      if (isFvgMitigated(low, high, mid, candles[j], mitigationMode)) {
        status = 'mitigated'
        mitigatedAt = candles[j].openTime
        break
      }
    }

    fvgs.push({
      low,
      high,
      mid,
      direction,
      timeframe,
      formedAt: middle.openTime,
      status,
      mitigatedAt,
      ageBars: candles.length - 1 - i,
    })
  }

  return fvgs.sort((a, b) => b.formedAt - a.formedAt)
}

export function filterNearbyFvgs(
  fvgs: FairValueGap[],
  price: number,
  maxDistancePct = NEARBY_PCT,
  maxCount = MAX_NEARBY,
): FairValueGap[] {
  return dedupeFvgs(fvgs)
    .filter((f) => {
      const inside = price >= f.low && price <= f.high
      const near = pctDistance(price, f.mid) <= maxDistancePct
      return inside || near
    })
    .sort((a, b) => pctDistance(price, a.mid) - pctDistance(price, b.mid))
    .slice(0, maxCount)
}

function pickBestFvgs(candidates: FairValueGap[], price: number, max: number): FairValueGap[] {
  const inside = candidates.filter((f) => price >= f.low && price <= f.high)
  const bullish = candidates
    .filter((f) => f.direction === 'bullish')
    .sort((a, b) => Math.abs(price - a.mid) - Math.abs(price - b.mid))
  const bearish = candidates
    .filter((f) => f.direction === 'bearish')
    .sort((a, b) => Math.abs(price - a.mid) - Math.abs(price - b.mid))

  const picked: FairValueGap[] = []
  const add = (f: FairValueGap | undefined) => {
    if (!f || picked.some((p) => p.formedAt === f.formedAt && p.direction === f.direction)) return
    picked.push(f)
  }

  add(inside[0])
  add(bullish[0])
  add(bearish[0])

  if (picked.length < max) {
    const rest = candidates
      .filter((f) => !picked.includes(f))
      .sort((a, b) => Math.abs(price - a.mid) - Math.abs(price - b.mid))
    for (const f of rest) {
      add(f)
      if (picked.length >= max) break
    }
  }

  return picked.slice(0, max)
}

export function selectFvgsForDisplay(
  analysis: FvgAnalysis,
  unmitigatedOnly: boolean,
  lastPrice: number,
): FairValueGap[] {
  const pool = unmitigatedOnly ? analysis.nearbyUnmitigated : analysis.all
  const candidates = dedupeFvgs(
    pool.filter((f) => isActionableFvg(f, lastPrice, unmitigatedOnly)),
  )

  return pickBestFvgs(candidates, lastPrice, MAX_DISPLAY)
}

export function analyzeFvgs(
  candles: Candle[],
  interval: string,
  lastPrice: number,
  options: FvgAnalysisOptions = {},
): FvgAnalysis {
  if (!isChartTimeframe(interval)) {
    return { all: [], nearbyUnmitigated: [], actionable: [], htf: { '1h': [], '4h': [] } }
  }

  const requireDisplacement = options.requireDisplacement !== false
  const mitigationMode = options.mitigationMode ?? 'wick'
  let all = findFvgs(candles, interval, requireDisplacement, mitigationMode)

  if (options.requireTrendAlignment) {
    all = all.filter((f) => isTrendAligned(f, options.trend1d, options.trend1h))
  }

  if (options.zones?.length) {
    all = all.map((f) => ({
      ...f,
      confluenceScore: scoreFvgConfluence(f, options.zones!),
    }))
  }

  const nearbyUnmitigated = filterNearbyFvgs(
    all.filter((f) => f.status === 'unmitigated'),
    lastPrice,
  )
  const actionable = pickBestFvgs(
    dedupeFvgs(
      nearbyUnmitigated.filter((f) => isActionableFvg(f, lastPrice, true)),
    ),
    lastPrice,
    MAX_DISPLAY,
  )

  return { all, nearbyUnmitigated, actionable, htf: { '1h': [], '4h': [] } }
}

export function analyzeHtfFvgs(
  candles1h: Candle[],
  candles4h: Candle[],
  lastPrice: number,
  options: FvgAnalysisOptions = {},
): { '1h': FairValueGap[]; '4h': FairValueGap[] } {
  const requireDisplacement = options.requireDisplacement !== false
  const opts = { ...options, requireDisplacement }

  const mapFvgs = (candles: Candle[], tf: '1h' | '4h') => {
    let fvgs = findFvgs(candles, tf, requireDisplacement)
    if (opts.requireTrendAlignment) {
      fvgs = fvgs.filter((f) => isTrendAligned(f, opts.trend1d, opts.trend1h))
    }
    if (opts.zones?.length) {
      fvgs = fvgs.map((f) => ({ ...f, confluenceScore: scoreFvgConfluence(f, opts.zones!) }))
    }
    return pickBestFvgs(
      dedupeFvgs(fvgs.filter((f) => f.status === 'unmitigated' && isActionableFvg(f, lastPrice, true))),
      lastPrice,
      MAX_DISPLAY,
    )
  }

  return {
    '1h': mapFvgs(candles1h, '1h'),
    '4h': mapFvgs(candles4h, '4h'),
  }
}

export function buildFvgAlerts(fvgs: FairValueGap[], lastPrice: number, thresholdPct = 0.75): MarketAlert[] {
  const alerts: MarketAlert[] = []

  for (const fvg of fvgs) {
    if (fvg.status !== 'unmitigated') continue

    const inside = lastPrice >= fvg.low && lastPrice <= fvg.high
    const dist = Math.min(pctDistance(lastPrice, fvg.low), pctDistance(lastPrice, fvg.high))
    if (!inside && dist > thresholdPct) continue

    const dir = fvg.direction === 'bullish' ? 'Bullish' : 'Bearish'
    const tf = fvg.timeframe.toUpperCase()
    const range = formatZoneRange(fvg.low, fvg.high)

    alerts.push({
      level: 'watch',
      message: inside
        ? `Price inside unmitigated ${tf} ${dir} FVG ${range}`
        : `Near unmitigated ${tf} ${dir} FVG ${range} — ${dist.toFixed(2)}% away`,
      price: fvg.mid,
    })
  }

  return alerts
}

export function fvgStatusLabel(status: FvgStatus): string {
  return status === 'unmitigated' ? 'Open' : 'Mitigated'
}
