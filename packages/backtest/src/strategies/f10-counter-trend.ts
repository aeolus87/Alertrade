/**
 * F10-COUNTER-TREND — rejection at the last swing low against the trend (STRATEGY-CATALOG.md
 * family F10: PA-03; PA-12 is parked). price-action-secrets.md definitions (D1–D4).
 *
 * Long (short is the mirror at the last swing high in an uptrend), at the close of daily bar t:
 *  - Context: the confirmed Swing(swingK) trend at t is down (lower highs and lower lows), and the
 *    bar's low is <= the most recent confirmed swing low + swingProximityAtr·ATR (within that
 *    distance above it, or anywhere below it). Optional requirePowerMove: a D4 PowerMove down over
 *    the 5 bars before t.
 *  - Setup (`trigger`): a D3 Hammer, or a D3 StrongRejection bar (range >= strongRejAtr·ATR and
 *    CLV >= clvMin).
 *  - Entry: market at the next open.
 *  - Stop: signal low − stopAtrMult·ATR.
 *  - Target (X-SWING): the most recent confirmed swing high − targetPullAtr·ATR; skipped unless it
 *    is above the entry and (target − entry) / risk >= minRewardToObstacle.
 *  - prevBarTrail (TR-PREVBAR): from the first full bar after entry, a close below the previous
 *    bar's low closes the position at the next open.
 * ATR = Wilder ATR(atrPeriod) at the signal bar; R is measured from the signal close.
 */
