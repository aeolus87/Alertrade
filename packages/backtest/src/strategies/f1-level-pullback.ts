/**
 * F1-LEVEL-PULLBACK — trend pullback to a level + reversal candle (STRATEGY-CATALOG.md family F1:
 * PA-01, CB-01, CB-03, CB-04, CB-05, CR-04). One canonical spec; card differences are switches.
 *
 * Long (short is the mirror), at the close of bar t:
 *  - Trend (F-1 / PA D2): the last two confirmed Swing(swingLookback) highs and lows are rising.
 *    Optional F-2 top-down (topDown): 1D trend up and 1W not down.
 *  - Pullback (CB F-12): the pattern's low is the lowest low of the last pullbackBars bars and the
 *    close is below the last confirmed swing high.
 *  - Trigger: a P-08 pin bar and/or P-01 engulfing on bar t (core detector, book defaults).
 *  - Location, F-4 touch: pattern low <= level top + touchTolAtr·ATR and close >= level bottom.
 *      zone      PA D4 zone (>= zoneMinSwings confirmed pivots in zoneLookback bars, clustered
 *                within zoneClusterAtr·ATR, padded to zoneMinWidthAtr·ATR); the low must not blow
 *                through (>= Z.low − maxPierceAtr·ATR, PA D4 AtZone); the highest qualifying zone
 *                is used. zoneFatigue skips zones with >= fatigueTests separate tests in the last
 *                fatigueBars bars (PA D4 ZoneFatigue).
 *      fib       CB-04 band [B − fibHigh·leg, B − fibLow·leg] of the last confirmed swing-low →
 *                swing-high leg (leg >= minLegAtr·ATR, void once price trades past A); the low must
 *                be inside the band ± touchTolAtr·ATR.
 *      trendline CB-05 line through the last two confirmed swing lows (rising, >= lineMinGapBars
 *                apart, no close below it by > lineViolationAtr·ATR since the first anchor); the
 *                low must not blow through (>= line − maxPierceAtr·ATR).
 *  - Entry: market at the next open (PA-01, CB E-PIN-A / E-ENG); entry = limit50 puts pin entries
 *    at a limit on the pin midpoint for limitBars bars (E-PIN-C); confirm = next-candle (CR-04) is
 *    a buy-stop at the pattern high valid for the next bar only, and overrides `entry`.
 *  - Stop: stopBufferAtr·ATR beyond the farther of the pattern low and the level (stopAnchor).
 *  - Target T-NEXT: near edge of the closest S/R zone above the entry (the same PA D4 zones as the
 *    zone location: >= zoneMinSwings pivots, padded), else fallbackR·R; RR-GATE skips the trade
 *    below minRR. Set-and-forget.
 *  ATR = Wilder ATR(atrPeriod) at bar t. R and T-NEXT are measured from the entry reference
 *  (signal close for market orders, the order price otherwise).
 */
