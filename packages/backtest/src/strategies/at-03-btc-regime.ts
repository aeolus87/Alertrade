/**
 * AT-03: Alertrade's own strategy. AT-01's rules plus a market-regime filter: new entries only
 * while Bitcoin's daily close is above its own 200-day simple moving average. Daily, long only,
 * 10 position slots. See docs/research/own-strategies.md#at-03.
 *
 *  - Coin rules: exactly AT-01 (EMA50 > EMA200 on the coin, a close above every close of the
 *    prior 50 days, stop and trail 3 ATR(20), exit when the coin's EMA50 closes below EMA200).
 *  - Market filter: a new entry also needs BTC's last daily close BEFORE the signal bar (the
 *    previous day) to be above the SMA(btcSma) of BTC closes ending there. Using the previous day
 *    keeps it identical in batch runs and the paper bot, whatever order symbols are fed in
 *    (StrategyContext.peer). If BTC is not in the run, or missed the previous bar, no entry.
 *  - The filter gates entries only. Open positions keep AT-01's exits.
 *
 * Why: AT-01B passed in-sample but failed out-of-sample (R-0024). Its altcoin breakouts kept
 * failing in 2025 H1 while BTC led. A market filter is the standard answer, and BTC above its
 * 200-day average is the most common form. That idea came from looking at AT-01B's OOS
 * breakdown, so the OOS window is not clean evidence for AT-03 (see the pre-registration).
 */
import { INTERVAL_MS } from '../types.js'
import { at01RegimeBreakout } from './at-01-regime-breakout.js'
import type { DocumentedStrategy } from './doc.js'
import { int } from './lib/params.js'
import type { StrategyContext } from '../types.js'

const ID = 'AT-03'

/** The BTC series names a run may hold: Binance / MEXC spot, then Coinbase (cross-feed). */
export const BTC_SYMBOLS = ['BTCUSDT', 'BTCUSD'] as const

/**
 * True when BTC's last daily close before the current bar is above the simple moving average of
 * the `period` BTC closes ending there. False when BTC is not in the run, missed the previous
 * bar, or has fewer than `period` bars.
 */
export function btcAboveSma(ctx: StrategyContext, period: number): boolean {
  const ms = INTERVAL_MS[ctx.interval]
  const barTime = ctx.candles[ctx.index].openTime
  for (const symbol of BTC_SYMBOLS) {
    const view = ctx.peer(symbol)
    if (view === null) continue
    const c = view.candles
    const i = view.index
    if (c[i].openTime !== barTime - ms || i + 1 < period) return false
    let sum = 0
    for (let k = i - period + 1; k <= i; k++) sum += c[k].close
    return c[i].close > sum / period
  }
  return false
}

export const at03BtcRegime: DocumentedStrategy = {
  id: ID,
  name: 'Trend-regime breakout, BTC above its 200-day average (own)',
  family: 'own',
  source: 'own-strategies.md#at-03',
  interval: '1d',
  warmupBars: 200,
  sides: ['long'],
  defaultParams: { ...at01RegimeBreakout.defaultParams, btcSma: 200 },
  description:
    "AT-01's rules (while the coin's EMA50 is above its EMA200, buy the next open after a daily close " +
    'above every close of the prior 50 days; stop and trail 3 ATR(20) below; exit when EMA50 closes ' +
    "below EMA200), and a new entry also needs BTC's previous daily close above its 200-day simple " +
    'moving average.',
  paramDocs: {
    ...at01RegimeBreakout.paramDocs,
    btcSma: {
      description: "Length of the simple moving average of BTC's daily closes (the market filter).",
      sweep: '[160–240]',
    },
  },
  notes: [
    "Coin rules and their parameters are AT-01's, unchanged. btcSma 200 is the textbook value, set " +
      'before any AT-03 run, not fitted.',
    'Registered to run with 10 position slots (pass --max-positions 10), as AT-01B.',
    "The filter idea came from AT-01B's OOS breakdown (altcoins lost while BTC led in 2025 H1), so " +
      'a pass in that OOS window is weak evidence. The sealed period and forward paper trading carry ' +
      'the weight. It is a new trial and counts toward the deflated-Sharpe trial total.',
    'Needs BTC in the run (BTCUSDT, or BTCUSD on Coinbase); without it there are no entries.',
  ],
  onBar(ctx) {
    const signal = at01RegimeBreakout.onBar(ctx)
    if (signal === null) return null
    if (!btcAboveSma(ctx, int(ctx.params, 'btcSma', ID))) return null
    return { ...signal, tag: 'regime-breakout-btc-on' }
  },
  manage(ctx) {
    return at01RegimeBreakout.manage?.(ctx) ?? null
  },
}
