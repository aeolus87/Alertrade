/**
 * F7-FRESH-ZONE — first return to a fresh supply/demand zone (STRATEGY-CATALOG.md family F7:
 * CB-06, CR-09). One canonical spec; card differences are switches.
 *
 * Long at demand (short at supply is the mirror), at the close of bar t:
 *  - Zone (CB-06 zone quality, lib/fresh-zones.ts): a base of 1..baseMaxBars small-body bars
 *    (|C − O| <= baseBodyAtr·ATR), then within departureBars bars a close >= departureAtr·ATR above
 *    the base high. Bounds = the base's low and high. Eligible only after the departure bar has
 *    closed; consumed on its first touch; ignored once zoneMaxAgeBars bars old.
 *  - Trigger on the FIRST return only (the zone's first-touch bar must be part of the pattern):
 *      engulfing (CB-06) a P-01 bullish engulfing on bar t whose low (min of both bars) is inside
 *                or through the zone (<= zone high) and whose close is above the zone midpoint;
 *                the first touch is bar t or t − 1;
 *      reclaim   (CR-09) the first-touch bar t closes back above the zone high.
 *  - Entry: market at the next open (CB E-ENG; CR-09 "next open after the close back above").
 *  - Stop: stopBufferAtr·ATR beyond the farther of the pattern low and the zone low.
 *  - Target T-NEXT on PA D4 S/R zones above the entry (>= levelMinSwings confirmed pivots in
 *    levelLookback bars, padded to levelMinWidthAtr·ATR), else fallbackR·R; RR-GATE minRR. Optional CR-09 exit: close when RSI(rsiPeriod)
 *    reaches rsiOverbought (rsiExit).
 *  When several zones qualify, the highest demand zone (lowest supply zone) is used.
 *  ATR = Wilder ATR(atrPeriod).
 */
