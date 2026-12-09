/**
 * F4-FALSE-BREAKOUT — false breakout / trap fade (STRATEGY-CATALOG.md family F4: PA-04, CB-09,
 * CB-13, CR-13). One canonical spec; card differences are switches. Defaults are PA-04's numbers
 * without its context filters (range market, PowerMove): the catalog's canonical F4 rule has none,
 * and the cards disagree on context.
 *
 * Long = a failed breakdown below support (short = a failed breakout above resistance, mirrored).
 * Zones are PA D4 pivot zones (>= zoneMinSwings confirmed Swing(swingLookback) pivots in
 * zoneLookback bars, clustered within zoneClusterAtr·ATR, padded to zoneMinWidthAtr·ATR), taken as
 * known at the bar BEFORE the pierce.
 *  - setup = level (PA-04, CB-13a): bar p − 1 closed at or above Z.low; the spike (lowest low of
 *    bars p..t) is below Z.low by more than minPierceAtr·ATR and by at most maxPierceAtr·ATR; every
 *    close from p to t − 1 stayed below Z.low and bar t closes back at or above it; t − p <
 *    reclaimBars. Trigger on bar t (`trigger`): close location CLV >= clvMin, a P-01 engulfing, or
 *    either (PA-04). The highest qualifying zone is used.
 *  - setup = ibfb (CB-09, CB-13b): a P-15 inside-bar false breakout on bar t whose break-bar low
 *    reaches a zone (low <= Z.high + touchTolAtr·ATR, close >= Z.low).
 *  - setup = volume (CR-13): a red breakout bar b closes below Z.low (close[b − 1] >= Z.low) on
 *    volume >= breakoutVolMult·VMA; the next weakBars bars trade below the VMA; bar t, within
 *    confirmWindow bars after them, is the first green bar on volume above the VMA closing back above
 *    Z.low.
 *  - context (all setups): none; ranging = confirmed-swing trend neither up nor down (PA-04);
 *    range = CB F-6 range regime at t (CB-10 defaults) with the zone overlapping its support band
 *    (CB-13); trend = confirmed-swing uptrend (CB-09). powerMove (PA-04): a PA D4 PowerMove down
 *    over the 5 bars before the first pierce bar.
 *  - Entry: market at the next open. Stop: stopBufferAtr·ATR below the spike low (PA-04: 1 ATR).
 *  - Target T-NEXT: near edge of the closest PA D4 zone above the entry (zones at t), else
 *    fallbackR·R; RR-GATE minRR.
 * ATR = Wilder ATR(atrPeriod) at bar t; VMA = SMA(volume, volumePeriod), current bar included.
 */
