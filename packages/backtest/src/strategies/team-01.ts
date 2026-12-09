/**
 * TEAM-01 — Structure + EMA trend, Stochastic pullback, Heikin Ashi trigger (provisional).
 * docs/research/sources/team-journal-and-checklist.md#team-01. Every setting is our
 * interpretation until the team confirms it.
 *
 * Long (short is the mirror):
 *  - Context: EMA(emaFast) > EMA(emaSlow) AND bullish structure: the last two confirmed swing
 *    highs and the last two confirmed swing lows are both rising (Swing(swingLookback), used only
 *    once confirmed).
 *  - Setup: Stoch %K(stochK, stochSmooth, stochD) drops below `oversold` while the context holds.
 *    The setup stays armed for `setupMaxBars` bars after the last oversold bar.
 *  - Trigger: the FIRST closed bar since the oversold run began where %K is above %D (it has crossed
 *    back above) and the Heikin Ashi candle is bullish (HA close > HA open; optionally no lower
 *    wick). The context must still hold on the trigger bar. Buy at the next open.
 *  - Stop: the most recent confirmed swing low (minus stopBufferAtr × ATR); if there is none or
 *    it is not below the close, fallbackAtrMult × ATR below the close.
 *  - Target: targetR × R, or the most recent confirmed swing high if that is further.
 *    exitMode = 'haAfter1R': no fixed target; exit at the next open after the first bearish HA
 *    candle once price has reached +1R.
 *  R and the target are computed from the signal close (the next open is unknown at the close).
 */
