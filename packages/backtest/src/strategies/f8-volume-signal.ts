/**
 * F8-VOLUME-SIGNAL — confused-volume bar, then the next bar decides (STRATEGY-CATALOG.md family
 * F8: CR-11, CR-12). One canonical spec; the `mode` switch picks the card.
 *
 * Confused bar c (crypto-part1 "confused volume"): volume >= volMult·VMA and body <=
 * bodyMax·range. Trend at c = the last two confirmed Swing(swingLookback) highs and lows (up = both
 * rising, down = both falling). In an UPTREND a RED confused bar (mirror: a GREEN confused bar in a
 * downtrend) sets up:
 *  - reversal (CR-11 variant b): bar c + 1 is red with volume > VMA → short at the next open.
 *    Stop: stopBufferAtr·ATR above the highest high of the last reversalStopBars bars. Target:
 *    targetR·R, or the near edge of the closest PA D4 zone below if that is closer and >=
 *    minLevelR·R away.
 *  - continuation (CR-12 variant 1): bar c + 1 trades below the VMA → long at the next open after
 *    the first bar in c + 1 .. c + triggerWindow that closes above the confused bar's high. Stop:
 *    stopBufferAtr·ATR below the lower of the lowest low since c and the last confirmed swing low.
 *    Target: the last confirmed swing high if it is >= minLevelR·R away, else targetR·R.
 *  - both (default): either branch, whichever bar c + 1 picks (volume above vs below the VMA, so
 *    they never both fire on one confused bar). Confused bars in the window are tried newest
 *    first; the first one that gives a signal at t is used.
 *  - exhaustion (CR-11 variant a): after a downtrend (trend down at c, or close[c] <= close[c −
 *    declineBars] − declineAtr·ATR) a RED confused bar → long at the next open after the first bar
 *    in c + 1 .. c + confirmWindow that closes above its high; stop below the confused bar's low;
 *    target as for reversal. Mirror after an uptrend.
 * Entries fill at the next open; R and targets are measured from the signal close.
 * VMA = SMA(volume, volumePeriod) including the bar; ATR = Wilder ATR(atrPeriod) at the signal bar.
 */
