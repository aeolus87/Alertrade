/**
 * F3-RANGE-REVERSAL — range-edge reversal (STRATEGY-CATALOG.md family F3: PA-02, CB-10, CB-11,
 * CR-07). One canonical spec; card differences are switches. Defaults are CB-10's numbers.
 *
 * Long at support (short at resistance is the mirror), at the close of bar t:
 *  - Range (CB F-6, lib/range.ts): over the last rangeLookback bars, top = the highest confirmed
 *    Swing(swingLookback) high and bottom = the lowest confirmed swing low; >= rangeMinTouches swing
 *    highs in [top − band, top] and swing lows in [bottom, bottom + band] (band =
 *    boundaryBandAtr·ATR); no close outside [bottom, top] since the first of those touches;
 *    top − bottom >= rangeMinHeightAtr·ATR.
 *  - Trigger at the support band (F-4 touch): the pattern low <= bottom + band + touchTolAtr·ATR
 *    and the close >= bottom (back inside the range). `signal`:
 *      either / pin / engulfing  a P-08 pin bar and/or P-01 engulfing on bar t (CB-10, PA-02);
 *      inside-bar                a P-12 inside bar whose mother touches the band (CB-10 p. 160):
 *                                buy-stop at the mother high, live for orderBars bars, cancelled
 *                                once the mother low trades first (lib/rolling-order.ts);
 *      green-close               bar t touches the band and closes green (CR-07's confirmation).
 *    bollinger (CB-11) replaces the trigger with a pin bar whose low is below the lower Bollinger
 *    band (bbPeriod, bbStd·σ on closes) while its close is back above it.
 *  - Entry: market at the next open (E-PIN-A / E-ENG), or the inside-bar stop order.
 *  - Stop: stopBufferAtr·ATR below the lower of the pattern low and the range bottom (CB-10).
 *  - Target: the near edge of the opposite boundary band (top − band); RR-GATE minRR.
 *  - timeStop (CR-07): also exit at the close of the timeStopBars-th bar held.
 * ATR = Wilder ATR(atrPeriod) at the trigger bar (the setup bar for inside-bar orders).
 */