import type { Candle } from '@alertrade/core'
import type { Signal, StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import {
  atrOf,
  baseFrame,
  cbPatternsOf,
  finite,
  swingsOf,
  trendAt,
  type Frame,
} from './lib/frame.js'
import type { Zone } from './lib/levels.js'
import { closeLocation, powerMove } from './lib/pa-shapes.js'
import { bool, int, num, oneOf } from './lib/params.js'
import { nextLevelTarget, pivotZones } from './lib/pivot-zones.js'
import { boundaryBand, CB_RANGE_DEFAULTS, rangeBoundsAt } from './lib/range.js'
import { vmaOf } from './lib/volume.js'

const ID = 'F4-FALSE-BREAKOUT'
const SETUPS = ['level', 'ibfb', 'volume'] as const
const TRIGGERS = ['either', 'clv', 'engulfing'] as const
const CONTEXTS = ['none', 'ranging', 'range', 'trend'] as const

export const f4FalseBreakout: DocumentedStrategy = {
  id: ID,
  name: 'False breakout / trap fade (family F4)',
  family: 'F4',
  source: 'STRATEGY-CATALOG.md#2-families--test-the-idea-once-not-48-times',
  interval: '4h',
  warmupBars: 300,
  sides: ['long', 'short'],
  defaultParams: {
    setup: 'level',
    trigger: 'either',
    context: 'none',
    powerMove: false,
    swingLookback: 5,
    atrPeriod: 14,
    zoneLookback: 300,
    zoneClusterAtr: 0.5,
    zoneMinSwings: 2,
    zoneMinWidthAtr: 0.25,
    minPierceAtr: 0.1,
    maxPierceAtr: 1,
    reclaimBars: 1,
    clvMin: 0.75,
    touchTolAtr: 0.1,
    stopBufferAtr: 1,
    minRR: 2,
    fallbackR: 3,
    volumePeriod: 20,
    breakoutVolMult: 1.5,
    weakBars: 2,
    confirmWindow: 5,
  },
  description:
    '4H false-breakout fade: a bar trades more than 0.1 ATR (at most 1 ATR) below a support zone of ' +
    'at least 2 confirmed swing pivots, after closing at or above it the bar before, then closes ' +
    'back at or above the zone low with its close in the top quarter of its range (or as a bullish ' +
    'engulfing); buy the next open. Stop 1 ATR below the spike low; target the next support/' +
    'resistance zone above, taken only if it is at least 2R away (3R when there is none). Failed ' +
    'breakouts above resistance mirror for shorts.',
  paramDocs: {
    setup: {
      description:
        "'level' pierce-and-reclaim of an S/R zone (PA-04, CB-13a), 'ibfb' inside-bar false breakout at a zone (CB-09, CB-13b), 'volume' breakout-volume fakeout (CR-13).",
      values: SETUPS,
    },
    trigger: {
      description:
        "Level setup reclaim bar: 'clv' close location >= clvMin, 'engulfing' P-01/P-02, or 'either' (PA-04).",
      values: TRIGGERS,
    },
    context: {
      description:
        "'none'; 'ranging' swing trend (PA-04); 'range' CB F-6 regime with the zone at its boundary (CB-13); 'trend' with-trend (CB-09).",
      values: CONTEXTS,
      interpretation: true,
    },
    powerMove: {
      description: 'PA-04: a PA D4 PowerMove into the level over the 5 bars before the pierce.',
      sweep: '[false–true]',
    },
    swingLookback: {
      description: 'Bars each side of a swing pivot (zones, trend, range).',
      interpretation: true,
      sweep: '[3–10]',
    },
    atrPeriod: {
      description: 'Wilder ATR period for all ATR multiples (CB 14; PA 20).',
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
      description: 'Pivots needed for a zone, for the faded level and T-NEXT levels (PA D4).',
      interpretation: true,
    },
    zoneMinWidthAtr: {
      description: 'Zones are padded to at least this width, in ATR (PA D4).',
      interpretation: true,
    },
    minPierceAtr: {
      description: 'PA-04 minimum pierce beyond the zone, in ATR.',
      interpretation: true,
      sweep: '[0–0.5]',
    },
    maxPierceAtr: {
      description: 'PA-04 maximum pierce beyond the zone, in ATR (deeper = a real break).',
      interpretation: true,
      sweep: '[0.5–1.5]',
    },
    reclaimBars: {
      description: 'PA-04: bars from the first pierce to the reclaim close (1 = same bar).',
      interpretation: true,
      sweep: '[1–3]',
    },
    clvMin: {
      description: 'PA-04 close location of the reclaim bar (close near the high).',
      interpretation: true,
      sweep: '[0.6–0.9]',
    },
    touchTolAtr: {
      description: 'IBFB setup: F-4 touch tolerance of the break-bar wick to the zone, in ATR.',
      interpretation: true,
      sweep: '[0–0.3]',
    },
    stopBufferAtr: {
      description: 'Stop distance past the spike, in ATR (PA-04: 1; CB: 0.1; CR-13: 0.25).',
      sweep: '[0.5–2.0]',
    },
    minRR: { description: 'RR-GATE: minimum reward:risk to the target.', sweep: '[1.5–3]' },
    fallbackR: {
      description: 'Target in R when no level lies beyond the entry.',
      interpretation: true,
    },
    volumePeriod: {
      description: 'VMA period (volume SMA, current bar included) for the volume setup.',
      interpretation: true,
    },
    breakoutVolMult: {
      description: 'CR-13 step 1: breakout bar volume >= this × VMA.',
      interpretation: true,
      sweep: '[1.0–2.5]',
    },
    weakBars: {
      description: 'CR-13 step 2: bars after the breakout that must trade below the VMA.',
      interpretation: true,
      sweep: '[1–4]',
    },
    confirmWindow: {
      description: 'CR-13 step 3: bars after the weak bars in which the confirmation must come.',
      interpretation: true,
      sweep: '[2–10]',
    },
  },
  notes: [
    "Default = the catalog's canonical F4 rule with PA-04's numbers (0.1–1 ATR pierce, CLV >= 0.75 or engulfing, 1-bar reclaim, stop 1 ATR past the spike). PA-04's range context and PowerMove (its card default) and CB-13's range regime are switches, off by default: the cards disagree on context (range for PA-04 / CB-13, with-trend for CB-09, none for CR-13).",
    "The faded level must have been support: the bar before the pierce closed at or above the zone low (not in the cards; added so a breakout up through a zone from below doesn't count as a failed breakdown).",
    'Zones are PA D4 pivot zones from confirmed swings (market-zones.ts is not point-in-time). CB-13\'s "range boundary" is the range switch; liquidity pools (equal highs / lows) are not modelled.',
    "Targets are T-NEXT on the same zones for every setup. PA-04's second target / partial exit at T1 and CR-13's 'pre-breakout range low else 2R' target are not implemented; stopBufferAtr is shared by every setup (CR-13's 0.25 ATR and CB's 0.1 ATR are parameter changes).",
    "CR-13's filter use (cancelling F5 breakouts) is not a strategy; its fade is the volume setup. Its 'long red bar' is read as a red bar with volume above the VMA closing back through the level.",
    'IBFB triggers come from the core candlestick-bible detector (P-15/P-16, mother-bar break, close back inside the mother range).',
  ],
  onBar(ctx) {
    return trySide(ctx, true) ?? trySide(ctx, false)
  },
}

interface Trap {
  zone: Zone
  /** First bar beyond the level. */
  pierce: number
  /** Extreme of the false break (lowest low for longs). */
  spike: number
  kind: string
}

function zonesAt(ctx: StrategyContext, f: Frame, i: number): Zone[] {
  const p = ctx.params
  const atr = atrOf(f, int(p, 'atrPeriod', ID))[i]
  return pivotZones(swingsOf(f, int(p, 'swingLookback', ID)), i, atr, {
    lookback: int(p, 'zoneLookback', ID),
    clusterAtr: num(p, 'zoneClusterAtr', ID),
    minSwings: int(p, 'zoneMinSwings', ID),
    minWidthAtr: num(p, 'zoneMinWidthAtr', ID),
  })
}

/** Better of two traps for side `long`: the higher zone for longs, the lower for shorts. */
function better(a: Trap | null, b: Trap, long: boolean): Trap {
  if (a === null) return b
  return (long ? b.zone.low > a.zone.low : b.zone.high < a.zone.high) ? b : a
}

function trySide(ctx: StrategyContext, long: boolean): Signal | null {
  const p = ctx.params
  const f = baseFrame(ctx)
  const t = ctx.index
  const atr = atrOf(f, int(p, 'atrPeriod', ID))[t]
  if (!finite(atr) || atr <= 0 || t < 2) return null
  const setup = oneOf(p, 'setup', ID, SETUPS)
  const trap =
    setup === 'level'
      ? levelTrap(ctx, f, atr, long)
      : setup === 'ibfb'
        ? ibfbTrap(ctx, f, atr, long)
        : volumeTrap(ctx, f, long)
  if (trap === null || !contextOk(ctx, f, trap, atr, long)) return null

  const d = long ? 1 : -1
  const close = ctx.candles[t].close
  const stop = trap.spike - d * num(p, 'stopBufferAtr', ID) * atr
  const risk = (close - stop) * d
  if (!(risk > 0)) return null
  const pick = nextLevelTarget(
    zonesAt(ctx, f, t),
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
    tag: `${setup}-${trap.kind}${pick.fromLevel ? '' : '-fallback'}`,
  }
}

/** PA-04 pierce-and-reclaim of a zone, reclaim close on bar t. */
function levelTrap(ctx: StrategyContext, f: Frame, atr: number, long: boolean): Trap | null {
  const p = ctx.params
  const c: readonly Candle[] = f.candles
  const t = ctx.index
  const d = long ? 1 : -1
  const trigger = oneOf(p, 'trigger', ID, TRIGGERS)
  let kind: string | null = null
  if (trigger !== 'engulfing' && closeLocation(c[t], long) >= num(p, 'clvMin', ID)) kind = 'clv'
  else if (trigger !== 'clv' && cbPatternsOf(f)[t].some((m) => m.id === (long ? 'P-01' : 'P-02'))) {
    kind = 'engulfing'
  }
  if (kind === null) return null

  const minPierce = num(p, 'minPierceAtr', ID) * atr
  const maxPierce = num(p, 'maxPierceAtr', ID) * atr
  const reclaimBars = int(p, 'reclaimBars', ID)
  let best: Trap | null = null
  let spike = Number.NaN
  for (let pb = t; pb >= 1 && pb > t - reclaimBars; pb--) {
    const bar = c[pb]
    spike = Number.isNaN(spike)
      ? long
        ? bar.low
        : bar.high
      : long
        ? Math.min(spike, bar.low)
        : Math.max(spike, bar.high)
    for (const z of zonesAt(ctx, f, pb - 1)) {
      const level = long ? z.low : z.high
      if ((c[pb - 1].close - level) * d < 0) continue
      if ((c[t].close - level) * d < 0) continue
      const depth = (level - spike) * d
      if (!(depth > minPierce) || depth > maxPierce) continue
      let outside = true
      for (let k = pb; k < t; k++) if ((c[k].close - level) * d >= 0) outside = false
      if (!outside) continue
      best = better(best, { zone: z, pierce: pb, spike, kind }, long)
    }
  }
  return best
}

/** CB-09 inside-bar false breakout whose break-bar wick reaches a zone. */
function ibfbTrap(ctx: StrategyContext, f: Frame, atr: number, long: boolean): Trap | null {
  const t = ctx.index
  if (!cbPatternsOf(f)[t].some((m) => m.id === (long ? 'P-15' : 'P-16'))) return null
  const bar = f.candles[t]
  const tol = num(ctx.params, 'touchTolAtr', ID) * atr
  const spike = long ? bar.low : bar.high
  let best: Trap | null = null
  for (const z of zonesAt(ctx, f, t - 1)) {
    const touches = long
      ? spike <= z.high + tol && bar.close >= z.low
      : spike >= z.low - tol && bar.close <= z.high
    if (touches) best = better(best, { zone: z, pierce: t, spike, kind: 'ibfb' }, long)
  }
  return best
}

/** CR-13: loud breakout through the level, weak follow-through, loud close back through it at t. */
function volumeTrap(ctx: StrategyContext, f: Frame, long: boolean): Trap | null {
  const p = ctx.params
  const c: readonly Candle[] = f.candles
  const t = ctx.index
  const d = long ? 1 : -1
  const vma = vmaOf(f, int(p, 'volumePeriod', ID))
  const weak = int(p, 'weakBars', ID, 0)
  const window = int(p, 'confirmWindow', ID)
  const mult = num(p, 'breakoutVolMult', ID)
  /** Step 3 bar: closes in the trade direction on volume above the VMA. */
  const loud = (k: number): boolean => (c[k].close - c[k].open) * d > 0 && c[k].volume > vma[k]
  const back = (k: number, level: number): boolean => (c[k].close - level) * d > 0
  if (!finite(vma[t]) || !loud(t)) return null
  for (let b = t - weak - 1; b >= 1 && b >= t - weak - window; b--) {
    const bo = c[b]
    if (!((bo.close - bo.open) * d < 0 && finite(vma[b]) && bo.volume >= mult * vma[b])) continue
    let quiet = true
    for (let k = b + 1; k <= b + weak; k++) if (!(c[k].volume < vma[k])) quiet = false
    if (!quiet) continue
    let best: Trap | null = null
    for (const z of zonesAt(ctx, f, b - 1)) {
      const level = long ? z.low : z.high
      if ((c[b - 1].close - level) * d < 0 || (bo.close - level) * d >= 0) continue
      if (!back(t, level)) continue
      let first = true
      for (let k = b + weak + 1; k < t; k++) if (loud(k) && back(k, level)) first = false
      if (!first) continue
      let spike = long ? bo.low : bo.high
      for (let k = b; k <= t; k++)
        spike = long ? Math.min(spike, c[k].low) : Math.max(spike, c[k].high)
      best = better(best, { zone: z, pierce: b, spike, kind: 'volume' }, long)
    }
    if (best !== null) return best
  }
  return null
}

function contextOk(
  ctx: StrategyContext,
  f: Frame,
  trap: Trap,
  atr: number,
  long: boolean,
): boolean {
  const p = ctx.params
  const t = ctx.index
  if (bool(p, 'powerMove', ID) && !powerMove(f.candles, trap.pierce, atr, long)) return false
  const context = oneOf(p, 'context', ID, CONTEXTS)
  if (context === 'none') return true
  const swings = swingsOf(f, int(p, 'swingLookback', ID))
  if (context === 'ranging') return trendAt(swings, t) === 'ranging'
  if (context === 'trend') return trendAt(swings, t) === (long ? 'bullish' : 'bearish')
  const range = rangeBoundsAt(f.candles, swings, t, atr, CB_RANGE_DEFAULTS)
  if (range === null) return false
  const band = boundaryBand(range, long)
  return trap.zone.low <= band.high && trap.zone.high >= band.low
}
