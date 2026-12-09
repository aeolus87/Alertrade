/**
 * CR-02 — EMA 9/21/34 + RSI(2) pullback scalp, 5m. docs/research/sources/crypto-part1.md#cr-02.
 *
 * Long (short is the mirror):
 *  - Context: EMAs stacked up (EMA fast > mid > slow) and the slow EMA "respected": at least
 *    `respectMin` of the last `respectWindow` closes above it. With `htfFilter`, the higher
 *    timeframe (`htfInterval`) must not be in a downtrend (confirmed-swing structure).
 *  - Setup: the signal bar's wick reaches the slow EMA (L <= EMA34) but it closes above (C > EMA34),
 *    and RSI(rsiLen) <= rsiOversold.
 *  - Entry: market at the next open.
 *  - Stop: signal bar low − stopBufferAtr × ATR(14).
 *  - Target: targetR × R from the signal close. Time stop after `timeStopBars` bars (hard cap
 *    `maxHoldBars`).
 *  - Management: exit at the next open after an opposite-colour candle with body >= earlyExitAtr × ATR.
 */
import type { DocumentedStrategy } from './doc.js'
import { atrOf, baseFrame, emaOf, finite, htfFrame, rsiOf, swingsOf, trendAt } from './lib/frame.js'
import { bool, int, num, oneOf } from './lib/params.js'

const ID = 'CR-02'
const HTF = ['1h', '15m'] as const
const ATR_PERIOD = 14

export const cr02EmaRsiScalp: DocumentedStrategy = {
  id: ID,
  name: 'EMA 9/21/34 + RSI(2) pullback scalp',
  family: 'F2',
  source: 'sources/crypto-part1.md#cr-02',
  interval: '5m',
  htfIntervals: ['15m', '1h'],
  warmupBars: 50,
  sides: ['long', 'short'],
  defaultParams: {
    emaFast: 9,
    emaMid: 21,
    emaSlow: 34,
    respectWindow: 10,
    respectMin: 8,
    rsiLen: 2,
    rsiOverbought: 90,
    rsiOversold: 10,
    stopBufferAtr: 0.1,
    targetR: 2,
    timeStopBars: 5,
    maxHoldBars: 12,
    earlyExitAtr: 1,
    htfFilter: true,
    htfInterval: '1h',
    htfSwingLookback: 5,
  },
  description:
    '5m trend scalp: with EMA 9/21/34 stacked and price respecting EMA34, buy the next open after a ' +
    'bar that wicks into EMA34, closes back above it, and has RSI(2) <= 10. Stop under the bar, 2R ' +
    'target, out after 5 bars or on a strong opposite candle. Shorts mirror.',
  paramDocs: {
    emaFast: { description: 'Fast EMA of the ribbon.', sweep: '[5–13]' },
    emaMid: { description: 'Middle EMA of the ribbon.', sweep: '[13–34]' },
    emaSlow: { description: 'Slow EMA (the one the wick must reach).', sweep: '[21–55]' },
    respectWindow: { description: 'Closes checked for "respected" EMA.', interpretation: true },
    respectMin: { description: 'Closes on the trend side of the slow EMA needed out of respectWindow.', interpretation: true },
    rsiLen: { description: 'RSI period (the source writes "RSI2").', interpretation: true, sweep: '[2–4]' },
    rsiOverbought: { description: 'RSI at or above this arms a short.', sweep: '[80–95]' },
    rsiOversold: { description: 'RSI at or below this arms a long.', sweep: '[5–20]' },
    stopBufferAtr: { description: 'Stop beyond the signal bar extreme, in ATR(14).', interpretation: true },
    targetR: { description: 'Target in R from the signal close.', sweep: '[1–3]' },
    timeStopBars: { description: 'Exit at the close of this bar count.', sweep: '[3–12]' },
    maxHoldBars: { description: 'Hard cap on holding (scalps last under 1 hour).', interpretation: true },
    earlyExitAtr: {
      description: 'Opposite-colour candle body (in ATR) that triggers an early exit.',
      interpretation: true,
    },
    htfFilter: { description: 'Require the higher timeframe not to be trending against the trade.', sweep: '[on/off]' },
    htfInterval: {
      description: 'Higher timeframe for the filter (the source says 15m or 1H).',
      interpretation: true,
      values: HTF,
    },
    htfSwingLookback: { description: 'Swing pivot size for the higher-timeframe trend.', interpretation: true },
  },
  notes: [
    'Needs 5m candles (plus 15m/1h, resampled from 5m if not stored).',
    'R and the target are computed from the signal close; the fill is the next open.',
    'Fees and slippage dominate at 5m: read results net of the configured costs only.',
  ],
  onBar(ctx) {
    const p = ctx.params
    const f = baseFrame(ctx)
    const i = ctx.index
    const c = ctx.candles
    const fast = emaOf(f, int(p, 'emaFast', ID))[i]
    const mid = emaOf(f, int(p, 'emaMid', ID))[i]
    const slowSeries = emaOf(f, int(p, 'emaSlow', ID))
    const slow = slowSeries[i]
    const rsi = rsiOf(f, int(p, 'rsiLen', ID))[i]
    const atr = atrOf(f, ATR_PERIOD)[i]
    if (!finite(fast, mid, slow, rsi, atr) || atr <= 0) return null
    const bar = c[i]
    let long: boolean
    if (fast > mid && mid > slow && bar.low <= slow && bar.close > slow && rsi <= num(p, 'rsiOversold', ID)) {
      long = true
    } else if (
      fast < mid &&
      mid < slow &&
      bar.high >= slow &&
      bar.close < slow &&
      rsi >= num(p, 'rsiOverbought', ID)
    ) {
      long = false
    } else {
      return null
    }
    const window = int(p, 'respectWindow', ID)
    if (i - window + 1 < 0) return null
    let respected = 0
    for (let k = i - window + 1; k <= i; k++) {
      const e = slowSeries[k]
      if (finite(e) && (long ? c[k].close > e : c[k].close < e)) respected++
    }
    if (respected < num(p, 'respectMin', ID)) return null
    if (bool(p, 'htfFilter', ID)) {
      const hf = htfFrame(ctx, oneOf(p, 'htfInterval', ID, HTF))
      const trend = trendAt(swingsOf(hf, int(p, 'htfSwingLookback', ID)), hf.index)
      if (trend === (long ? 'bearish' : 'bullish')) return null
    }
    const d = long ? 1 : -1
    const stop = (long ? bar.low : bar.high) - d * num(p, 'stopBufferAtr', ID) * atr
    const risk = Math.abs(bar.close - stop)
    return {
      side: long ? 'long' : 'short',
      entry: 'market',
      stop,
      target: bar.close + d * num(p, 'targetR', ID) * risk,
      timeStopBars: Math.min(int(p, 'timeStopBars', ID), int(p, 'maxHoldBars', ID)),
      tag: long ? 'ema34-rsi2-long' : 'ema34-rsi2-short',
    }
  },
  manage(ctx) {
    const pos = ctx.position
    if (pos === null) return null
    const i = ctx.index
    const bar = ctx.candles[i]
    const atr = atrOf(baseFrame(ctx), ATR_PERIOD)[i]
    if (!finite(atr) || atr <= 0) return null
    const against = pos.side === 'long' ? bar.close < bar.open : bar.close > bar.open
    if (against && Math.abs(bar.close - bar.open) >= num(ctx.params, 'earlyExitAtr', ID) * atr) {
      return { action: 'close', reason: 'strong-opposite-candle' }
    }
    return null
  },
}
