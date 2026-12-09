/**
 * F6-COMPRESSION-BO — compression breakout at a level (STRATEGY-CATALOG.md family F6: CB-07,
 * PA-06, CR-10; PA-08, CR-05 and PA-09 do not fit, see notes). One canonical spec; card
 * differences are switches.
 *
 * Long (short is the mirror). A setup is decided at the close of bar s from bars <= s:
 *  - Direction (F-1 / CB-07): the last two confirmed Swing(swingLookback) highs and lows are rising,
 *    and the close moved >= trendMoveAtr·ATR up over the last trendMoveBars bars (CB-07's
 *    strong-trend proxy, applied to every setup).
 *  - Compression ending at s (setup):
 *      inside-bar  (CB-07) P-12 at s; the box is the mother bar (E-IB breaks the mother's range);
 *      box         (PA-06, PA D5) the last boxBars bars span <= boxHeightAtr·ATR with mean range
 *                  <= boxMeanRangeAtr·ATR; with maCatchup, SMA(maCatchupPeriod) >= box low −
 *                  maCatchupTolAtr·ATR;
 *      volume-base (CR-10) baseMinBars..baseMaxBars bars spanning <= baseRangeAtr·ATR with mean
 *                  volume below the VMA, right after a legInBars-bar leg-in of >= legInAtr·ATR
 *                  with >= legInVolBars up bars above their VMA (lib/compression.ts).
 *  - Level (requireLevel; CB-07 tip 3, PA D5 location, CR-10 "at a zone"): a PA D4 pivot zone
 *    within levelProximityAtr·ATR of the box. With breakRef = level and a zone reaching above the
 *    box, the order goes through the highest such zone (PA-06: max(box high, Z.high)); otherwise
 *    through the box high.
 *  - Order: buy-stop at that price, live for orderBars bars and cancelled once a bar trades below
 *    the box low (the other side) first. Emitted with expiryBars = 1 and re-emitted while live
 *    (lib/rolling-order.ts); the engine cannot cancel resting orders.
 *  - Stop: box low − stopBufferAtr·ATR.
 *  - Exit: target = T-NEXT on the same PA D4 zones above the entry, else fallbackR·R, RR-GATE
 *    minRR (CB-07, CR-10); or exit = trail: ATR(atrPeriod)×trailAtrMult trailing stop, no target,
 *    taken only if the nearest level above is >= minRR away (PA-06 TR-ATR(3) + obstacle gate).
 *  - volumeConfirm (CR-10 leg-out): the fill bar must close up with volume above its VMA, else the
 *    position is closed at the next open (see notes).
 *  - topDown: optional CB F-2 (1D trend = direction, 1W not opposite), checked at the order bar.
 *  ATR = Wilder ATR(atrPeriod) at the setup bar; VMA = SMA(volume, volumePeriod).
 */