import type { Signal, StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import {
  atrOf,
  baseFrame,
  emaOf,
  finite,
  heikinAshiOf,
  indexOfTime,
  lastConfirmed,
  stochOf,
  swingsOf,
  trendAt,
  type Frame,
} from './lib/frame.js'
import { bool, int, num, oneOf } from './lib/params.js'

const ID = 'TEAM-01'
const EXIT_MODES = ['target', 'haAfter1R'] as const
/** Longest oversold run scanned back when checking "first trigger since the setup armed". */
const MAX_RUN_SCAN = 500

interface Ind {
  f: Frame
  emaF: number[]
  emaS: number[]
  k: number[]
  d: number[]
  atr: number[]
  swings: ReturnType<typeof swingsOf>
  ha: ReturnType<typeof heikinAshiOf>
}

function indicators(ctx: StrategyContext): Ind {
  const p = ctx.params
  const f = baseFrame(ctx)
  const stoch = stochOf(f, int(p, 'stochK', ID), int(p, 'stochSmooth', ID), int(p, 'stochD', ID))
  return {
    f,
    emaF: emaOf(f, int(p, 'emaFast', ID)),
    emaS: emaOf(f, int(p, 'emaSlow', ID)),
    k: stoch.k,
    d: stoch.d,
    atr: atrOf(f, int(p, 'atrPeriod', ID)),
    swings: swingsOf(f, int(p, 'swingLookback', ID)),
    ha: heikinAshiOf(f),
  }
}

export const team01: DocumentedStrategy = {
  id: ID,
  name: 'Structure + EMA trend, Stochastic pullback, Heikin Ashi trigger',
  family: 'F2',
  source: 'sources/team-journal-and-checklist.md#team-01',
  interval: '1h',
  warmupBars: 200,
  sides: ['long', 'short'],
  defaultParams: {
    emaFast: 50,
    emaSlow: 200,
    swingLookback: 5,
    stochK: 14,
    stochSmooth: 3,
    stochD: 3,
    oversold: 20,
    setupMaxBars: 10,
    haNoWick: false,
    atrPeriod: 14,
    stopBufferAtr: 0,
    fallbackAtrMult: 1.5,
    targetR: 2,
    exitMode: 'target',
  },
  description:
    'Trend continuation: with EMA50 above EMA200 and rising swing highs and lows, wait for the ' +
    'Stochastic to dip below 20, then buy the next open after the first bar where %K is back above ' +
    '%D and the Heikin Ashi candle is bullish. Stop under the last swing low, target 2R or the last ' +
    'swing high. Shorts mirror.',
  paramDocs: {
    emaFast: { description: 'Fast EMA of the trend filter.', interpretation: true, sweep: '[20–100]' },
    emaSlow: { description: 'Slow EMA of the trend filter.', interpretation: true, sweep: '[100–300]' },
    swingLookback: { description: 'Bars each side of a swing pivot (structure and stop).', interpretation: true },
    stochK: { description: 'Stochastic %K period.', interpretation: true },
    stochSmooth: { description: 'Stochastic %K smoothing.', interpretation: true },
    stochD: { description: 'Stochastic %D period.', interpretation: true },
    oversold: {
      description: '%K below this arms a long setup (above 100 − this arms a short).',
      interpretation: true,
      sweep: '[10–30]',
    },
    setupMaxBars: {
      description: 'Bars after the last oversold bar during which the trigger may still fire.',
      interpretation: true,
    },
    haNoWick: {
      description: 'Also require the trigger HA candle to have no lower wick (long) / upper wick (short).',
      interpretation: true,
    },
    atrPeriod: { description: 'ATR period for the fallback stop and buffer.', interpretation: true },
    stopBufferAtr: { description: 'Extra stop distance beyond the swing, in ATRs.', interpretation: true },
    fallbackAtrMult: {
      description: 'Stop distance in ATRs when no usable swing low/high exists.',
      interpretation: true,
    },
    targetR: { description: 'Fixed target in R (the swing target is used if further).', interpretation: true, sweep: '[1.5–3]' },
    exitMode: {
      description: "'target' = fixed target; 'haAfter1R' = exit on the first bearish HA candle after +1R.",
      interpretation: true,
      values: EXIT_MODES,
    },
  },
  notes: [
    'TEAM-01 settings are provisional (our interpretation) until the team confirms them; the course scan does not define the method.',
    'R and the target are computed from the signal close; the fill is the next open, so realised R at the target differs slightly.',
    'The checklist session filter (G3) is not part of the card and is not applied.',
  ],
  onBar(ctx) {
    const ind = indicators(ctx)
    const t = ctx.index
    const long = isTrigger(ctx, ind, t, true)
    const short = !long && isTrigger(ctx, ind, t, false)
    if (!long && !short) return null
    return buildSignal(ctx, ind, t, long)
  },
  manage(ctx) {
    const pos = ctx.position
    if (pos === null) return null
    if (oneOf(ctx.params, 'exitMode', ID, EXIT_MODES) !== 'haAfter1R') return null
    const ind = indicators(ctx)
    const t = ctx.index
    const long = pos.side === 'long'
    const ha = ind.ha[t]
    const haAgainst = long ? ha.close < ha.open : ha.close > ha.open
    if (!haAgainst) return null
    const risk = Math.abs(pos.entryPrice - pos.initialStop)
    const level = long ? pos.entryPrice + risk : pos.entryPrice - risk
    const c = ctx.candles
    const entryIdx = indexOfTime(c, pos.entryTime, t)
    const from = entryIdx >= 0 ? entryIdx : Math.max(0, t - pos.barsHeld + 1)
    for (let i = from; i <= t; i++) {
      if (long ? c[i].high >= level : c[i].low <= level) {
        return { action: 'close', reason: 'ha-against-after-1R' }
      }
    }
    return null
  },
}

function contextOk(ctx: StrategyContext, ind: Ind, i: number, long: boolean): boolean {
  const ef = ind.emaF[i]
  const es = ind.emaS[i]
  if (!finite(ef, es)) return false
  if (long ? !(ef > es) : !(ef < es)) return false
  return trendAt(ind.swings, i) === (long ? 'bullish' : 'bearish')
}

function triggerBar(ctx: StrategyContext, ind: Ind, i: number, long: boolean): boolean {
  const k = ind.k[i]
  const d = ind.d[i]
  if (!finite(k, d)) return false
  if (long ? !(k > d) : !(k < d)) return false
  const ha = ind.ha[i]
  if (long ? !(ha.close > ha.open) : !(ha.close < ha.open)) return false
  if (!bool(ctx.params, 'haNoWick', ID)) return true
  return long ? ha.low >= ha.open : ha.high <= ha.open
}

function isTrigger(ctx: StrategyContext, ind: Ind, t: number, long: boolean): boolean {
  const p = ctx.params
  const oversold = num(p, 'oversold', ID)
  const maxBars = int(p, 'setupMaxBars', ID, 0)
  const extreme = (i: number): boolean => {
    const k = ind.k[i]
    return finite(k) && (long ? k < oversold : k > 100 - oversold)
  }
  if (!triggerBar(ctx, ind, t, long) || !contextOk(ctx, ind, t, long)) return false
  // Last oversold (overbought) bar within the arming window.
  let last = -1
  for (let i = t; i >= Math.max(0, t - maxBars); i--) {
    if (extreme(i)) {
      last = i
      break
    }
  }
  if (last < 0) return false
  let start = last
  while (start - 1 >= 0 && last - (start - 1) < MAX_RUN_SCAN && extreme(start - 1)) start--
  if (!contextOk(ctx, ind, start, long)) return false
  for (let s = start; s < t; s++) if (triggerBar(ctx, ind, s, long)) return false
  return true
}

function buildSignal(ctx: StrategyContext, ind: Ind, t: number, long: boolean): Signal | null {
  const p = ctx.params
  const atr = ind.atr[t]
  if (!finite(atr) || atr <= 0) return null
  const close = ctx.candles[t].close
  const d = long ? 1 : -1
  const swingStop = lastConfirmed(ind.swings, t, long ? 'low' : 'high', 1)[0]
  let stop = Number.NaN
  let stopKind = 'swing'
  if (swingStop !== undefined) {
    stop = swingStop.price - d * num(p, 'stopBufferAtr', ID) * atr
  }
  if (!finite(stop) || (long ? stop >= close : stop <= close)) {
    stop = close - d * num(p, 'fallbackAtrMult', ID) * atr
    stopKind = 'atr'
  }
  const risk = Math.abs(close - stop)
  const signal: Signal = {
    side: long ? 'long' : 'short',
    entry: 'market',
    stop,
    tag: `team01-${stopKind}-stop`,
  }
  if (oneOf(p, 'exitMode', ID, EXIT_MODES) === 'target') {
    let target = close + d * num(p, 'targetR', ID) * risk
    const swingTarget = lastConfirmed(ind.swings, t, long ? 'high' : 'low', 1)[0]
    if (swingTarget !== undefined && (long ? swingTarget.price > target : swingTarget.price < target)) {
      target = swingTarget.price
    }
    signal.target = target
  }
  return signal
}
