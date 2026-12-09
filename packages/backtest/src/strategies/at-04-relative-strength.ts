/**
 * AT-04: Alertrade's own strategy. Relative-strength rotation (cross-sectional momentum), daily
 * bars, decided once a week, long only. See docs/research/own-strategies.md#at-04.
 *
 *  - Score: each coin's `lookback`-day return, as of the previous daily close.
 *  - Rank: among `ctx.members()` (the universe members at the bar's close in a point-in-time
 *    run), highest score first, ties by symbol. Coins without a fresh previous bar or without
 *    enough history are left out.
 *  - Decision day: bars that open on Sunday (UTC). The decision is made at the Sunday close, and
 *    orders fill at the Monday open.
 *  - Entry: rank <= entryRank and score > 0 (absolute momentum: never buy the least-bad coin of a
 *    falling market).
 *  - Exit (on decision days): rank > exitRank or score <= 0. The gap between entryRank and
 *    exitRank is a buffer that cuts turnover.
 *  - Stop: every trade needs one; stopAtr × ATR(atrPeriod) below the signal close, fixed (no
 *    trail). It only guards against a collapse between decision days.
 *
 * Every coin is scored on the PREVIOUS close (its own included), through `ctx.peer`, so the
 * ranking is identical in batch runs and the paper bot whatever order coins are fed in.
 */
import { INTERVAL_MS, type SeriesView, type StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import { atrOf, baseFrame, finite } from './lib/frame.js'
import { int, num } from './lib/params.js'

const ID = 'AT-04'
const SUNDAY = 0

/** Return over `lookback` bars ending at `view.index`, or null without enough valid history. */
function momentum(view: SeriesView, lookback: number): number | null {
  const i = view.index
  if (i < lookback) return null
  const then = view.candles[i - lookback].close
  const now = view.candles[i].close
  if (!(then > 0) || !(now > 0)) return null
  return now / then - 1
}

export interface RankResult {
  rank: number
  score: number
  /** How many coins were ranked (the coin itself included). */
  field: number
}

/**
 * This coin's rank among `ctx.members()` by `lookback`-day return as of the previous close.
 * Null when the coin itself has no fresh previous bar or not enough history.
 */
export function relativeStrengthRank(ctx: StrategyContext, lookback: number): RankResult | null {
  const asOf = ctx.candles[ctx.index].openTime - INTERVAL_MS[ctx.interval]
  const score = (symbol: string): number | null => {
    const view = ctx.peer(symbol)
    if (view === null || view.candles[view.index].openTime !== asOf) return null
    return momentum(view, lookback)
  }
  const own = score(ctx.symbol)
  if (own === null) return null
  let better = 0
  let field = 1
  for (const symbol of ctx.members()) {
    if (symbol === ctx.symbol) continue
    const s = score(symbol)
    if (s === null) continue
    field++
    if (s > own || (s === own && symbol < ctx.symbol)) better++
  }
  return { rank: better + 1, score: own, field }
}

const isDecisionDay = (ctx: StrategyContext): boolean =>
  new Date(ctx.candles[ctx.index].openTime).getUTCDay() === SUNDAY

export const at04RelativeStrength: DocumentedStrategy = {
  id: ID,
  name: 'Relative-strength rotation, weekly (own)',
  family: 'own',
  source: 'own-strategies.md#at-04',
  interval: '1d',
  warmupBars: 120,
  sides: ['long'],
  defaultParams: { lookback: 90, entryRank: 5, exitRank: 10, atrPeriod: 20, stopAtr: 3 },
  description:
    'Every Sunday close, rank the universe by 90-day return (as of the previous close). Buy the ' +
    'top 5 with a positive return at the Monday open; sell a holding on a Sunday when it falls out ' +
    'of the top 10 or its 90-day return turns negative. Fixed stop 3 ATR(20) below the signal close.',
  paramDocs: {
    lookback: { description: 'Momentum lookback in daily bars.', sweep: '[72–108]' },
    entryRank: { description: 'Buy coins ranked at or above this.', sweep: '[4–6]' },
    exitRank: { description: 'Sell holdings ranked below this.', sweep: '[8–12]' },
    atrPeriod: { description: 'ATR period of the protective stop.', sweep: '[16–24]' },
    stopAtr: { description: 'Protective stop distance in ATRs (fixed).', sweep: '[2.4–3.6]' },
  },
  notes: [
    'Defaults were set before any AT-04 run, from common values (3-month momentum, top 5, a ' +
      'top-10 buffer, weekly rebalance, the 3 × ATR(20) stop used by AT-01). Not fitted.',
    'Registered to run with 10 position slots (pass --max-positions 10): the buffer lets up to 10 ' +
      'holdings coexist.',
    'Known before writing it: 2024–25 was a BTC-led market, which relative strength would favour. ' +
      'The OOS window is therefore not fully clean; the sealed period and forward paper trading ' +
      'carry the weight. It is a new trial and counts toward the deflated-Sharpe trial total.',
  ],
  onBar(ctx) {
    if (!isDecisionDay(ctx)) return null
    const p = ctx.params
    const r = relativeStrengthRank(ctx, int(p, 'lookback', ID))
    if (r === null || r.rank > int(p, 'entryRank', ID) || !(r.score > 0)) return null
    const atrPeriod = int(p, 'atrPeriod', ID)
    const atr = atrOf(baseFrame(ctx), atrPeriod)[ctx.index]
    if (!finite(atr) || atr <= 0) return null
    const close = ctx.candles[ctx.index].close
    return {
      side: 'long',
      entry: 'market',
      stop: close - num(p, 'stopAtr', ID) * atr,
      tag: 'rs-top',
    }
  },
  manage(ctx) {
    if (!isDecisionDay(ctx)) return null
    const p = ctx.params
    const r = relativeStrengthRank(ctx, int(p, 'lookback', ID))
    // Missing data: hold, the stop still protects.
    if (r === null) return null
    if (r.rank > int(p, 'exitRank', ID) || !(r.score > 0)) {
      return { action: 'close', reason: 'rank-exit' }
    }
    return null
  },
}
