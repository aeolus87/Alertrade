/**
 * Point-in-time support/resistance from CONFIRMED swing pivots only (a swing at bar i is used from
 * bar i + lookback on). Used for zone setups, next-level targets and the range-regime filter.
 */
import type { ConfirmedSwingPoint } from '@alertrade/core'

export interface Zone {
  low: number
  high: number
  /** Number of swing pivots in the cluster. */
  count: number
  /** Bar indices of the oldest / newest pivot in the cluster. */
  firstIndex: number
  lastIndex: number
  /** Bar index of the newest swing HIGH in the cluster, or -1 (used for role-reversal checks). */
  lastHighIndex: number
  /** Bar index of the newest swing LOW in the cluster, or -1. */
  lastLowIndex: number
}

/**
 * Chain-cluster pivots by price: sorted ascending, a pivot joins the current cluster when it is
 * within `tolerance(previousPrice)` of the previous member (the market-zones.ts method).
 */
export function clusterSwings(
  swings: readonly ConfirmedSwingPoint[],
  tolerance: (price: number) => number,
): Zone[] {
  if (swings.length === 0) return []
  const sorted = swings.slice().sort((a, b) => a.price - b.price || a.index - b.index)
  const zones: Zone[] = []
  let current = newZone(sorted[0])
  let prev = sorted[0].price
  for (let k = 1; k < sorted.length; k++) {
    const s = sorted[k]
    if (s.price - prev <= tolerance(prev)) {
      addToZone(current, s)
    } else {
      zones.push(current)
      current = newZone(s)
    }
    prev = s.price
  }
  zones.push(current)
  return zones
}

function newZone(s: ConfirmedSwingPoint): Zone {
  return {
    low: s.price,
    high: s.price,
    count: 1,
    firstIndex: s.index,
    lastIndex: s.index,
    lastHighIndex: s.type === 'high' ? s.index : -1,
    lastLowIndex: s.type === 'low' ? s.index : -1,
  }
}

function addToZone(z: Zone, s: ConfirmedSwingPoint): void {
  if (s.price < z.low) z.low = s.price
  if (s.price > z.high) z.high = s.price
  z.count += 1
  if (s.index < z.firstIndex) z.firstIndex = s.index
  if (s.index > z.lastIndex) z.lastIndex = s.index
  if (s.type === 'high' && s.index > z.lastHighIndex) z.lastHighIndex = s.index
  if (s.type === 'low' && s.index > z.lastLowIndex) z.lastLowIndex = s.index
}

/** Widen a zone symmetrically to at least `minWidth`. */
export function padZone(z: Zone, minWidth: number): Zone {
  const width = z.high - z.low
  if (width >= minWidth) return z
  const extra = (minWidth - width) / 2
  return { ...z, low: z.low - extra, high: z.high + extra }
}

/**
 * Nearest zone strictly beyond `price` in the trade direction: for longs the zone with the lowest
 * `low` above price (its near edge is `low`); for shorts the highest `high` below price.
 */
export function nearestBeyond(zones: readonly Zone[], price: number, long: boolean): Zone | null {
  let best: Zone | null = null
  for (const z of zones) {
    if (long) {
      if (z.low > price && (best === null || z.low < best.low)) best = z
    } else if (z.high < price && (best === null || z.high > best.high)) {
      best = z
    }
  }
  return best
}

export interface RangeRegimeOptions {
  /** Bars examined (the window ends at `index`). */
  lookback: number
  /** Minimum confirmed swings inside each boundary band. */
  minTouches: number
  /** Band width in price units (boundaryBandAtr × ATR). */
  band: number
  /** Minimum range height in price units (rangeMinHeightAtr × ATR). */
  minHeight: number
}

/**
 * Candlestick-bible F-6 range regime at bar `index`:
 *  - resistance band = [top − band, top] where top is the highest confirmed swing high in the
 *    window; support band = [bottom, bottom + band] from the lowest confirmed swing low;
 *  - at least `minTouches` swing highs inside the resistance band and swing lows inside the
 *    support band;
 *  - no close outside [bottom, top] since the first of those touches;
 *  - height top − bottom >= minHeight.
 */
export function inRangeRegime(
  candles: ReadonlyArray<{ close: number }>,
  swings: readonly ConfirmedSwingPoint[],
  index: number,
  o: RangeRegimeOptions,
): boolean {
  const from = index - o.lookback + 1
  let top = Number.NEGATIVE_INFINITY
  let bottom = Number.POSITIVE_INFINITY
  for (const s of swings) {
    if (s.index < from || s.confirmedIndex > index) continue
    if (s.type === 'high' && s.price > top) top = s.price
    if (s.type === 'low' && s.price < bottom) bottom = s.price
  }
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) return false
  if (top - bottom < o.minHeight) return false
  let highTouches = 0
  let lowTouches = 0
  let firstTouch = Number.POSITIVE_INFINITY
  for (const s of swings) {
    if (s.index < from || s.confirmedIndex > index) continue
    if (s.type === 'high' && s.price >= top - o.band) {
      highTouches++
      if (s.index < firstTouch) firstTouch = s.index
    } else if (s.type === 'low' && s.price <= bottom + o.band) {
      lowTouches++
      if (s.index < firstTouch) firstTouch = s.index
    }
  }
  if (highTouches < o.minTouches || lowTouches < o.minTouches) return false
  for (let i = firstTouch; i <= index; i++) {
    const c = candles[i].close
    if (c > top || c < bottom) return false
  }
  return true
}
