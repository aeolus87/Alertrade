/**
 * PA-13 — Prior-day high/low stop-and-reverse. docs/research/sources/price-action-secrets.md#pa-13
 * (grade A; the book credits Andrea Unger).
 *
 * The system is always in the market: long until a sell-stop at the prior bar's low reverses it to
 * short, short until a buy-stop at the prior bar's high reverses it to long.
 *
 * Engine mapping (one position or one resting order per symbol, orders placed at bar closes):
 *  - In a position, manage() moves the protective stop to the prior bar's extreme after every close
 *    (long: that bar's low; short: its high). While the position survives a bar, that bar's low is
 *    above the previous stop, so this always tightens and the engine accepts it.
 *  - The reversal is a stop-out followed, at that bar's close, by a market entry the other way at
 *    the next open. The engine cannot open the new side at the stop price inside the same bar, so
 *    the reversal leg starts one bar late (at the next open instead of the stop level).
 *  - Which side the system is on is derived statelessly from prices: scanning back from the current
 *    bar, the most recent bar that traded through exactly ONE of the prior bar's levels sets the
 *    side (through the high → long, through the low → short). A bar that traded through both
 *    (outside bar) flips twice under the card's adverse same-bar rule and ends where it started, so
 *    it is skipped, as are inside bars. No decision in `stateLookback` bars → long (the book starts long).
 *  - When flat (start of data, after a reversal stop-out, after an engine block), enter at market
 *    on that side; the initial stop is the opposite level (long: this bar's low; short: its high).
 */
import type { Candle } from '@alertrade/core'
import type { DocumentedStrategy } from './doc.js'
import { int, oneOf } from './lib/params.js'

const ID = 'PA-13'
const SAME_BAR = ['adverse'] as const

/** +1 long / −1 short: the SAR side after the close of bar `index`. */
export function sarSide(candles: readonly Candle[], index: number, lookback: number): 1 | -1 {
  const stop = Math.max(1, index - lookback + 1)
  for (let i = index; i >= stop; i--) {
    const up = candles[i].high >= candles[i - 1].high
    const down = candles[i].low <= candles[i - 1].low
    if (up && !down) return 1
    if (down && !up) return -1
  }
  return 1
}

export const pa13StopAndReverse: DocumentedStrategy = {
  id: ID,
  name: 'Prior-day high/low stop-and-reverse',
  family: 'F11',
  source: 'sources/price-action-secrets.md#pa-13',
  interval: '1d',
  warmupBars: 1,
  sides: ['long', 'short'],
  defaultParams: { stateLookback: 500, sameBarRule: 'adverse' },
  description:
    'Always in the market: long until the prior bar\'s low trades, then short until the prior ' +
    'bar\'s high trades. Stops trail to the prior bar\'s extreme every bar.',
  paramDocs: {
    stateLookback: {
      description: 'Bars scanned back to find which side the always-in system is on.',
      interpretation: true,
    },
    sameBarRule: {
      description: "Both levels traded in one bar: 'adverse' = assume the losing order (stop first).",
      interpretation: true,
      values: SAME_BAR,
      sweep: '[adverse–intrabar1h]',
    },
  },
  notes: [
    'Reversals are a stop-out plus a market entry at the next open: the new side starts one bar late, not at the stop price inside the reversal bar (engine: one position per symbol, orders only at bar closes).',
    "The card's 1H same-bar sequencing variant (sameBarRule = intrabar1h) is not implemented; outside bars use the adverse order.",
    'The engine\'s cooldown after a loss and daily loss limit interrupt the always-in sequence; run with --cooldown 0 --max-losses-day 0 for the pure system.',
    "The card's regime-filter use (250-day equity slope) is a separate classifier and is not part of this strategy.",
  ],
  onBar(ctx) {
    const p = ctx.params
    oneOf(p, 'sameBarRule', ID, SAME_BAR)
    const lookback = int(p, 'stateLookback', ID)
    const i = ctx.index
    if (i < 1) return null
    const bar = ctx.candles[i]
    const side = sarSide(ctx.candles, i, lookback)
    return side === 1
      ? { side: 'long', entry: 'market', stop: bar.low, tag: 'sar-long' }
      : { side: 'short', entry: 'market', stop: bar.high, tag: 'sar-short' }
  },
  manage(ctx) {
    const pos = ctx.position
    if (pos === null) return null
    const bar = ctx.candles[ctx.index]
    if (pos.side === 'long') {
      return bar.low > pos.stop ? { action: 'moveStop', stop: bar.low, reason: 'prior-low' } : null
    }
    return bar.high < pos.stop ? { action: 'moveStop', stop: bar.high, reason: 'prior-high' } : null
  },
}
