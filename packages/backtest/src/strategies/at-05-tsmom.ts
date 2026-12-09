/**
 * AT-05: time-series momentum (TSMOM), weekly, long only, on each coin's own past return. The
 * design comes from the academic literature, not from our own runs. See
 * docs/research/own-strategies.md#at-05.
 *
 *  - Decision day: bars that open on Sunday (UTC); orders fill at the Monday open.
 *  - Signal: the coin's own `lookback`-day return at the Sunday close.
 *  - Entry: return > 0. Exit (on decision days): return <= 0.
 *  - Stop: every trade needs one; stopAtr × ATR(atrPeriod) below the signal close, fixed (no
 *    trail). It only guards against a collapse between decision days.
 *
 * Unlike AT-04 there is no ranking: each coin is judged against its own history only. When more
 * coins qualify than there are slots, the engine's random slot order decides which get one.
 */
import type { StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import { atrOf, baseFrame, finite } from './lib/frame.js'
import { int, num } from './lib/params.js'

const ID = 'AT-05'
const SUNDAY = 0

const isDecisionDay = (ctx: StrategyContext): boolean =>
  new Date(ctx.candles[ctx.index].openTime).getUTCDay() === SUNDAY

/** The coin's own return over `lookback` bars ending at the current bar, or null. */
export function ownMomentum(ctx: StrategyContext, lookback: number): number | null {
  const i = ctx.index
  if (i < lookback) return null
  const then = ctx.candles[i - lookback].close
  const now = ctx.candles[i].close
  if (!(then > 0) || !(now > 0)) return null
  return now / then - 1
}

export const at05Tsmom: DocumentedStrategy = {
  id: ID,
  name: 'Time-series momentum, weekly (literature)',
  family: 'own',
  source: 'own-strategies.md#at-05',
  interval: '1d',
  warmupBars: 60,
  sides: ['long'],
  defaultParams: { lookback: 28, atrPeriod: 20, stopAtr: 3 },
  description:
    'Every Sunday close, buy at the Monday open each coin whose own 28-day return is positive; sell ' +
    'a holding on a Sunday when its 28-day return is zero or negative. Fixed stop 3 ATR(20) below ' +
    'the signal close.',
  paramDocs: {
    lookback: { description: 'Momentum lookback in daily bars (4 weeks).', sweep: '[22–34]' },
    atrPeriod: { description: 'ATR period of the protective stop.', sweep: '[16–24]' },
    stopAtr: { description: 'Protective stop distance in ATRs (fixed).', sweep: '[2.4–3.6]' },
  },
  notes: [
    'From the literature: crypto returns show time-series momentum at 1–4 (up to 8) week ' +
      'horizons, and time-series momentum is reported stronger than cross-sectional momentum. ' +
      '28 days (4 weeks) was chosen inside that range before any AT-05 run. Not fitted.',
    'Registered to run with 10 position slots (pass --max-positions 10), as AT-01B / AT-03 / AT-04.',
    'Known before writing it: our earlier positive results all ride the 2020–21 altcoin season, ' +
      'and the literature says time-series momentum is concentrated in bull markets. It is a new ' +
      'trial and counts toward the deflated-Sharpe trial total.',
  ],
  onBar(ctx) {
    if (!isDecisionDay(ctx)) return null
    const p = ctx.params
    const m = ownMomentum(ctx, int(p, 'lookback', ID))
    if (m === null || !(m > 0)) return null
    const atrPeriod = int(p, 'atrPeriod', ID)
    const atr = atrOf(baseFrame(ctx), atrPeriod)[ctx.index]
    if (!finite(atr) || atr <= 0) return null
    const close = ctx.candles[ctx.index].close
    return {
      side: 'long',
      entry: 'market',
      stop: close - num(p, 'stopAtr', ID) * atr,
      tag: 'tsmom',
    }
  },
  manage(ctx) {
    if (!isDecisionDay(ctx)) return null
    const m = ownMomentum(ctx, int(ctx.params, 'lookback', ID))
    if (m !== null && !(m > 0)) return { action: 'close', reason: 'momentum-off' }
    return null
  },
}
