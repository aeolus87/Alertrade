/**
 * Point-in-time S/R zones and next-level targets from CONFIRMED swing pivots, shared by the
 * family strategies (F1, F5, F6, F7).
 *
 *  - Zones follow price-action-secrets.md D4: Swing(k) pivots from the last `lookback` bars,
 *    chain-clustered within `clusterAtr`·ATR, at least `minSwings` pivots, padded to at least
 *    `minWidthAtr`·ATR wide.
 *  - Next-level targets follow candlestick-bible.md T-NEXT / RR-GATE: the near edge of the closest
 *    level beyond the entry, else a fallback multiple of R; skipped below `minRR`.
 *
 * Why not market-zones.ts: `clusterSwingsIntoZones` counts wick touches and bar ages over every
 * candle it is given and `analyzeMtfStructure` finds swings with raw (unconfirmed) pivots, so on a
 * full array both read the future. Here a pivot is used only once confirmed at `index`
 * (confirmedIndex <= index) and every other input is the caller's value at `index`.
 */
import type { ConfirmedSwingPoint } from '@alertrade/core'
import type { Params } from '../../types.js'
import { confirmedSince } from './frame.js'
import { clusterSwings, nearestBeyond, padZone, type Zone } from './levels.js'

export interface PivotZoneOptions {
  /** Bars of pivot history ending at `index`. */
  lookback: number
  /** Pivots within this many ATR of the previous member join one cluster. */
  clusterAtr: number
  /** Pivots needed for a zone (1 = every pivot is a level). */
  minSwings: number
  /** Zones are padded symmetrically to at least this width, in ATR (0 = no padding). */
  minWidthAtr: number
}

/** Zones knowable at the close of bar `index`; [] when `atr` is not a positive number. */
export function pivotZones(
  swings: readonly ConfirmedSwingPoint[],
  index: number,
  atr: number,
  o: PivotZoneOptions,
): Zone[] {
  if (!(atr > 0) || index < 0) return []
  const pivots = confirmedSince(swings, index, index - o.lookback + 1)
  const tol = o.clusterAtr * atr
  const minWidth = o.minWidthAtr * atr
  return clusterSwings(pivots, () => tol)
    .filter((z) => z.count >= o.minSwings)
    .map((z) => (minWidth > 0 ? padZone(z, minWidth) : z))
}

export interface TargetPick {
  target: number
  /** false = no level beyond the entry, the fallback multiple of R was used. */
  fromLevel: boolean
}

/**
 * T-NEXT + RR-GATE: near edge of the closest level strictly beyond `entry` (low for longs, high
 * for shorts), else entry ± fallbackR·risk. Null when the reward is below minRR·risk.
 */
export function nextLevelTarget(
  levels: readonly Zone[],
  entry: number,
  risk: number,
  long: boolean,
  minRR: number,
  fallbackR: number,
): TargetPick | null {
  if (!(risk > 0)) return null
  const d = long ? 1 : -1
  const zone = nearestBeyond(levels, entry, long)
  const target = zone ? (long ? zone.low : zone.high) : entry + d * fallbackR * risk
  if (((target - entry) * d) / risk < minRR) return null
  return { target, fromLevel: zone !== null }
}

/**
 * Obstacle gate without a fixed target (trailing exits): passes when no level lies beyond the
 * entry, or when the nearest one is at least minRR·risk away.
 */
export function roomToNextLevel(
  levels: readonly Zone[],
  entry: number,
  risk: number,
  long: boolean,
  minRR: number,
): boolean {
  if (!(risk > 0)) return false
  const zone = nearestBeyond(levels, entry, long)
  if (zone === null) return true
  return (((long ? zone.low : zone.high) - entry) * (long ? 1 : -1)) / risk >= minRR
}

/** Stable string of every parameter, for memo keys of caches that depend on them. */
export function paramKey(params: Params): string {
  return Object.keys(params)
    .sort()
    .map((k) => `${k}=${String(params[k])}`)
    .join('&')
}