import type { Signal, StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import { atrOf, baseFrame, finite, lastConfirmed, swingsOf, trendAt } from './lib/frame.js'
import { paTrigger } from './lib/pa-patterns.js'
import { powerMove, strongRejection } from './lib/pa-shapes.js'
import { bool, int, num, oneOf } from './lib/params.js'

const ID = 'F10-COUNTER-TREND'
const TRIGGERS = ['either', 'hammer', 'strong-rejection'] as const

export const f10CounterTrend: DocumentedStrategy = {
  id: ID,
  name: 'Counter-trend rejection at the last swing (family F10)',
  family: 'F10',
  source: 'STRATEGY-CATALOG.md#2-families--test-the-idea-once-not-48-times',
  interval: '1d',
  warmupBars: 60,
  sides: ['long', 'short'],
  defaultParams: {
    trigger: 'either',
    requireBullClose: false,
    requirePowerMove: false,
    prevBarTrail: true,
    swingK: 3,
    atrPeriod: 20,
    swingProximityAtr: 0.5,
    strongRejAtr: 1.5,
    clvMin: 0.75,
    stopAtrMult: 1,
    targetPullAtr: 0.1,
    minRewardToObstacle: 0.8,
  },
  description:
    'Daily counter-trend rejection (PA-03): in a downtrend of confirmed 3-bar swings, when a bar ' +
    'reaches the most recent swing low (low within 0.5 ATR above it, or below it) and is a hammer ' +
    'or a strong rejection bar (range >= 1.5 ATR, close in the top quarter), buy the next open. ' +
    'Stop 1 ATR below the signal low; target 0.1 ATR under the most recent swing high, taken only ' +
    "if it pays at least 0.8R; exit early at the next open after a close below the previous bar's " +
    'low. Shorts mirror at the last swing high in an uptrend.',
  paramDocs: {
    trigger: {
      description:
        "PA-03 setup: 'either' Hammer or StrongRejection (the card), or only one of them.",
      values: TRIGGERS,
      interpretation: true,
    },
    requireBullClose: {
      description: 'D3 Hammer: also require a bullish close (bearish for the shooting star).',
      sweep: '[false–true]',
    },
    requirePowerMove: {
      description: 'PA-03 "direct move" read as a D4 PowerMove into the swing low (option).',
      interpretation: true,
      sweep: '[false–true]',
    },
    prevBarTrail: {
      description:
        "TR-PREVBAR: close at the next open after a close beyond the previous bar's extreme.",
      sweep: '[false–true]',
    },
    swingK: {
      description:
        'Swing(k) pivot size for the trend, the swing low and the target (D2 minor swings).',
      interpretation: true,
      sweep: '[2–5]',
    },
    atrPeriod: { description: "Wilder ATR period (D1: the book's 20).", sweep: '[10–30]' },
    swingProximityAtr: {
      description: 'Signal low within this many ATR above the swing low, or below it.',
      sweep: '[0.25–1.0]',
    },
    strongRejAtr: {
      description: 'D3 StrongRejection: bar range >= this × ATR.',
      sweep: '[1.0–2.0]',
    },
    clvMin: {
      description: 'D3 StrongRejection: close location >= this (<= 1 − this for shorts).',
      interpretation: true,
    },
    stopAtrMult: { description: 'Stop = signal low − this × ATR.', sweep: '[0.5–2.0]' },
    targetPullAtr: {
      description: 'X-SWING: the target sits this many ATR before the swing level.',
      interpretation: true,
    },
    minRewardToObstacle: {
      description: 'Skip unless the X-SWING target pays at least this many R.',
      sweep: '[0.8–2.0]',
    },
  },
  notes: [
    'Timeframe 1D: the source example is GBPUSD daily. Both sides: the card describes the short as the mirror.',
    'Context uses only the swing-trend branch of "stage declining, or swing trend down": the PA-15 stage classifier is not used.',
    'NearestObstacle is the X-SWING target itself (the most recent confirmed swing high); zones are not checked.',
    'TR-PREVBAR exits at the next open after the triggering close (the engine closes manage() exits at the next open), not at that close.',
    'PA-12 (growing pullback candles at an HTF level) is parked, as the batch asks.',
  ],
  onBar(ctx) {
    return trySide(ctx, true) ?? trySide(ctx, false)
  },
  manage(ctx) {
    const pos = ctx.position
    if (pos === null || !bool(ctx.params, 'prevBarTrail', ID) || ctx.index < 1) return null
    const bar = ctx.candles[ctx.index]
    const prev = ctx.candles[ctx.index - 1]
    const hit = pos.side === 'long' ? bar.close < prev.low : bar.close > prev.high
    return hit ? { action: 'close', reason: 'prev-bar' } : null
  },
}

function trySide(ctx: StrategyContext, long: boolean): Signal | null {
  const p = ctx.params
  const f = baseFrame(ctx)
  const t = ctx.index
  const atr = atrOf(f, int(p, 'atrPeriod', ID))[t]
  if (!finite(atr) || atr <= 0) return null
  const swings = swingsOf(f, int(p, 'swingK', ID))
  if (trendAt(swings, t) !== (long ? 'bearish' : 'bullish')) return null
  const level = lastConfirmed(swings, t, long ? 'low' : 'high', 1)[0]
  if (level === undefined) return null
  const d = long ? 1 : -1
  const bar = ctx.candles[t]
  const extreme = long ? bar.low : bar.high
  if ((extreme - level.price) * d > num(p, 'swingProximityAtr', ID) * atr) return null

  const trigger = oneOf(p, 'trigger', ID, TRIGGERS)
  let kind: string | null = null
  if (trigger !== 'strong-rejection') {
    const m = paTrigger(ctx.candles, t, atr, long, {
      requireBullClose: bool(p, 'requireBullClose', ID),
      engulfMode: 'body',
      priorMoveBars: 0,
    })
    if (m?.name === 'hammer') kind = 'hammer'
  }
  if (
    kind === null &&
    trigger !== 'hammer' &&
    strongRejection(bar, atr, long, num(p, 'strongRejAtr', ID), num(p, 'clvMin', ID))
  ) {
    kind = 'rejection'
  }
  if (kind === null) return null
  if (bool(p, 'requirePowerMove', ID) && !powerMove(ctx.candles, t, atr, long)) return null

  const stop = extreme - d * num(p, 'stopAtrMult', ID) * atr
  const entry = bar.close
  const risk = (entry - stop) * d
  if (!(risk > 0)) return null
  const swing = lastConfirmed(swings, t, long ? 'high' : 'low', 1)[0]
  if (swing === undefined) return null
  const target = swing.price - d * num(p, 'targetPullAtr', ID) * atr
  if ((target - entry) * d < num(p, 'minRewardToObstacle', ID) * risk) return null
  return { side: long ? 'long' : 'short', entry: 'market', stop, target, tag: `${kind}-swing` }
}
