/**
 * F5-BREAKOUT-RETEST — close through a level, retest of the flipped level, rejection (STRATEGY-
 * CATALOG.md family F5: PA-11, CB-12, CR-08, CB-08; PA-07 is covered by F6's box setup). One
 * canonical spec; card differences are switches. Defaults are PA-11's numbers.
 *
 * Long (short is the mirror):
 *  - Breakout at bar b: a PA D4 pivot zone Z knowable at b − 1 (>= zoneMinSwings confirmed pivots in
 *    zoneLookback bars, clustered within zoneClusterAtr·ATR, padded to zoneMinWidthAtr·ATR) with
 *    close[b − 1] <= Z.high and close[b] >= Z.high + breakCloseAtr·ATR (PA-11, CB-08, CB-12); the
 *    highest broken zone is used. breakoutVolume (CR-08 / CR-13): bar b is up with volume > VMA.
 *  - Retest within retestBars bars after b (PA-11 window), scanned bar by bar up to the current bar:
 *    a bar r with low <= Z.high + touchTolAtr·ATR and close >= Z.low, after price has moved >=
 *    minExcursionAtr·ATR above Z.high since b. The setup dies on a close below
 *    Z.low − failCloseAtr·ATR first. Only the first trigger per breakout is traded.
 *  - Trigger on the retest bar (trigger):
 *      rejection   (PA-11, CB-12) P-08 pin bar and/or P-01 engulfing (pattern) on bar r;
 *      close-back  (CR-08) bar r closes back above Z.high;
 *      inside-bar  (CB-08) bar r is the mother of a P-12 inside bar at r + 1.
 *  - Entry: market at the next open (rejection, close-back); inside-bar: buy-stop above the mother
 *    high for orderBars bars, cancelled once the mother low trades first (lib/rolling-order.ts).
 *  - Stop: stopBufferAtr·ATR beyond the farther of the trigger's extreme and Z.low (stopAnchor;
 *    PA-11: Z.low − 1·ATR).
 *  - Exit: T-NEXT on the same PA D4 zones above the entry, else fallbackR·R, RR-GATE minRR; or
 *    exit = trail: ATR trailing stop, no target, if the nearest level is >= minRR away.
 *  ATR = Wilder ATR(atrPeriod); VMA = SMA(volume, volumePeriod).
 */
