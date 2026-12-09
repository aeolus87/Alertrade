/**
 * AT-09: time-series momentum, weekly, long only, voting over four lookbacks (1, 2, 4 and 8 weeks)
 * instead of AT-05's single 28-day lookback. The literature reports crypto momentum at 1–8 week
 * horizons; averaging over that range removes the bet on one lookback. See
 * docs/research/own-strategies.md#at-09.
 *
 *  - Decision day: bars that open on Sunday (UTC); orders fill at the Monday open.
 *  - Score: the mean of sign(own return) over lookbacks lb1..lb4, in [-1, 1].
 *  - Entry: score > 0 (at least 3 of 4 lookbacks positive). Exit (decision days): score <= 0.
 *  - Stop: stopAtr × ATR(atrPeriod) below the signal close, fixed (no trail), as AT-05.
 *
 * AT-10 is AT-09 unchanged, registered on BTCUSDT + ETHUSDT only (2 slots).
 */
import type { StrategyContext } from '../types.js'
import { ownMomentum } from './at-05-tsmom.js'
import type { DocumentedStrategy } from './doc.js'
import { atrOf, baseFrame, finite } from './lib/frame.js'
import { int, num } from './lib/params.js'

const ID = 'AT-09'
const SUNDAY = 0
const LOOKBACKS = ['lb1', 'lb2', 'lb3', 'lb4'] as const

const isDecisionDay = (ctx: StrategyContext): boolean =>
  new Date(ctx.candles[ctx.index].openTime).getUTCDay() === SUNDAY

/** Mean of sign(own return) over the four lookbacks, or null if any lookback lacks history. */
export function ensembleScore(ctx: StrategyContext, id: string = ID): number | null {
  let sum = 0
  for (const key of LOOKBACKS) {
    const m = ownMomentum(ctx, int(ctx.params, key, id))
    if (m === null) return null
    sum += Math.sign(m)
  }
  return sum / LOOKBACKS.length
}

export const at09TsmomEnsemble: DocumentedStrategy = {
  id: ID,
  name: 'Time-series momentum ensemble 1/2/4/8 weeks, weekly (literature)',
  family: 'own',
  source: 'own-strategies.md#at-09',
  interval: '1d',
  warmupBars: 80,
  sides: ['long'],
  defaultParams: { lb1: 7, lb2: 14, lb3: 28, lb4: 56, atrPeriod: 20, stopAtr: 3 },
  description:
    'Every Sunday close, score each coin by the sign of its own 7, 14, 28 and 56-day returns ' +
    '(mean of the four signs). Buy at the Monday open when the score is above 0 (3 or 4 positive); ' +
    'sell a holding on a Sunday when it is 0 or below. Fixed stop 3 ATR(20) below the signal close.',
  paramDocs: {
    lb1: { description: 'Shortest lookback, daily bars (1 week).', sweep: '[6–8]' },
    lb2: { description: 'Second lookback (2 weeks).', sweep: '[11–17]' },
    lb3: { description: 'Third lookback (4 weeks).', sweep: '[22–34]' },
    lb4: { description: 'Longest lookback (8 weeks).', sweep: '[45–67]' },
    atrPeriod: { description: 'ATR period of the protective stop.', sweep: '[16–24]' },
    stopAtr: { description: 'Protective stop distance in ATRs (fixed).', sweep: '[2.4–3.6]' },
  },
  notes: [
    'Lookbacks 1/2/4/8 weeks span the 1–8 week horizon reported in the literature ' +
      '(docs/research/sources/external-bots-and-literature.md). Chosen before any AT-09 run; not fitted.',
    'Partly motivated by AT-05 failing the OOS ratio (R-0030): an ensemble avoids depending on one ' +
      'lookback. Judged on forward paper data (ARENA-02); the in-sample run is a sanity check only.',
    'Registered with 10 position slots (pass --max-positions 10), as AT-05.',
  ],
  onBar(ctx) {
    if (!isDecisionDay(ctx)) return null
    const score = ensembleScore(ctx)
    if (score === null || !(score > 0)) return null
    const p = ctx.params
    const atr = atrOf(baseFrame(ctx), int(p, 'atrPeriod', ID))[ctx.index]
    if (!finite(atr) || atr <= 0) return null
    const close = ctx.candles[ctx.index].close
    return {
      side: 'long',
      entry: 'market',
      stop: close - num(p, 'stopAtr', ID) * atr,
      tag: 'tsmom-ensemble',
    }
  },
  manage(ctx) {
    if (!isDecisionDay(ctx)) return null
    const score = ensembleScore(ctx)
    if (score !== null && !(score > 0)) return { action: 'close', reason: 'momentum-off' }
    return null
  },
}

/** AT-10: AT-09's rules and parameters unchanged, registered on BTCUSDT + ETHUSDT (2 slots). */
export const at10BtcEth: DocumentedStrategy = {
  ...at09TsmomEnsemble,
  id: 'AT-10',
  name: 'Time-series momentum ensemble on BTC + ETH, weekly (literature)',
  source: 'own-strategies.md#at-10',
  notes: [
    ...at09TsmomEnsemble.notes.slice(0, 2),
    'Rules identical to AT-09; registered on BTCUSDT + ETHUSDT only (the most liquid coins, where ' +
      'the evidence is strongest) with 2 position slots (pass --max-positions 2).',
  ],
}