import { bollingerSeries, type BollingerSeries } from '@alertrade/core'
import type { Signal, StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import { insideBarAt, rejectionAt } from './lib/cb-triggers.js'
import { atrOf, baseFrame, closesOf, finite, swingsOf, type Frame } from './lib/frame.js'
import { bool, int, num, oneOf } from './lib/params.js'
import { boundaryBand, rangeBoundsAt, type RangeBounds } from './lib/range.js'
import { stopEntryLive } from './lib/rolling-order.js'

const ID = 'F3-RANGE-REVERSAL'
const SIGNALS = ['either', 'pin', 'engulfing', 'inside-bar', 'green-close'] as const

export const f3RangeReversal: DocumentedStrategy = {
  id: ID,
  name: 'Range-edge reversal (family F3)',
  family: 'F3',
  source: 'STRATEGY-CATALOG.md#2-families--test-the-idea-once-not-48-times',
  interval: '4h',
  warmupBars: 150,
  sides: ['long', 'short'],
  defaultParams: {
    signal: 'either',
    bollinger: false,
    timeStop: false,
    swingLookback: 5,
    atrPeriod: 14,
    rangeLookback: 100,
    rangeMinTouches: 2,
    rangeMinHeightAtr: 4,
    boundaryBandAtr: 0.5,
    touchTolAtr: 0.1,
    stopBufferAtr: 0.1,
    minRR: 2,
    orderBars: 3,
    bbPeriod: 20,
    bbStd: 2,
    timeStopBars: 24,
  },
  description:
    '4H range reversal: when the last 100 bars form a range (at least 2 confirmed swing highs ' +
    'within 0.5 ATR of the top and 2 swing lows within 0.5 ATR of the bottom, no close outside ' +
    'since, at least 4 ATR tall), buy the next open after a bullish pin bar or engulfing bar whose ' +
    'low reaches the support band and whose close is back inside the range. Stop 0.1 ATR below the ' +
    'lower of the pattern low and the range bottom; target the bottom edge of the resistance band, ' +
    'taken only if it is at least 2R away. Shorts mirror at resistance.',
  paramDocs: {
    signal: {
      description:
        "Trigger: 'either' pin/engulfing (CB-10, PA-02), 'pin', 'engulfing', 'inside-bar' stop order (CB-10 p. 160), 'green-close' (CR-07).",
      values: SIGNALS,
      interpretation: true,
    },
    bollinger: {
      description:
        'CB-11: the trigger is a pin bar whose wick pierces the outer Bollinger band and whose close is back inside it.',
    },
    timeStop: { description: "CR-07's time stop: exit at the close of bar timeStopBars." },
    swingLookback: {
      description: 'Bars each side of a swing pivot (CB F-1) for the range boundaries.',
      interpretation: true,
      sweep: '[3–10]',
    },
    atrPeriod: {
      description: 'Wilder ATR period for bands, tolerances and the stop (CB 14).',
      interpretation: true,
    },
    rangeLookback: {
      description: 'CB F-6 window of the range, in bars.',
      interpretation: true,
      sweep: '[50–200]',
    },
    rangeMinTouches: {
      description: 'Swing pivots needed in each boundary band (CB-10: at least 2, p. 103).',
      sweep: '[2–4]',
    },
    rangeMinHeightAtr: {
      description: 'Minimum range height, in ATR.',
      interpretation: true,
      sweep: '[3–8]',
    },
    boundaryBandAtr: {
      description: 'Width of each boundary band, in ATR.',
      interpretation: true,
      sweep: '[0.25–1]',
    },
    touchTolAtr: {
      description: 'F-4 touch tolerance past the band, in ATR.',
      interpretation: true,
      sweep: '[0–0.3]',
    },
    stopBufferAtr: {
      description:
        'Stop buffer past the pattern / range edge, in ATR (CB 0.1; PA-02 1.0; CR-07 0.25).',
      interpretation: true,
      sweep: '[0–0.5]',
    },
    minRR: { description: 'RR-GATE: minimum reward:risk to the opposite band.', sweep: '[1.5–3]' },
    orderBars: {
      description: 'Bars an inside-bar stop order stays live (CB ibBars 3).',
      interpretation: true,
      sweep: '[1–5]',
    },
    bbPeriod: {
      description: 'CB-11 Bollinger period (SMA basis on closes).',
      interpretation: true,
      sweep: '[14–30]',
    },
    bbStd: {
      description: 'CB-11 Bollinger width in population standard deviations.',
      interpretation: true,
      sweep: '[1.5–2.5]',
    },
    timeStopBars: {
      description: 'CR-07 maximum holding period in bars (24 one-hour candles in the source).',
      sweep: '[4–24]',
    },
  },
  notes: [
    "Default = CB-10, whose F-6 range rule (>= 2 touches per side, p. 103) is the family's canonical range. Its 'signal: any' default also lists the inside bar, whose entry rule is ours (the book shows the trade, not its execution); the default trigger is the family's 'reversal candle' (pin bar or engulfing) and the inside bar is a switch.",
    "Range boundaries are the highest confirmed swing high and lowest confirmed swing low of the window; PA-02's zone clustering and stage filter (accumulation / distribution via PA-15) are not used, and CB's F-7 'not choppy' proxy is implied by the range regime.",
    "Triggers come from the core candlestick-bible detector (P-08/P-09, P-01/P-02, P-12). PA-02's D3 T_bull set (piercing, tweezer, morning star) and its optional PowerMove / StrongRejection filters are left out.",
    "PA-02's HYBRID exit (half at range resistance, rest trailed) and CB-10's conservative 50% limit entry (E-PIN-C) are not implemented: one target at the opposite band, set-and-forget.",
    "CR-07 is a 1H card with a 24-bar time stop and a TP 'before the supply zone'; here the time stop is a switch on 4H bars (24 bars = 4 days) and the target stays the opposite band.",
    'bollinger = true forces the pin-bar trigger (CB-11 is pin-only) whatever `signal` says; CB-11 as written is a daily card.',
    'Inside-bar orders are emitted as one-bar stop orders and re-emitted while live (the engine cannot cancel resting orders).',
  ],
  onBar(ctx) {
    const p = ctx.params
    if (oneOf(p, 'signal', ID, SIGNALS) === 'inside-bar' && !bool(p, 'bollinger', ID)) {
      return insideBarSignal(ctx)
    }
    return trySide(ctx, true) ?? trySide(ctx, false)
  },
}

function rangeAt(ctx: StrategyContext, f: Frame, i: number, atr: number): RangeBounds | null {
  const p = ctx.params
  return rangeBoundsAt(f.candles, swingsOf(f, int(p, 'swingLookback', ID)), i, atr, {
    lookback: int(p, 'rangeLookback', ID),
    minTouches: int(p, 'rangeMinTouches', ID),
    minHeightAtr: num(p, 'rangeMinHeightAtr', ID),
    bandAtr: num(p, 'boundaryBandAtr', ID),
  })
}

function bollingerOf(f: Frame, period: number, mult: number): BollingerSeries {
  return f.memo(`bb:${period}:${mult}`, () => bollingerSeries(closesOf(f), period, mult))
}

/** Pin/engulfing/green-close (or the Bollinger pin) at bar t, at the band of side `long`. */
function trySide(ctx: StrategyContext, long: boolean): Signal | null {
  const p = ctx.params
  const f = baseFrame(ctx)
  const c = ctx.candles
  const t = ctx.index
  const bar = c[t]
  const atr = atrOf(f, int(p, 'atrPeriod', ID))[t]
  if (!finite(atr) || atr <= 0) return null

  let extreme: number
  let kind: string
  if (bool(p, 'bollinger', ID)) {
    const pin = rejectionAt(f, t, long, 'pin')
    if (pin === null) return null
    const bb = bollingerOf(f, int(p, 'bbPeriod', ID), num(p, 'bbStd', ID))
    const outer = long ? bb.lower[t] : bb.upper[t]
    if (!finite(outer)) return null
    const pierced = long
      ? bar.low < outer && bar.close > outer
      : bar.high > outer && bar.close < outer
    if (!pierced) return null
    extreme = pin.extreme
    kind = 'pin-bb'
  } else {
    const signal = oneOf(p, 'signal', ID, SIGNALS)
    if (signal === 'green-close') {
      if ((bar.close - bar.open) * (long ? 1 : -1) <= 0) return null
      extreme = long ? bar.low : bar.high
      kind = long ? 'green-close' : 'red-close'
    } else {
      const rej = rejectionAt(f, t, long, signal === 'inside-bar' ? 'either' : signal)
      if (rej === null) return null
      extreme = rej.extreme
      kind = rej.kind
    }
  }

  const range = rangeAt(ctx, f, t, atr)
  if (
    range === null ||
    !touchesBand(range, extreme, bar.close, num(p, 'touchTolAtr', ID) * atr, long)
  ) {
    return null
  }
  return finish(ctx, long, bar.close, extreme, range, atr, 'market', kind)
}

/** F-4 touch of the boundary band and a close back inside the range. */
function touchesBand(
  range: RangeBounds,
  extreme: number,
  close: number,
  tol: number,
  long: boolean,
): boolean {
  const band = boundaryBand(range, long)
  return long
    ? extreme <= band.high + tol && close >= range.bottom
    : extreme >= band.low - tol && close <= range.top
}

/** Inside-bar setups decided at bars s in (t − orderBars, t], re-emitted while their order is live. */
function insideBarSignal(ctx: StrategyContext): Signal | null {
  const p = ctx.params
  const f = baseFrame(ctx)
  const c = ctx.candles
  const t = ctx.index
  const orderBars = int(p, 'orderBars', ID)
  for (let s = t; s >= 1 && s > t - orderBars; s--) {
    if (!insideBarAt(f, s)) continue
    const atr = atrOf(f, int(p, 'atrPeriod', ID))[s]
    if (!finite(atr) || atr <= 0) continue
    const range = rangeAt(ctx, f, s, atr)
    if (range === null) continue
    const mother = c[s - 1]
    const tol = num(p, 'touchTolAtr', ID) * atr
    for (const long of [true, false]) {
      const extreme = long ? mother.low : mother.high
      if (!touchesBand(range, extreme, c[s].close, tol, long)) continue
      const entry = long ? mother.high : mother.low
      if (!stopEntryLive(c, s, t, long, entry, extreme)) continue
      const out = finish(ctx, long, entry, extreme, range, atr, 'stop', 'inside-bar')
      if (out !== null) return out
    }
  }
  return null
}

function finish(
  ctx: StrategyContext,
  long: boolean,
  entry: number,
  extreme: number,
  range: RangeBounds,
  atr: number,
  type: 'market' | 'stop',
  kind: string,
): Signal | null {
  const p = ctx.params
  const d = long ? 1 : -1
  const edge = long ? range.bottom : range.top
  const anchor = long ? Math.min(extreme, edge) : Math.max(extreme, edge)
  const stop = anchor - d * num(p, 'stopBufferAtr', ID) * atr
  const risk = (entry - stop) * d
  if (!(risk > 0)) return null
  const target = long ? range.top - range.band : range.bottom + range.band
  if (((target - entry) * d) / risk < num(p, 'minRR', ID)) return null
  const out: Signal = {
    side: long ? 'long' : 'short',
    entry: type,
    stop,
    target,
    tag: `${kind}-range`,
  }
  if (type === 'stop') {
    out.price = entry
    out.expiryBars = 1
  }
  if (bool(p, 'timeStop', ID)) out.timeStopBars = int(p, 'timeStopBars', ID)
  return out
}