import type { Candle } from '@alertrade/core'
import type { Signal, StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import {
  atrOf,
  baseFrame,
  finite,
  lastConfirmed,
  swingsOf,
  trendAt,
  type Frame,
} from './lib/frame.js'
import { nearestBeyond } from './lib/levels.js'
import { int, num, oneOf } from './lib/params.js'
import { pivotZones } from './lib/pivot-zones.js'
import { vmaOf } from './lib/volume.js'

const ID = 'F8-VOLUME-SIGNAL'
const MODES = ['both', 'reversal', 'continuation', 'exhaustion'] as const
type Mode = (typeof MODES)[number]

export const f8VolumeSignal: DocumentedStrategy = {
  id: ID,
  name: 'Confused-volume reversal / continuation (family F8)',
  family: 'F8',
  source: 'STRATEGY-CATALOG.md#2-families--test-the-idea-once-not-48-times',
  interval: '15m',
  warmupBars: 100,
  sides: ['long', 'short'],
  defaultParams: {
    mode: 'both',
    swingLookback: 5,
    atrPeriod: 14,
    volumePeriod: 20,
    volMult: 1.5,
    bodyMax: 0.35,
    triggerWindow: 5,
    confirmWindow: 3,
    reversalStopBars: 5,
    declineBars: 10,
    declineAtr: 2,
    stopBufferAtr: 0.25,
    targetR: 2,
    minLevelR: 1.5,
    zoneLookback: 300,
    zoneClusterAtr: 0.5,
    zoneMinSwings: 2,
    zoneMinWidthAtr: 0.25,
  },
  description:
    '15m confused volume: in an uptrend (rising confirmed swing highs and lows), a red bar with a ' +
    'small body (<= 35% of its range) on volume >= 1.5x its 20-bar average lets the next bar decide. ' +
    'If the next bar is red on above-average volume, short the following open (stop above the ' +
    '5-bar high, target 2R or a nearer support zone >= 1.5R away). If the next bar trades on ' +
    "below-average volume, buy the next open after the first close above the confused bar's high " +
    'within 5 bars (stop under the low since the confused bar or the last swing low, target the last ' +
    'swing high if >= 1.5R away, else 2R). Downtrends mirror with a green confused bar.',
  paramDocs: {
    mode: {
      description:
        "'both' = the next bar decides (CR-11 b and CR-12 1 together); 'reversal' CR-11 b; 'continuation' CR-12 1; 'exhaustion' CR-11 a.",
      values: MODES,
      interpretation: true,
    },
    swingLookback: {
      description: 'Bars each side of a swing pivot (trend, swing stop and target).',
      interpretation: true,
    },
    atrPeriod: { description: 'Wilder ATR period for buffers.', interpretation: true },
    volumePeriod: {
      description: 'VMA period (volume SMA, current bar included).',
      interpretation: true,
    },
    volMult: {
      description: 'Confused bar: volume >= this × VMA.',
      interpretation: true,
      sweep: '[1.2–3.0]',
    },
    bodyMax: {
      description: 'Confused bar: body <= this × range.',
      interpretation: true,
      sweep: '[0.2–0.5]',
    },
    triggerWindow: {
      description: 'CR-12: bars after the confused bar for the close above its high.',
      interpretation: true,
      sweep: '[2–8]',
    },
    confirmWindow: {
      description: 'CR-11 a: bars after the confused bar for the close above its high.',
      interpretation: true,
      sweep: '[1–5]',
    },
    reversalStopBars: {
      description: 'CR-11 b: the stop goes above the highest high of this many bars.',
      interpretation: true,
    },
    declineBars: {
      description: 'CR-11 a "after a downtrend": close change measured over this many bars.',
      interpretation: true,
    },
    declineAtr: {
      description: 'CR-11 a "after a downtrend": minimum fall over declineBars, in ATR.',
      interpretation: true,
    },
    stopBufferAtr: {
      description: 'Stop buffer beyond the stop level, in ATR (crypto-part1 default).',
      interpretation: true,
    },
    targetR: {
      description: 'Fixed target in R (CR-11, CR-12).',
      interpretation: true,
      sweep: '[1.5–3]',
    },
    minLevelR: {
      description:
        'A zone (CR-11) or swing-high (CR-12) target is used only if at least this many R away.',
      interpretation: true,
    },
    zoneLookback: {
      description: 'Bars of pivot history for the CR-11 zone target.',
      interpretation: true,
    },
    zoneClusterAtr: {
      description: 'Pivots within this many ATR form one zone (PA D4).',
      interpretation: true,
    },
    zoneMinSwings: {
      description: 'Pivots needed for a target zone (PA D4).',
      interpretation: true,
    },
    zoneMinWidthAtr: {
      description: 'Target zones are padded to at least this width, in ATR (PA D4).',
      interpretation: true,
    },
  },
  notes: [
    "Default mode = both, from the source: crypto-part1's red flag 9 says the confused bar reads both ways in a trend and that CR-11 and CR-12 'have to be tested together and judged on net expectancy'. Both cards default to the in-trend case (CR-11 variant b, CR-12 variant 1), which are the two outcomes of the same bar.",
    'Timeframe 15m: both cards name it (CR-11 tf 15m, CR-12 tf 15m). No time stop: neither card states one.',
    "CR-11's require_inclining option, CR-12's variant 2 (inclining green volume) and its trailing-stop exit, and the ambiguous p. 108 side note are not implemented.",
    'Trend is confirmed swing structure on the signal timeframe, checked at the confused bar only; the CR-12 setup is not cancelled by a later close below the confused bar.',
    "Zones for the CR-11 target are PA D4 pivot zones from confirmed swings (market-zones.ts is not point-in-time). Volume is the traded venue's own (Binance), as the author asks.",
  ],
  onBar(ctx) {
    const mode = oneOf(ctx.params, 'mode', ID, MODES)
    const p = ctx.params
    const f = baseFrame(ctx)
    const t = ctx.index
    const atr = atrOf(f, int(p, 'atrPeriod', ID))[t]
    if (!finite(atr) || atr <= 0) return null
    const window =
      mode === 'exhaustion'
        ? int(p, 'confirmWindow', ID)
        : mode === 'reversal'
          ? 1
          : int(p, 'triggerWindow', ID)
    for (let cb = t - 1; cb >= 1 && cb >= t - window; cb--) {
      const signal = fromConfused(ctx, f, mode, cb, atr)
      if (signal !== null) return signal
    }
    return null
  },
}

function isConfused(c: Candle, vma: number, volMult: number, bodyMax: number): boolean {
  const range = c.high - c.low
  return (
    range > 0 &&
    finite(vma) &&
    vma > 0 &&
    c.volume >= volMult * vma &&
    Math.abs(c.close - c.open) <= bodyMax * range
  )
}

/** The signal at bar t that confused bar `cb` produces in `mode`, or null. */
function fromConfused(
  ctx: StrategyContext,
  f: Frame,
  mode: Mode,
  cb: number,
  atr: number,
): Signal | null {
  const p = ctx.params
  const c: readonly Candle[] = f.candles
  const t = ctx.index
  const vma = vmaOf(f, int(p, 'volumePeriod', ID))
  const bar = c[cb]
  if (!isConfused(bar, vma[cb], num(p, 'volMult', ID), num(p, 'bodyMax', ID))) return null
  const red = bar.close < bar.open
  const green = bar.close > bar.open
  if (!red && !green) return null
  const swings = swingsOf(f, int(p, 'swingLookback', ID))

  if (mode === 'exhaustion') {
    // CR-11 a: a red confused bar after a decline → long; a green one after a rally → short.
    const long = red
    const d = long ? 1 : -1
    const atrC = atrOf(f, int(p, 'atrPeriod', ID))[cb]
    const back = cb - int(p, 'declineBars', ID)
    const trend = trendAt(swings, cb)
    const moved =
      back >= 0 &&
      finite(atrC) &&
      (c[back].close - bar.close) * d >= num(p, 'declineAtr', ID) * atrC
    if (trend !== (long ? 'bearish' : 'bullish') && !moved) return null
    if (!firstCloseBeyond(c, cb, t, long ? bar.high : bar.low, long)) return null
    const stop = (long ? bar.low : bar.high) - d * num(p, 'stopBufferAtr', ID) * atr
    return finish(ctx, f, long, stop, 'zone', 'exhaustion')
  }

  const trend = trendAt(swings, cb)
  if (red ? trend !== 'bullish' : trend !== 'bearish') return null
  const trendLong = red // in-trend direction: up for a red confused bar
  const next = c[cb + 1]
  const nextLoud = next.volume > vma[cb + 1]
  const nextQuiet = next.volume < vma[cb + 1]

  if (
    mode !== 'continuation' &&
    cb + 1 === t &&
    nextLoud &&
    (red ? next.close < next.open : next.close > next.open)
  ) {
    // CR-11 b: the trend fails; trade against it.
    const long = !trendLong
    const d = long ? 1 : -1
    const from = Math.max(0, t - int(p, 'reversalStopBars', ID) + 1)
    let ext = long ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY
    for (let k = from; k <= t; k++) ext = long ? Math.min(ext, c[k].low) : Math.max(ext, c[k].high)
    const stop = ext - d * num(p, 'stopBufferAtr', ID) * atr
    return finish(ctx, f, long, stop, 'zone', 'reversal')
  }

  if (mode !== 'reversal' && nextQuiet) {
    // CR-12 1: a quiet pullback bar; continue with the trend on a close beyond the confused bar.
    const long = trendLong
    const d = long ? 1 : -1
    if (!firstCloseBeyond(c, cb, t, long ? bar.high : bar.low, long)) return null
    let ext = long ? bar.low : bar.high
    for (let k = cb; k <= t; k++) ext = long ? Math.min(ext, c[k].low) : Math.max(ext, c[k].high)
    const swing = lastConfirmed(swings, t, long ? 'low' : 'high', 1)[0]
    if (swing !== undefined) ext = long ? Math.min(ext, swing.price) : Math.max(ext, swing.price)
    const stop = ext - d * num(p, 'stopBufferAtr', ID) * atr
    return finish(ctx, f, long, stop, 'swing', 'continuation')
  }
  return null
}

/** True when bar t is the first bar in (cb, t] that closes beyond `level` in direction `long`. */
function firstCloseBeyond(
  c: readonly Candle[],
  cb: number,
  t: number,
  level: number,
  long: boolean,
): boolean {
  const beyond = (k: number) => (long ? c[k].close > level : c[k].close < level)
  if (!beyond(t)) return false
  for (let k = cb + 1; k < t; k++) if (beyond(k)) return false
  return true
}

function finish(
  ctx: StrategyContext,
  f: Frame,
  long: boolean,
  stop: number,
  targetKind: 'zone' | 'swing',
  kind: string,
): Signal | null {
  const p = ctx.params
  const t = ctx.index
  const d = long ? 1 : -1
  const entry = ctx.candles[t].close
  const risk = (entry - stop) * d
  if (!(risk > 0)) return null
  const fixed = entry + d * num(p, 'targetR', ID) * risk
  const minLevel = num(p, 'minLevelR', ID) * risk
  let target = fixed
  let tag = `${kind}-${long ? 'long' : 'short'}`
  if (targetKind === 'zone') {
    // CR-11: 2R, or the nearest opposite zone if that is closer and >= minLevelR.
    const atr = atrOf(f, int(p, 'atrPeriod', ID))[t]
    const zones = pivotZones(swingsOf(f, int(p, 'swingLookback', ID)), t, atr, {
      lookback: int(p, 'zoneLookback', ID),
      clusterAtr: num(p, 'zoneClusterAtr', ID),
      minSwings: int(p, 'zoneMinSwings', ID),
      minWidthAtr: num(p, 'zoneMinWidthAtr', ID),
    })
    const zone = nearestBeyond(zones, entry, long)
    if (zone !== null) {
      const edge = long ? zone.low : zone.high
      const reward = (edge - entry) * d
      if (reward >= minLevel && reward < (fixed - entry) * d) {
        target = edge
        tag += '-zone'
      }
    }
  } else {
    // CR-12: the previous swing high if >= minLevelR, else 2R.
    const swing = lastConfirmed(
      swingsOf(f, int(p, 'swingLookback', ID)),
      t,
      long ? 'high' : 'low',
      1,
    )[0]
    if (swing !== undefined && (swing.price - entry) * d >= minLevel) {
      target = swing.price
      tag += '-swing'
    }
  }
  return { side: long ? 'long' : 'short', entry: 'market', stop, target, tag }
}