import type { Candle } from '@alertrade/core'
import type { Signal, StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import { insideBarAt } from './lib/cb-triggers.js'
import { tightBox, volumeBase, type Box } from './lib/compression.js'
import { atrOf, baseFrame, finite, smaOf, swingsOf, trendAt, type Frame } from './lib/frame.js'
import { bool, int, num, oneOf } from './lib/params.js'
import { nextLevelTarget, paramKey, pivotZones, roomToNextLevel } from './lib/pivot-zones.js'
import { stopEntryLive } from './lib/rolling-order.js'
import { topDownAligned } from './lib/top-down.js'
import { vmaOf } from './lib/volume.js'

const ID = 'F6-COMPRESSION-BO'
const SETUPS = ['inside-bar', 'box', 'volume-base'] as const
const EXITS = ['target', 'trail'] as const
const BREAK_REFS = ['level', 'box'] as const

export const f6CompressionBo: DocumentedStrategy = {
  id: ID,
  name: 'Compression breakout at a level (family F6)',
  family: 'F6',
  source: 'STRATEGY-CATALOG.md#2-families--test-the-idea-once-not-48-times',
  interval: '4h',
  htfIntervals: ['1d', '1w'],
  warmupBars: 300,
  sides: ['long', 'short'],
  defaultParams: {
    setup: 'inside-bar',
    exit: 'target',
    breakRef: 'level',
    requireLevel: true,
    volumeConfirm: false,
    topDown: false,
    swingLookback: 5,
    atrPeriod: 14,
    trendMoveBars: 20,
    trendMoveAtr: 3,
    levelProximityAtr: 0.5,
    zoneLookback: 300,
    zoneClusterAtr: 0.5,
    zoneMinSwings: 2,
    zoneMinWidthAtr: 0.25,
    orderBars: 3,
    stopBufferAtr: 0.1,
    minRR: 2,
    fallbackR: 3,
    trailAtrMult: 3,
    boxBars: 10,
    boxHeightAtr: 1.5,
    boxMeanRangeAtr: 0.75,
    maCatchup: true,
    maCatchupPeriod: 20,
    maCatchupTolAtr: 0.25,
    baseMinBars: 3,
    baseMaxBars: 8,
    baseRangeAtr: 1.5,
    legInBars: 3,
    legInAtr: 2,
    legInVolBars: 2,
    volumePeriod: 20,
  },
  description:
    '4H compression breakout at a level: in an uptrend that has moved at least 3 ATR in 20 bars, ' +
    'an inside bar whose mother bar sits within 0.5 ATR of a support/resistance zone sets a ' +
    'buy-stop above the mother high (or above the zone, when the zone reaches higher), live for 3 ' +
    'bars and cancelled if the mother low trades first. Stop 0.1 ATR below the mother low; target ' +
    'the next confirmed swing level, taken only if it is at least 2R away (3R when there is none). ' +
    'Shorts mirror.',
  paramDocs: {
    setup: {
      description:
        "Compression: 'inside-bar' (CB-07), 'box' tight buildup (PA-06 / PA D5), 'volume-base' (CR-10).",
      values: SETUPS,
    },
    exit: {
      description:
        "'target' = T-NEXT + RR-GATE (CB-07, CR-10); 'trail' = ATR trailing stop, no target (PA-06 TR-ATR).",
      values: EXITS,
    },
    breakRef: {
      description:
        "Order price: 'level' = through the highest nearby zone when it reaches past the box (PA-06), else the box; 'box' = always the box edge (CB-07 E-IB, CR-10).",
      values: BREAK_REFS,
      interpretation: true,
    },
    requireLevel: {
      description:
        'The box must sit within levelProximityAtr·ATR of a pivot zone (CB-07 tip 3, PA-06, CR-10).',
    },
    volumeConfirm: {
      description:
        'CR-10 leg-out: the fill bar must close in the trade direction with volume > VMA, else exit next open.',
      interpretation: true,
    },
    topDown: {
      description: 'CB F-2 top-down: 1D trend = direction and 1W not opposite.',
      interpretation: true,
    },
    swingLookback: {
      description: 'Bars each side of a swing pivot (trend, zones, targets).',
      interpretation: true,
      sweep: '[3–10]',
    },
    atrPeriod: {
      description: 'Wilder ATR period for all ATR multiples and the trail (CB 14).',
      interpretation: true,
    },
    trendMoveBars: {
      description: 'CB-07 strongTrendBars: window of the strong-trend move.',
      interpretation: true,
      sweep: '[10–40]',
    },
    trendMoveAtr: {
      description: 'CB-07 strongTrendAtr: minimum net move over the window, in ATR.',
      interpretation: true,
      sweep: '[2–6]',
    },
    levelProximityAtr: {
      description: 'PA D5 location: the zone may lie this many ATR outside the box.',
      interpretation: true,
      sweep: '[0.25–1.0]',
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
      description: 'Pivots needed for a zone, for the level and T-NEXT levels (PA D4).',
      interpretation: true,
    },
    zoneMinWidthAtr: {
      description: 'Zones are padded to at least this width, in ATR (PA D4).',
      interpretation: true,
    },
    orderBars: {
      description: 'Bars the stop order stays live (CB-07 ibBars 3).',
      interpretation: true,
      sweep: '[1–5]',
    },
    stopBufferAtr: {
      description: 'Stop distance beyond the other side of the box, in ATR (CB 0.1; PA-06 1.0).',
      sweep: '[0–1.0]',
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
    boxBars: { description: 'PA D5 box length in bars.', interpretation: true, sweep: '[5–20]' },
    boxHeightAtr: {
      description: 'PA D5 maximum box height, in ATR.',
      interpretation: true,
      sweep: '[0.75–2.5]',
    },
    boxMeanRangeAtr: {
      description: 'PA D5 maximum mean bar range in the box, in ATR.',
      interpretation: true,
      sweep: '[0.5–1.0]',
    },
    maCatchup: { description: 'PA D5 20-MA catch-up for box setups.', sweep: '[false–true]' },
    maCatchupPeriod: { description: 'SMA period of the MA catch-up.' },
    maCatchupTolAtr: {
      description: 'MA catch-up tolerance, in ATR.',
      interpretation: true,
      sweep: '[0–0.5]',
    },
    baseMinBars: {
      description: 'CR-10 minimum base length.',
      interpretation: true,
      sweep: '[2–5]',
    },
    baseMaxBars: {
      description: 'CR-10 maximum base length.',
      interpretation: true,
      sweep: '[5–15]',
    },
    baseRangeAtr: {
      description: 'CR-10 maximum base range, in ATR.',
      interpretation: true,
      sweep: '[1–2.5]',
    },
    legInBars: { description: 'CR-10 leg-in length in bars.', interpretation: true },
    legInAtr: {
      description: 'CR-10 minimum leg-in move, in ATR.',
      interpretation: true,
      sweep: '[1.5–3]',
    },
    legInVolBars: {
      description: 'CR-10 leg-in bars of the leg colour with volume > VMA.',
      interpretation: true,
    },
    volumePeriod: {
      description: 'VMA period (volume SMA, current bar included).',
      interpretation: true,
    },
  },
  notes: [
    "Direction is F-1 swing structure plus CB-07's strong-move proxy for every setup. PA-06's stage filter (accumulation/advancing) and CR-10's drop-base-rally reversal case are not used: CR-10 is taken in the leg-in direction only (rally-base-rally, drop-base-drop).",
    "Orders are cancelled intrabar when the other side of the box trades first (PA-06 says on a close below the box; CB-08 implies intrabar); PA-06's 10-bar expiry is replaced by orderBars = 3 (CB-07).",
    "volumeConfirm approximates CR-10's leg-out check with the engine's stop entry: the trade is taken at the stop and closed at the next open if the fill bar does not close up on above-average volume. CR-10's close-beyond entry variant is not implemented.",
    "Levels are PA D4 pivot zones only. CB-07's SMA21 / Fib-band levels, PA-06's ascending-triangle variant and its 1-tick order offset are not implemented. PA-06's RewardToObstacle >= 0.8 is replaced by the shared minRR gate.",
    'PA-08 (LTF rejection inside an HTF buildup, entered before the break) needs a second timeframe and an anticipatory entry; CR-05 (marubozu momentum) and PA-09 are not compression setups. They are left to their own families / later waves.',
    "Partial exits and PA D6's trail-after-favourable-move rule are not modelled; the engine's ATR trail only ever tightens.",
  ],
  onBar(ctx) {
    const t = ctx.index
    const c = ctx.candles
    const orderBars = int(ctx.params, 'orderBars', ID)
    for (let s = t; s >= 0 && s > t - orderBars; s--) {
      const setup = setupAt(ctx, s)
      if (setup === null) continue
      if (!stopEntryLive(c, s, t, setup.long, setup.entry, setup.cancel)) continue
      if (
        bool(ctx.params, 'topDown', ID) &&
        !topDownAligned(ctx, setup.long, int(ctx.params, 'swingLookback', ID))
      ) {
        continue
      }
      const out: Signal = {
        side: setup.long ? 'long' : 'short',
        entry: 'stop',
        price: setup.entry,
        stop: setup.stop,
        expiryBars: 1,
        tag: setup.tag,
      }
      if (setup.target !== undefined) out.target = setup.target
      else
        out.trailing = {
          type: 'atr',
          multiple: num(ctx.params, 'trailAtrMult', ID),
          period: int(ctx.params, 'atrPeriod', ID),
        }
      return out
    }
    return null
  },
  manage(ctx) {
    const pos = ctx.position
    if (pos === null || !bool(ctx.params, 'volumeConfirm', ID)) return null
    const bar = ctx.candles[ctx.index]
    if (bar.openTime !== pos.entryTime) return null
    const vma = vmaOf(baseFrame(ctx), int(ctx.params, 'volumePeriod', ID))[ctx.index]
    const d = pos.side === 'long' ? 1 : -1
    const ok = (bar.close - bar.open) * d > 0 && finite(vma) && bar.volume > vma
    return ok ? null : { action: 'close', reason: 'no-volume-confirmation' }
  },
}

interface Setup {
  long: boolean
  entry: number
  cancel: number
  stop: number
  target?: number
  tag: string
}

/** Setup decided at the close of bar s from bars <= s (cached per bar; null = none). */
function setupAt(ctx: StrategyContext, s: number): Setup | null {
  const f = baseFrame(ctx)
  const cache = f.memo(`f6-setups:${paramKey(ctx.params)}`, () => new Map<number, Setup | null>())
  let hit = cache.get(s)
  if (hit === undefined) {
    hit = computeSetup(ctx, f, s)
    cache.set(s, hit)
  }
  return hit
}

function computeSetup(ctx: StrategyContext, f: Frame, s: number): Setup | null {
  const p = ctx.params
  const c = f.candles
  const atr = atrOf(f, int(p, 'atrPeriod', ID))[s]
  if (!finite(atr) || atr <= 0) return null
  const swings = swingsOf(f, int(p, 'swingLookback', ID))
  const trend = trendAt(swings, s)
  if (trend !== 'bullish' && trend !== 'bearish') return null
  const long = trend === 'bullish'
  const d = long ? 1 : -1

  const moveBars = int(p, 'trendMoveBars', ID)
  if (s - moveBars < 0) return null
  if ((c[s].close - c[s - moveBars].close) * d < num(p, 'trendMoveAtr', ID) * atr) return null

  const setup = oneOf(p, 'setup', ID, SETUPS)
  const box = compression(ctx, f, s, setup, atr, long)
  if (box === null) return null

  const prox = num(p, 'levelProximityAtr', ID) * atr
  const zones = pivotZones(swings, s, atr, {
    lookback: int(p, 'zoneLookback', ID),
    clusterAtr: num(p, 'zoneClusterAtr', ID),
    minSwings: int(p, 'zoneMinSwings', ID),
    minWidthAtr: num(p, 'zoneMinWidthAtr', ID),
  }).filter((z) => z.high >= box.low - prox && z.low <= box.high + prox)
  if (bool(p, 'requireLevel', ID) && zones.length === 0) return null

  let entry = long ? box.high : box.low
  let throughLevel = false
  if (oneOf(p, 'breakRef', ID, BREAK_REFS) === 'level') {
    for (const z of zones) {
      const edge = long ? z.high : z.low
      if ((edge - entry) * d > 0) {
        entry = edge
        throughLevel = true
      }
    }
  }
  const cancel = long ? box.low : box.high
  const stop = cancel - d * num(p, 'stopBufferAtr', ID) * atr
  const risk = (entry - stop) * d
  if (!(risk > 0)) return null

  const levels = pivotZones(swings, s, atr, {
    lookback: int(p, 'zoneLookback', ID),
    clusterAtr: num(p, 'zoneClusterAtr', ID),
    minSwings: int(p, 'zoneMinSwings', ID),
    minWidthAtr: num(p, 'zoneMinWidthAtr', ID),
  })
  const minRR = num(p, 'minRR', ID)
  const base = `${setup}-${throughLevel ? 'level' : 'box'}`
  if (oneOf(p, 'exit', ID, EXITS) === 'trail') {
    if (!roomToNextLevel(levels, entry, risk, long, minRR)) return null
    return { long, entry, cancel, stop, tag: `${base}-trail` }
  }
  const pick = nextLevelTarget(levels, entry, risk, long, minRR, num(p, 'fallbackR', ID))
  if (pick === null) return null
  return {
    long,
    entry,
    cancel,
    stop,
    target: pick.target,
    tag: `${base}${pick.fromLevel ? '' : '-fallback'}`,
  }
}

function compression(
  ctx: StrategyContext,
  f: Frame,
  s: number,
  setup: (typeof SETUPS)[number],
  atr: number,
  long: boolean,
): Box | null {
  const p = ctx.params
  const c: readonly Candle[] = f.candles
  if (setup === 'inside-bar') {
    if (!insideBarAt(f, s)) return null
    return { low: c[s - 1].low, high: c[s - 1].high, start: s - 1, end: s }
  }
  if (setup === 'box') {
    const box = tightBox(c, atr, s, {
      bars: int(p, 'boxBars', ID),
      heightAtr: num(p, 'boxHeightAtr', ID),
      meanRangeAtr: num(p, 'boxMeanRangeAtr', ID),
    })
    if (box === null) return null
    if (bool(p, 'maCatchup', ID)) {
      const ma = smaOf(f, int(p, 'maCatchupPeriod', ID))[s]
      const tol = num(p, 'maCatchupTolAtr', ID) * atr
      if (!finite(ma) || (long ? ma < box.low - tol : ma > box.high + tol)) return null
    }
    return box
  }
  return volumeBase(c, atr, vmaOf(f, int(p, 'volumePeriod', ID)), s, long, {
    minBars: int(p, 'baseMinBars', ID),
    maxBars: int(p, 'baseMaxBars', ID),
    rangeAtr: num(p, 'baseRangeAtr', ID),
    legBars: int(p, 'legInBars', ID),
    legAtr: num(p, 'legInAtr', ID),
    legVolBars: int(p, 'legInVolBars', ID, 0),
  })
}