import type { Candle } from '@alertrade/core'
import type { Signal, StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import { REJECTION_PATTERNS, rejectionAt, type Rejection } from './lib/cb-triggers.js'
import { fibBandAt } from './lib/fib.js'
import { atrOf, baseFrame, finite, lastConfirmed, swingsOf, trendAt } from './lib/frame.js'
import type { Zone } from './lib/levels.js'
import { bool, int, num, oneOf } from './lib/params.js'
import { nextLevelTarget, pivotZones } from './lib/pivot-zones.js'
import { topDownAligned } from './lib/top-down.js'
import { trendlineAt } from './lib/trendline.js'

const ID = 'F1-LEVEL-PULLBACK'
const CONFIRMS = ['none', 'next-candle'] as const
const ENTRIES = ['market', 'limit50'] as const
const LOCATIONS = ['zone', 'fib', 'trendline'] as const
const STOP_ANCHORS = ['farther', 'pattern', 'level'] as const

export const f1LevelPullback: DocumentedStrategy = {
  id: ID,
  name: 'Trend pullback to a level + pin bar or engulfing (family F1)',
  family: 'F1',
  source: 'STRATEGY-CATALOG.md#2-families--test-the-idea-once-not-48-times',
  interval: '4h',
  htfIntervals: ['1d', '1w'],
  warmupBars: 300,
  sides: ['long', 'short'],
  defaultParams: {
    pattern: 'either',
    confirm: 'none',
    entry: 'market',
    location: 'zone',
    topDown: false,
    swingLookback: 5,
    atrPeriod: 14,
    pullbackBars: 3,
    touchTolAtr: 0.1,
    maxPierceAtr: 1,
    zoneLookback: 300,
    zoneClusterAtr: 0.5,
    zoneMinSwings: 2,
    zoneMinWidthAtr: 0.25,
    zoneFatigue: false,
    fatigueBars: 50,
    fatigueTests: 3,
    fatigueGapBars: 3,
    fibLow: 0.5,
    fibHigh: 0.618,
    minLegAtr: 3,
    lineMinGapBars: 10,
    lineViolationAtr: 0.25,
    stopAnchor: 'farther',
    stopBufferAtr: 1,
    limitBars: 3,
    minRR: 2,
    fallbackR: 3,
  },
  description:
    '4H trend pullback to a level: with rising confirmed swing highs and lows, buy the next open ' +
    'after a bullish pin bar or engulfing bar whose low pulls back into a support zone (or a ' +
    'Fibonacci 50–61.8% band / trendline, by switch). Stop 1 ATR beyond the farther of the pattern ' +
    'low and the zone; target the next confirmed swing level above, taken only if it is at least ' +
    '2R away (3R when there is none). Shorts mirror.',
  paramDocs: {
    pattern: {
      description:
        'Trigger: P-08/P-09 pin bar (CB-01), P-01/P-02 engulfing (CB-03) or either (pin preferred).',
      values: REJECTION_PATTERNS,
    },
    confirm: {
      description:
        "'next-candle' (CR-04): stop entry at the pattern's far end, valid for the next bar only; 'none': no confirmation.",
      values: CONFIRMS,
    },
    entry: {
      description:
        "'market' = next open; 'limit50' = pin entries at a limit on the pin midpoint (CB E-PIN-C).",
      values: ENTRIES,
    },
    location: {
      description:
        "Level type: 'zone' (PA-01, CB-01/03, CR-04), 'fib' 50–61.8% band (CB-04), 'trendline' (CB-05).",
      values: LOCATIONS,
    },
    topDown: {
      description: 'CB F-2 top-down: 1D trend = direction and 1W not opposite (CB cards only).',
      interpretation: true,
    },
    swingLookback: {
      description: 'Bars each side of a swing pivot (trend, zones, fib leg, trendline, targets).',
      interpretation: true,
      sweep: '[3–10]',
    },
    atrPeriod: {
      description:
        'Wilder ATR period for tolerances and stops (CB/CR 14; PA uses 20). Patterns use ATR(14).',
      interpretation: true,
      sweep: '[10–30]',
    },
    pullbackBars: {
      description: "CB F-12: the pattern's low is the lowest low of this many bars.",
      interpretation: true,
    },
    touchTolAtr: {
      description: 'F-4 touch tolerance past the level, in ATR (CB 0.1; PA 0.25).',
      interpretation: true,
      sweep: '[0–0.5]',
    },
    maxPierceAtr: {
      description:
        'PA D4 AtZone: the pattern may pierce the zone (or trendline) by at most this many ATR.',
      interpretation: true,
    },
    zoneLookback: {
      description: 'Bars of pivot history for zones and target levels (PA: at least 300).',
      interpretation: true,
    },
    zoneClusterAtr: {
      description: 'Pivots within this many ATR form one zone (PA D4).',
      interpretation: true,
    },
    zoneMinSwings: {
      description:
        'Pivots needed for an S/R zone, for the zone location and T-NEXT levels (PA D4).',
      interpretation: true,
    },
    zoneMinWidthAtr: {
      description: 'Zones are padded to at least this width, in ATR (PA D4).',
      interpretation: true,
    },
    zoneFatigue: {
      description:
        'PA D4 ZoneFatigue filter: skip zones tested too often recently (catalog §5 touch-count A/B).',
      interpretation: true,
    },
    fatigueBars: {
      description: 'ZoneFatigue window in bars, ending at the signal bar.',
      interpretation: true,
    },
    fatigueTests: {
      description: 'Separate tests in the window that mark a zone as fatigued.',
      interpretation: true,
    },
    fatigueGapBars: {
      description: 'Bars outside the zone before a touch counts as a separate test.',
      interpretation: true,
    },
    fibLow: {
      description: 'Shallow edge of the Fibonacci band (CB-04: 50%).',
      sweep: '[0.382–0.5]',
    },
    fibHigh: {
      description: 'Deep edge of the Fibonacci band (CB-04: 61.8%).',
      sweep: '[0.618–0.786]',
    },
    minLegAtr: {
      description: 'CB-04 minimum impulse leg, in ATR.',
      interpretation: true,
      sweep: '[2–6]',
    },
    lineMinGapBars: {
      description: 'CB-05 minimum bars between the trendline anchors.',
      interpretation: true,
      sweep: '[5–30]',
    },
    lineViolationAtr: {
      description: 'CB-05: a close beyond the line by more than this many ATR invalidates it.',
      interpretation: true,
      sweep: '[0–0.5]',
    },
    stopAnchor: {
      description:
        "Stop anchor (PA D6): 'farther' of pattern and level, 'pattern' only (CB), 'level' only.",
      values: STOP_ANCHORS,
    },
    stopBufferAtr: {
      description: 'Stop distance beyond the anchor, in ATR (PA-01: 1 ATR; CB: 0.1; CR-04: 0.25).',
      sweep: '[0.5–2.0]',
    },
    limitBars: {
      description: 'Bars an E-PIN-C limit order stays live.',
      interpretation: true,
      sweep: '[1–6]',
    },
    minRR: { description: 'RR-GATE: minimum reward:risk to the target.', sweep: '[1.5–3]' },
    fallbackR: {
      description: 'Target in R when no level lies beyond the entry.',
      interpretation: true,
      sweep: '[2–5]',
    },
  },
  notes: [
    'Triggers come from the core candlestick-bible detector (P-08/P-09, P-01/P-02). PA-01\'s D3 T_bull set (piercing, tweezer, morning star; hammer CLV rule) and CR-04\'s hanging man / inverted hammer are left out: the family trigger is "pin bar or engulfing".',
    "Trend = confirmed swing structure on the signal timeframe. PA-15's stage classifier is not used; CB's F-2 top-down is the topDown switch (off by default).",
    'confirm = next-candle uses CR-04\'s "full-on-break" entry mode: one stop order at the pattern\'s far end for the next bar. The scaled 50/50 entry, the volume (V > VMA), RSI/MA confluence and the 3-bar follow-through exit of CR-04 are not implemented.',
    'E-PIN-C\'s "cancel if price reaches the target first" is not modelled: the limit simply expires after limitBars. Engulfing patterns always enter at market (E-ENG).',
    "PA-01's two-target split (50% at T1) is not implemented (no partial exits); X-SWING targets are replaced by T-NEXT, without PA's 0.1 ATR pull-in.",
    'T-NEXT levels are the same PA D4 zones (>= zoneMinSwings confirmed pivots) as the zone location, so a lone swing pivot is not a target level (with a ~1 ATR stop, single pivots blocked every setup on the synthetic test market through the 2R gate).',
    'Zones, levels, Fibonacci legs and trendlines use confirmed swing pivots only; market-zones.ts is not used because its zone builder reads every candle it is given (not point-in-time).',
    "PA-01's optional PowerMove / SignificantZone / StrongRejection filters and CB's F-10 confluence count are not implemented.",
  ],
  onBar(ctx) {
    return trySide(ctx, true) ?? trySide(ctx, false)
  },
}

interface Location {
  /** Stop-side edge of the level (zone low, band low, line value for longs). */
  edge: number
}

function trySide(ctx: StrategyContext, long: boolean): Signal | null {
  const p = ctx.params
  const f = baseFrame(ctx)
  const c = ctx.candles
  const t = ctx.index
  const d = long ? 1 : -1
  const atr = atrOf(f, int(p, 'atrPeriod', ID))[t]
  if (!finite(atr) || atr <= 0) return null

  const pattern = rejectionAt(f, t, long, oneOf(p, 'pattern', ID, REJECTION_PATTERNS))
  if (pattern === null) return null

  const swingLookback = int(p, 'swingLookback', ID)
  const swings = swingsOf(f, swingLookback)
  if (trendAt(swings, t) !== (long ? 'bullish' : 'bearish')) return null

  const pullbackBars = int(p, 'pullbackBars', ID)
  if (t - pullbackBars + 1 < 0) return null
  for (let k = t - pullbackBars + 1; k <= t; k++) {
    if (long ? c[k].low < pattern.extreme : c[k].high > pattern.extreme) return null
  }
  const lastExtreme = lastConfirmed(swings, t, long ? 'high' : 'low', 1)[0]
  if (lastExtreme === undefined || (c[t].close - lastExtreme.price) * d >= 0) return null

  const levels = pivotZones(swings, t, atr, {
    lookback: int(p, 'zoneLookback', ID),
    clusterAtr: num(p, 'zoneClusterAtr', ID),
    minSwings: int(p, 'zoneMinSwings', ID),
    minWidthAtr: num(p, 'zoneMinWidthAtr', ID),
  })
  const location = oneOf(p, 'location', ID, LOCATIONS)
  const loc = locate(ctx, location, swings, levels, pattern, atr, long)
  if (loc === null) return null

  const confirm = oneOf(p, 'confirm', ID, CONFIRMS) === 'next-candle'
  const limit = !confirm && pattern.kind === 'pin' && oneOf(p, 'entry', ID, ENTRIES) === 'limit50'
  const entryRef = confirm ? pattern.far : limit ? (c[t].high + c[t].low) / 2 : c[t].close

  const anchorKind = oneOf(p, 'stopAnchor', ID, STOP_ANCHORS)
  const anchor =
    anchorKind === 'pattern'
      ? pattern.extreme
      : anchorKind === 'level'
        ? loc.edge
        : long
          ? Math.min(pattern.extreme, loc.edge)
          : Math.max(pattern.extreme, loc.edge)
  const stop = anchor - d * num(p, 'stopBufferAtr', ID) * atr
  const risk = (entryRef - stop) * d
  if (!(risk > 0)) return null

  if (bool(p, 'topDown', ID) && !topDownAligned(ctx, long, swingLookback)) return null

  const pick = nextLevelTarget(
    levels,
    entryRef,
    risk,
    long,
    num(p, 'minRR', ID),
    num(p, 'fallbackR', ID),
  )
  if (pick === null) return null

  const out: Signal = {
    side: long ? 'long' : 'short',
    entry: confirm ? 'stop' : limit ? 'limit' : 'market',
    stop,
    target: pick.target,
    tag: `${pattern.kind}-${location}${pick.fromLevel ? '' : '-fallback'}`,
  }
  if (confirm) {
    out.price = entryRef
    out.expiryBars = 1
  } else if (limit) {
    out.price = entryRef
    out.expiryBars = int(p, 'limitBars', ID)
  }
  return out
}

function locate(
  ctx: StrategyContext,
  location: (typeof LOCATIONS)[number],
  swings: ReturnType<typeof swingsOf>,
  zones: readonly Zone[],
  pattern: Rejection,
  atr: number,
  long: boolean,
): Location | null {
  const p = ctx.params
  const c = ctx.candles
  const t = ctx.index
  const close = c[t].close
  const ext = pattern.extreme
  const tol = num(p, 'touchTolAtr', ID) * atr
  const pierce = num(p, 'maxPierceAtr', ID) * atr

  if (location === 'zone') {
    const fatigue = bool(p, 'zoneFatigue', ID)
    let best: Zone | null = null
    for (const z of zones) {
      const touches = long
        ? ext <= z.high + tol && ext >= z.low - pierce && close >= z.low
        : ext >= z.low - tol && ext <= z.high + pierce && close <= z.high
      if (!touches) continue
      if (fatigue && fatigued(c, z, t, p)) continue
      if (best === null || (long ? z.high > best.high : z.low < best.low)) best = z
    }
    if (best === null) return null
    return { edge: long ? best.low : best.high }
  }

  if (location === 'fib') {
    const band = fibBandAt(swings, c, t, long, num(p, 'fibLow', ID), num(p, 'fibHigh', ID))
    if (band === null || band.leg < num(p, 'minLegAtr', ID) * atr) return null
    const touches = long
      ? ext <= band.high + tol && ext >= band.low - tol && close >= band.low
      : ext >= band.low - tol && ext <= band.high + tol && close <= band.high
    return touches ? { edge: long ? band.low : band.high } : null
  }

  const line = trendlineAt(
    swings,
    c,
    t,
    long,
    int(p, 'lineMinGapBars', ID),
    num(p, 'lineViolationAtr', ID) * atr,
  )
  if (line === null) return null
  const v = line.value
  const touches = long
    ? ext <= v + tol && ext >= v - pierce && close >= v
    : ext >= v - tol && ext <= v + pierce && close <= v
  return touches ? { edge: v } : null
}

/**
 * PA D4 ZoneFatigue: separate tests of the zone in the fatigueBars bars ending at t (the signal's
 * own touch included). A touch counts as a separate test after >= fatigueGapBars bars outside the
 * zone; a touch at the start of the window counts.
 */
function fatigued(c: readonly Candle[], z: Zone, t: number, p: StrategyContext['params']): boolean {
  const gap = int(p, 'fatigueGapBars', ID, 0)
  const start = Math.max(0, t - int(p, 'fatigueBars', ID) + 1)
  let outside = gap
  let tests = 0
  for (let k = start; k <= t; k++) {
    if (c[k].low <= z.high && c[k].high >= z.low) {
      if (outside >= gap) tests++
      outside = 0
    } else {
      outside++
    }
  }
  return tests >= int(p, 'fatigueTests', ID)
}
