/**
 * PA-14 — 200-day-high breakout with a 20% trailing stop.
 * docs/research/sources/price-action-secrets.md#pa-14 (grade A).
 *
 *  - Context: C > SMA(maPeriod).
 *  - Setup: the bar sets a new `highLookback`-bar high: H >= max(H of the prior highLookback bars)
 *    (newHighOn = 'close': C >= max(C of the prior bars)).
 *  - Entry: market at the next open.
 *  - Stop: highestHigh_sinceEntry × (1 − trailPct), starting from the signal bar's high (TR-PCT).
 *    manage() raises the stop to H × (1 − trailPct) after every close; the engine only ever
 *    tightens, so the live stop is max over the held bars, i.e. the highest high × (1 − trailPct).
 *  - Exit: the trailing stop only, checked intrabar (stopCheck = intrabar, the card's default).
 */
import type { DocumentedStrategy } from './doc.js'
import { baseFrame, finite, smaOf } from './lib/frame.js'
import { int, num, oneOf } from './lib/params.js'

const ID = 'PA-14'
const NEW_HIGH_ON = ['high', 'close'] as const

export const pa14HighBreakout: DocumentedStrategy = {
  id: ID,
  name: '200-day-high breakout, 20% trailing stop',
  family: 'F11',
  source: 'sources/price-action-secrets.md#pa-14',
  interval: '1d',
  warmupBars: 200,
  sides: ['long'],
  defaultParams: { maPeriod: 200, highLookback: 200, newHighOn: 'high', trailPct: 0.2 },
  description:
    'Buy the next open after a daily bar makes a new 200-bar high while the close is above the ' +
    '200-day SMA. Exit only on a 20% trailing stop from the highest high since the signal bar.',
  paramDocs: {
    maPeriod: { description: 'SMA length of the trend filter (C > SMA).', sweep: '[100–300]' },
    highLookback: { description: 'Prior bars the new high must equal or exceed.', sweep: '[50–365]' },
    newHighOn: {
      description: "'high' = H >= prior highs; 'close' = C >= prior closes.",
      interpretation: true,
      values: NEW_HIGH_ON,
      sweep: '[high–close]',
    },
    trailPct: { description: 'Trailing stop as a fraction below the highest high (0.20 = 20%).', sweep: '[0.10–0.40]' },
  },
  notes: [
    'The trailing stop is raised at each bar close (to that bar\'s high × (1 − trailPct)) and is live from the next bar; a new high and a 20% drop inside the same bar are not caught on that bar.',
    "The card's close-only stop check (stopCheck = close) is not implemented: the engine checks every stop intrabar.",
    'maxPositions and riskPct from the card are engine settings (--max-positions, --risk), not strategy parameters.',
  ],
  onBar(ctx) {
    const p = ctx.params
    const maPeriod = int(p, 'maPeriod', ID)
    const lookback = int(p, 'highLookback', ID)
    const on = oneOf(p, 'newHighOn', ID, NEW_HIGH_ON)
    const trailPct = num(p, 'trailPct', ID)
    const i = ctx.index
    if (i < lookback) return null
    const c = ctx.candles
    const sma = smaOf(baseFrame(ctx), maPeriod)[i]
    if (!finite(sma) || !(c[i].close > sma)) return null
    const value = on === 'high' ? c[i].high : c[i].close
    for (let k = i - lookback; k < i; k++) {
      const prior = on === 'high' ? c[k].high : c[k].close
      if (prior > value) return null
    }
    return {
      side: 'long',
      entry: 'market',
      stop: c[i].high * (1 - trailPct),
      tag: 'new-high',
    }
  },
  manage(ctx) {
    const pos = ctx.position
    if (pos === null) return null
    const candidate = ctx.candles[ctx.index].high * (1 - num(ctx.params, 'trailPct', ID))
    return candidate > pos.stop ? { action: 'moveStop', stop: candidate, reason: 'trail-20pct' } : null
  },
}