import type { Signal, StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import { atrOf, baseFrame, cbPatternsOf, finite, rsiOf, swingsOf, type Frame } from './lib/frame.js'
import { findFreshZones, zonesByFirstTouch, type FreshZone } from './lib/fresh-zones.js'
import { bool, int, num, oneOf } from './lib/params.js'
import { nextLevelTarget, paramKey, pivotZones } from './lib/pivot-zones.js'

const ID = 'F7-FRESH-ZONE'
const TRIGGERS = ['engulfing', 'reclaim'] as const

export const f7FreshZone: DocumentedStrategy = {
  id: ID,
  name: 'First return to a fresh supply/demand zone (family F7)',
  family: 'F7',
  source: 'STRATEGY-CATALOG.md#2-families--test-the-idea-once-not-48-times',
  interval: '4h',
  warmupBars: 300,
  sides: ['long', 'short'],
  defaultParams: {
    trigger: 'engulfing',
    rsiExit: false,
    atrPeriod: 14,
    baseMaxBars: 3,
    baseBodyAtr: 0.5,
    departureBars: 3,
    departureAtr: 2,
    zoneMaxAgeBars: 300,
    stopBufferAtr: 0.1,
    swingLookback: 5,
    levelLookback: 300,
    levelClusterAtr: 0.5,
    levelMinSwings: 2,
    levelMinWidthAtr: 0.25,
    minRR: 2,
    fallbackR: 3,
    rsiPeriod: 14,
    rsiOverbought: 70,
  },
  description:
    '4H fresh supply/demand zones: a small base (1–3 small-body bars) that price leaves by at ' +
    'least 2 ATR within 3 bars. On the first return to a demand zone, buy the next open after a ' +
    'bullish engulfing whose low reaches the zone and whose close is above the zone midpoint. Stop ' +
    'just past the zone or the pattern, whichever is further; target the next confirmed swing level, ' +
    'taken only if it is at least 2R away (3R when there is none). Supply zones mirror for shorts.',
  paramDocs: {
    trigger: {
      description:
        "'engulfing' = P-01/P-02 on the first return (CB-06); 'reclaim' = first-touch bar closes back outside the zone (CR-09).",
      values: TRIGGERS,
    },
    rsiExit: {
      description:
        'CR-09 exit: close at the next open once RSI reaches rsiOverbought (100 − it for shorts).',
      interpretation: true,
    },
    atrPeriod: {
      description: 'Wilder ATR period for the base, departure and stop buffer.',
      interpretation: true,
    },
    baseMaxBars: {
      description: 'CB-06: at most this many base bars.',
      interpretation: true,
      sweep: '[1–5]',
    },
    baseBodyAtr: {
      description: 'CB-06: a base bar has body <= this many ATR.',
      interpretation: true,
    },
    departureBars: {
      description: 'CB-06: the departure must happen within this many bars.',
      interpretation: true,
      sweep: '[1–5]',
    },
    departureAtr: {
      description: 'CB-06: departure close beyond the base, in ATR.',
      interpretation: true,
      sweep: '[1.5–4]',
    },
    zoneMaxAgeBars: {
      description:
        'Zones older than this (bars since the base) are dropped; bounds the history a zone can come from.',
      interpretation: true,
    },
    stopBufferAtr: {
      description: 'Stop buffer beyond the zone / pattern, in ATR (CB 0.1).',
      interpretation: true,
      sweep: '[0–0.5]',
    },
    swingLookback: {
      description: 'Bars each side of a swing pivot for T-NEXT levels.',
      interpretation: true,
    },
    levelLookback: {
      description: 'Bars of pivot history for T-NEXT levels.',
      interpretation: true,
    },
    levelClusterAtr: {
      description: 'Pivots within this many ATR form one level.',
      interpretation: true,
    },
    levelMinSwings: {
      description: 'Pivots needed for a T-NEXT level zone (PA D4, as in F1/F5/F6).',
      interpretation: true,
    },
    levelMinWidthAtr: {
      description: 'T-NEXT level zones are padded to at least this width, in ATR (PA D4).',
      interpretation: true,
    },
    minRR: {
      description: 'RR-GATE: minimum reward:risk to the target (CB-06 zone quality 2).',
      sweep: '[1.5–3]',
    },
    fallbackR: {
      description: 'Target in R when no level lies beyond the entry.',
      interpretation: true,
    },
    rsiPeriod: { description: 'CR-09 RSI period.', interpretation: true, sweep: '[7–21]' },
    rsiOverbought: { description: 'CR-09 RSI exit level.', interpretation: true, sweep: '[65–85]' },
  },
  notes: [
    "Zones are built on the signal timeframe (4H); CB-06's zoneTf = 1d variant and CR-09's weekly zones are not implemented (CR-09 on 1W would give a handful of trades).",
    '"First return only" is strict: the zone is consumed on the first bar whose range reaches it, so the trigger must complete on that bar (or, for the 2-bar engulfing, on the bar after it).',
    "CR-09's SMA100/200 location, DCA entries, stop-less variant and ATH exit are not implemented; the engine requires a hard stop, so CR-09's weekly-close stop becomes the shared intrabar stop.",
    "Unmitigated order blocks (CB-06's stand-in) are not used; zones come from the base/departure rule only.",
  ],
  onBar(ctx) {
    return trySide(ctx, true) ?? trySide(ctx, false)
  },
  manage(ctx) {
    const pos = ctx.position
    if (pos === null || !bool(ctx.params, 'rsiExit', ID)) return null
    const rsi = rsiOf(baseFrame(ctx), int(ctx.params, 'rsiPeriod', ID))[ctx.index]
    if (!finite(rsi)) return null
    const ob = num(ctx.params, 'rsiOverbought', ID)
    const hit = pos.side === 'long' ? rsi >= ob : rsi <= 100 - ob
    return hit ? { action: 'close', reason: 'rsi-exit' } : null
  },
}

interface Tracker {
  byTouch: Map<number, FreshZone[]>
}

function tracker(ctx: StrategyContext, f: Frame): Tracker {
  const p = ctx.params
  return f.memo(`f7-zones:${paramKey(p)}`, () => {
    const zones = findFreshZones(f.candles, atrOf(f, int(p, 'atrPeriod', ID)), {
      baseMaxBars: int(p, 'baseMaxBars', ID),
      baseBodyAtr: num(p, 'baseBodyAtr', ID),
      departureBars: int(p, 'departureBars', ID),
      departureAtr: num(p, 'departureAtr', ID),
      maxAgeBars: int(p, 'zoneMaxAgeBars', ID),
    })
    return { byTouch: zonesByFirstTouch(zones) }
  })
}

function trySide(ctx: StrategyContext, long: boolean): Signal | null {
  const p = ctx.params
  const f = baseFrame(ctx)
  const c = ctx.candles
  const t = ctx.index
  const d = long ? 1 : -1
  const atr = atrOf(f, int(p, 'atrPeriod', ID))[t]
  if (!finite(atr) || atr <= 0) return null
  const trigger = oneOf(p, 'trigger', ID, TRIGGERS)
  const side = long ? 'demand' : 'supply'
  const maxAge = int(p, 'zoneMaxAgeBars', ID)
  const { byTouch } = tracker(ctx, f)
  const candidates = [
    ...(byTouch.get(t) ?? []),
    ...(trigger === 'engulfing' ? (byTouch.get(t - 1) ?? []) : []),
  ].filter((z) => z.side === side && t - z.baseEnd <= maxAge)
  if (candidates.length === 0) return null

  const close = c[t].close
  let extreme: number
  let qualifies: (z: FreshZone) => boolean
  if (trigger === 'engulfing') {
    if (t < 1 || !cbPatternsOf(f)[t].some((m) => m.id === (long ? 'P-01' : 'P-02'))) return null
    extreme = long ? Math.min(c[t - 1].low, c[t].low) : Math.max(c[t - 1].high, c[t].high)
    qualifies = (z) =>
      long
        ? extreme <= z.high && close >= (z.low + z.high) / 2
        : extreme >= z.low && close <= (z.low + z.high) / 2
  } else {
    extreme = long ? c[t].low : c[t].high
    qualifies = (z) => z.firstTouch === t && (long ? close > z.high : close < z.low)
  }
  let zone: FreshZone | null = null
  for (const z of candidates) {
    if (!qualifies(z)) continue
    if (zone === null || (long ? z.high > zone.high : z.low < zone.low)) zone = z
  }
  if (zone === null) return null

  const anchor = long ? Math.min(extreme, zone.low) : Math.max(extreme, zone.high)
  const stop = anchor - d * num(p, 'stopBufferAtr', ID) * atr
  const risk = (close - stop) * d
  if (!(risk > 0)) return null
  const levels = pivotZones(swingsOf(f, int(p, 'swingLookback', ID)), t, atr, {
    lookback: int(p, 'levelLookback', ID),
    clusterAtr: num(p, 'levelClusterAtr', ID),
    minSwings: int(p, 'levelMinSwings', ID),
    minWidthAtr: num(p, 'levelMinWidthAtr', ID),
  })
  const pick = nextLevelTarget(
    levels,
    close,
    risk,
    long,
    num(p, 'minRR', ID),
    num(p, 'fallbackR', ID),
  )
  if (pick === null) return null
  return {
    side: long ? 'long' : 'short',
    entry: 'market',
    stop,
    target: pick.target,
    tag: `${trigger}-${side}${pick.fromLevel ? '' : '-fallback'}`,
  }
}
