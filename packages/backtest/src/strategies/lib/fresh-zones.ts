/**
 * Causal fresh supply/demand zone tracker (candlestick-bible.md CB-06 zone quality; crypto-part1
 * CR-09 "first return to a demand zone").
 *
 *  - Base: the maximal run of consecutive small-body bars (|C − O| <= baseBodyAtr·ATR of that bar)
 *    ending at bar b, of length 1..baseMaxBars; bar b + 1 must not be small (the run ends there).
 *    Zone bounds = the base bars' lowest low and highest high.
 *  - Departure: the first bar j in (b, b + departureBars] whose CLOSE is >= departureAtr·ATR(b)
 *    above the zone high (demand) or below the zone low (supply).
 *  - Eligible from bar j + 1: the zone is unknown until the departure bar has closed.
 *  - Consumed on first touch: firstTouch = the first bar k > j whose range reaches the zone
 *    (low <= high for demand, high >= low for supply), searched up to b + maxAgeBars; -1 if none.
 *
 * Every field is decided by bars <= max(j, firstTouch), so computing the list once over the full
 * array is lookahead-free as long as callers only act on zones whose firstTouch <= the current
 * bar (a firstTouch beyond the current bar reads as "not touched yet").
 */
import type { Candle } from '@alertrade/core'

export type FreshZoneSide = 'demand' | 'supply'

export interface FreshZone {
  side: FreshZoneSide
  low: number
  high: number
  baseStart: number
  baseEnd: number
  departIndex: number
  firstTouch: number
}

export interface FreshZoneOptions {
  baseMaxBars: number
  baseBodyAtr: number
  departureBars: number
  departureAtr: number
  maxAgeBars: number
}

export function findFreshZones(
  candles: readonly Candle[],
  atr: readonly number[],
  o: FreshZoneOptions,
): FreshZone[] {
  const n = candles.length
  const small = (i: number): boolean => {
    const a = atr[i]
    const c = candles[i]
    return a > 0 && Math.abs(c.close - c.open) <= o.baseBodyAtr * a
  }
  const zones: FreshZone[] = []
  let run = 0
  for (let b = 0; b < n; b++) {
    run = small(b) ? run + 1 : 0
    if (run === 0 || run > o.baseMaxBars) continue
    if (b + 1 >= n || small(b + 1)) continue
    const start = b - run + 1
    let low = Number.POSITIVE_INFINITY
    let high = Number.NEGATIVE_INFINITY
    for (let k = start; k <= b; k++) {
      if (candles[k].low < low) low = candles[k].low
      if (candles[k].high > high) high = candles[k].high
    }
    const move = o.departureAtr * atr[b]
    const lastDeparture = Math.min(n - 1, b + o.departureBars)
    for (let j = b + 1; j <= lastDeparture; j++) {
      const close = candles[j].close
      const side: FreshZoneSide | null =
        close - high >= move ? 'demand' : low - close >= move ? 'supply' : null
      if (side === null) continue
      let firstTouch = -1
      const lastTouch = Math.min(n - 1, b + o.maxAgeBars)
      for (let k = j + 1; k <= lastTouch; k++) {
        if (side === 'demand' ? candles[k].low <= high : candles[k].high >= low) {
          firstTouch = k
          break
        }
      }
      zones.push({ side, low, high, baseStart: start, baseEnd: b, departIndex: j, firstTouch })
      break
    }
  }
  return zones
}

/** Zones grouped by their first-touch bar (zones never touched are left out). */
export function zonesByFirstTouch(zones: readonly FreshZone[]): Map<number, FreshZone[]> {
  const out = new Map<number, FreshZone[]>()
  for (const z of zones) {
    if (z.firstTouch < 0) continue
    const list = out.get(z.firstTouch)
    if (list) list.push(z)
    else out.set(z.firstTouch, [z])
  }
  return out
}