import type { Candle } from '@alertrade/core'
import type { Signal, StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import { insideBarAt, REJECTION_PATTERNS, rejectionAt } from './lib/cb-triggers.js'
import { atrOf, baseFrame, finite, swingsOf, type Frame } from './lib/frame.js'
import type { Zone } from './lib/levels.js'
import { bool, int, num, oneOf } from './lib/params.js'
import { nextLevelTarget, paramKey, pivotZones, roomToNextLevel } from './lib/pivot-zones.js'
import { stopEntryLive } from './lib/rolling-order.js'
import { vmaOf } from './lib/volume.js'

const ID = 'F5-BREAKOUT-RETEST'
const TRIGGERS = ['rejection', 'close-back', 'inside-bar'] as const
const EXITS = ['target', 'trail'] as const
const STOP_ANCHORS = ['farther', 'zone', 'pattern'] as const

export const f5BreakoutRetest: DocumentedStrategy = {
  id: ID,
  name: 'Breakout and retest of the flipped level (family F5)',
  family: 'F5',
  source: 'STRATEGY-CATALOG.md#2-families--test-the-idea-once-not-48-times',
  interval: '4h',
  warmupBars: 300,
  sides: ['long', 'short'],
  defaultParams: {
    trigger: 'rejection',
    pattern: 'either',
    exit: 'target',
    breakoutVolume: false,
    swingLookback: 5,
    atrPeriod: 14,
    zoneLookback: 300,
    zoneClusterAtr: 0.5,
    zoneMinSwings: 2,
    zoneMinWidthAtr: 0.25,
    breakCloseAtr: 0.25,
    minExcursionAtr: 1,
    retestBars: 20,
    touchTolAtr: 0.25,
    failCloseAtr: 1,
    volumePeriod: 20,
    orderBars: 3,
    stopAnchor: 'farther',
    stopBufferAtr: 1,
    minRR: 2,
    fallbackR: 3,
    trailAtrMult: 3,
  },
  description:
    '4H breakout and retest: a close at least 0.25 ATR above a support/resistance zone, a move of ' +
    'at least 1 ATR away, then within 20 bars a pullback that touches the broken zone and prints a ' +
    'bullish pin bar or engulfing bar; buy the next open. Stop 1 ATR below the farther of the ' +
    'pattern low and the zone; target the next confirmed swing level, taken only if it is at least ' +
    '2R away (3R when there is none). The setup dies on a close more than 1 ATR back below the ' +
    'zone. Shorts mirror.',
  paramDocs: {
    trigger: {
      description:
        "Retest trigger: 'rejection' pin/engulfing (PA-11, CB-12), 'close-back' (CR-08), 'inside-bar' break (CB-08).",
      values: TRIGGERS,
    },
    pattern: {
      description:
        'Rejection candle: P-08/P-09 pin bar, P-01/P-02 engulfing, or either (pin preferred).',
      values: REJECTION_PATTERNS,
    },
    exit: {
      description:
        "'target' = T-NEXT + RR-GATE (CB-12, CR-08); 'trail' = ATR trailing stop, no target (PA-11 TR-ATR(3)).",
      values: EXITS,
    },
    breakoutVolume: {
      description:
        'CR-08 / CR-13 breakout quality: the breakout bar closes in the direction with volume > VMA.',
      interpretation: true,
    },
    swingLookback: {
      description: 'Bars each side of a swing pivot (zones, targets).',
      interpretation: true,
      sweep: '[3–10]',
    },
    atrPeriod: {
      description: 'Wilder ATR period for all ATR multiples and the trail.',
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
        'Pivots needed for a zone, for the broken level and T-NEXT levels (PA D4; CB-08 levelMinTouches 2).',
      interpretation: true,
      sweep: '[2–4]',
    },
    zoneMinWidthAtr: {
      description: 'Zones are padded to at least this width, in ATR (PA D4).',
      interpretation: true,
    },
    breakCloseAtr: {
      description: 'Breakout close beyond the zone, in ATR (PA-11, CB-08, CB-12: 0.25).',
      interpretation: true,
      sweep: '[0–0.5]',
    },
    minExcursionAtr: {
      description: 'PA-11: move away from the zone before the retest, in ATR.',
      interpretation: true,
      sweep: '[0.5–2.0]',
    },
    retestBars: {
      description: 'Bars after the breakout in which the retest trigger must come (PA-11 20).',
      interpretation: true,
      sweep: '[5–40]',
    },
    touchTolAtr: {
      description: 'Retest touch tolerance above the zone, in ATR (PA-11, CR-08: 0.25).',
      interpretation: true,
      sweep: '[0.1–0.5]',
    },
    failCloseAtr: {
      description: 'PA-11: a close this many ATR back through the zone kills the setup.',
      interpretation: true,
    },
    volumePeriod: {
      description: 'VMA period (volume SMA, current bar included).',
      interpretation: true,
    },
    orderBars: {
      description: 'Bars the inside-bar stop order stays live (CB-08 ibBars 3).',
      interpretation: true,
      sweep: '[1–5]',
    },
    stopAnchor: {
      description:
        "Stop anchor: 'farther' of trigger extreme and zone (default), 'zone' (PA-11), 'pattern' (CB-12, CR-08, CB-08).",
      values: STOP_ANCHORS,
      interpretation: true,
    },
    stopBufferAtr: {
      description: 'Stop distance beyond the anchor, in ATR (PA-11: 1).',
      sweep: '[0.5–2.0]',
    },
    minRR: {
      description: 'RR-GATE: minimum reward:risk to the target / nearest level.',
      sweep: '[1.5–3]',
    },
    fallbackR: {
      description: 'Target in R when no level lies beyond the entry.',
      interpretation: true,
    },
    trailAtrMult: {
      description: 'ATR multiple of the trailing stop when exit = trail (PA TR-ATR 3).',
      sweep: '[2–5]',
    },
  },
  notes: [
    "Levels are horizontal PA D4 pivot zones only. CR-08's descending trendline / triangle edge is not built, and CB-12's range precondition (F-6 range height) is not checked: any zone of >= 2 pivots can be broken.",
    "PA-11's X-SWING target at the post-breakout high becomes T-NEXT on PA D4 zones (>= zoneMinSwings confirmed pivots, as for the broken level), so the post-breakout high is a target only once it is part of a confirmed zone. PA-11's stage-based choice of the trail is not modelled; exit = trail is a switch.",
    "Rejection triggers come from the core candlestick-bible detector (P-08/P-09, P-01/P-02); PA's T_bull set (piercing, tweezer, morning star) and StrongRejection are left out.",
    "CB-08's ibWindow (mother = the breakout bar or one of the next bars) is replaced by the shared retest rule: the mother must be a retest bar after the minimum excursion. Set minExcursionAtr = 0 to let the breakout bar's successor act as mother.",
    'CB-12 voids a retest on a close 0.5 ATR back inside the range; the shared rule uses failCloseAtr (PA-11: 1 ATR beyond the zone). Inside-bar orders are cancelled intrabar when the mother low trades first.',
    "PA-07 (post-breakout buildup on the flipped level) is a compression breakout and is left to F6's box setup. CR-08's stop-on-break entry variant is not implemented.",
  ],
  onBar(ctx) {
    const p = ctx.params
    const t = ctx.index
    const trigger = oneOf(p, 'trigger', ID, TRIGGERS)
    const retestBars = int(p, 'retestBars', ID)
    const orderBars = int(p, 'orderBars', ID)
    const oldest = t - retestBars - (trigger === 'inside-bar' ? orderBars : 0)
    for (let b = t - 1; b >= 1 && b >= oldest; b--) {
      const bo = breakoutAt(ctx, b)
      if (bo === null) continue
      const s = firstSetup(ctx, bo, trigger, t)
      if (s < 0) continue
      const signal =
        trigger === 'inside-bar'
          ? t - s < orderBars
            ? insideBarSignal(ctx, bo, s)
            : null
          : s === t
            ? marketSignal(ctx, bo, trigger)
            : null
      if (signal !== null) return signal
    }
    return null
  },
}

interface Breakout {
  b: number
  long: boolean
  zone: Zone
  /** ATR at the breakout bar. */
  atr: number
}

/** Breakout decided at the close of bar b from bars <= b (cached per bar; null = none). */
function breakoutAt(ctx: StrategyContext, b: number): Breakout | null {
  const f = baseFrame(ctx)
  const cache = f.memo(
    `f5-breakouts:${paramKey(ctx.params)}`,
    () => new Map<number, Breakout | null>(),
  )
  let hit = cache.get(b)
  if (hit === undefined) {
    hit = computeBreakout(ctx, f, b)
    cache.set(b, hit)
  }
  return hit
}

function computeBreakout(ctx: StrategyContext, f: Frame, b: number): Breakout | null {
  const p = ctx.params
  const c = f.candles
  const atrs = atrOf(f, int(p, 'atrPeriod', ID))
  const atrPrev = atrs[b - 1]
  const atr = atrs[b]
  if (!finite(atrPrev, atr) || atrPrev <= 0 || atr <= 0) return null
  const zones = pivotZones(swingsOf(f, int(p, 'swingLookback', ID)), b - 1, atrPrev, {
    lookback: int(p, 'zoneLookback', ID),
    clusterAtr: num(p, 'zoneClusterAtr', ID),
    minSwings: int(p, 'zoneMinSwings', ID),
    minWidthAtr: num(p, 'zoneMinWidthAtr', ID),
  })
  const brk = num(p, 'breakCloseAtr', ID) * atr
  const prev = c[b - 1].close
  const close = c[b].close
  let up: Zone | null = null
  let down: Zone | null = null
  for (const z of zones) {
    if (prev <= z.high && close >= z.high + brk && (up === null || z.high > up.high)) up = z
    if (prev >= z.low && close <= z.low - brk && (down === null || z.low < down.low)) down = z
  }
  const zone = up ?? down
  if (zone === null) return null
  const long = up !== null
  if (bool(p, 'breakoutVolume', ID)) {
    const vma = vmaOf(f, int(p, 'volumePeriod', ID))[b]
    const d = long ? 1 : -1
    if ((close - c[b].open) * d <= 0 || !finite(vma) || !(c[b].volume > vma)) return null
  }
  return { b, long, zone, atr }
}

/**
 * Bar of the first trigger after breakout `bo`, scanning bars (bo.b, t] only: the retest bar for
 * market triggers, the inside bar (mother = retest bar) for 'inside-bar'. -1 when the setup has no
 * trigger yet, died on a fail close, or the retest window passed.
 */
function firstSetup(
  ctx: StrategyContext,
  bo: Breakout,
  trigger: (typeof TRIGGERS)[number],
  t: number,
): number {
  const p = ctx.params
  const f = baseFrame(ctx)
  const c: readonly Candle[] = f.candles
  const atrs = atrOf(f, int(p, 'atrPeriod', ID))
  const { long, zone } = bo
  const d = long ? 1 : -1
  const level = long ? zone.high : zone.low
  const back = long ? zone.low : zone.high
  const fail = back - d * num(p, 'failCloseAtr', ID) * bo.atr
  const minExcursion = num(p, 'minExcursionAtr', ID) * bo.atr
  const tolAtr = num(p, 'touchTolAtr', ID)
  const pattern = oneOf(p, 'pattern', ID, REJECTION_PATTERNS)
  let excursion = (long ? c[bo.b].high : c[bo.b].low) - level
  excursion *= d
  const last = Math.min(t, bo.b + int(p, 'retestBars', ID))
  for (let r = bo.b + 1; r <= last; r++) {
    const bar = c[r]
    if ((bar.close - fail) * d < 0) return -1
    const tol = tolAtr * atrs[r]
    const touch =
      excursion >= minExcursion &&
      (long ? bar.low <= level + tol : bar.high >= level - tol) &&
      (bar.close - back) * d >= 0
    if (touch) {
      if (trigger === 'rejection' && rejectionAt(f, r, long, pattern) !== null) return r
      if (trigger === 'close-back' && (bar.close - level) * d > 0) return r
      if (trigger === 'inside-bar' && r + 1 <= t && insideBarAt(f, r + 1)) return r + 1
    }
    excursion = Math.max(excursion, ((long ? bar.high : bar.low) - level) * d)
  }
  return -1
}

function marketSignal(
  ctx: StrategyContext,
  bo: Breakout,
  trigger: 'rejection' | 'close-back',
): Signal | null {
  const p = ctx.params
  const f = baseFrame(ctx)
  const t = ctx.index
  const bar = ctx.candles[t]
  let extreme = bo.long ? bar.low : bar.high
  let kind: string = trigger
  if (trigger === 'rejection') {
    const rej = rejectionAt(f, t, bo.long, oneOf(p, 'pattern', ID, REJECTION_PATTERNS))
    if (rej === null) return null
    extreme = rej.extreme
    kind = rej.kind
  }
  return finish(ctx, bo, t, bar.close, extreme, 'market', kind)
}

function insideBarSignal(ctx: StrategyContext, bo: Breakout, s: number): Signal | null {
  const c = ctx.candles
  const mother = c[s - 1]
  const entry = bo.long ? mother.high : mother.low
  const cancel = bo.long ? mother.low : mother.high
  if (!stopEntryLive(c, s, ctx.index, bo.long, entry, cancel)) return null
  return finish(ctx, bo, s, entry, cancel, 'stop', 'inside-bar')
}

/** Stop, target and signal; ATR and levels are taken at bar `at` (the trigger / setup bar). */
function finish(
  ctx: StrategyContext,
  bo: Breakout,
  at: number,
  entry: number,
  extreme: number,
  type: 'market' | 'stop',
  kind: string,
): Signal | null {
  const p = ctx.params
  const f = baseFrame(ctx)
  const long = bo.long
  const d = long ? 1 : -1
  const atr = atrOf(f, int(p, 'atrPeriod', ID))[at]
  if (!finite(atr) || atr <= 0) return null
  const edge = long ? bo.zone.low : bo.zone.high
  const anchorKind = oneOf(p, 'stopAnchor', ID, STOP_ANCHORS)
  const anchor =
    anchorKind === 'zone'
      ? edge
      : anchorKind === 'pattern'
        ? extreme
        : long
          ? Math.min(extreme, edge)
          : Math.max(extreme, edge)
  const stop = anchor - d * num(p, 'stopBufferAtr', ID) * atr
  const risk = (entry - stop) * d
  if (!(risk > 0)) return null
  const levels = pivotZones(swingsOf(f, int(p, 'swingLookback', ID)), at, atr, {
    lookback: int(p, 'zoneLookback', ID),
    clusterAtr: num(p, 'zoneClusterAtr', ID),
    minSwings: int(p, 'zoneMinSwings', ID),
    minWidthAtr: num(p, 'zoneMinWidthAtr', ID),
  })
  const minRR = num(p, 'minRR', ID)
  const out: Signal = { side: long ? 'long' : 'short', entry: type, stop }
  if (type === 'stop') {
    out.price = entry
    out.expiryBars = 1
  }
  if (oneOf(p, 'exit', ID, EXITS) === 'trail') {
    if (!roomToNextLevel(levels, entry, risk, long, minRR)) return null
    out.trailing = {
      type: 'atr',
      multiple: num(p, 'trailAtrMult', ID),
      period: int(p, 'atrPeriod', ID),
    }
    out.tag = `${kind}-retest-trail`
    return out
  }
  const pick = nextLevelTarget(levels, entry, risk, long, minRR, num(p, 'fallbackR', ID))
  if (pick === null) return null
  out.target = pick.target
  out.tag = `${kind}-retest${pick.fromLevel ? '' : '-fallback'}`
  return out
}
