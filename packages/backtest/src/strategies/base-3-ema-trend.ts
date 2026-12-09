/**
 * BASE-3 — EMA 50/200 trend filter. docs/research/STRATEGY-CATALOG.md Wave 0; BACKTEST-PLAN §4.3:
 * "long when above and flat when below".
 *
 *  - Entry: at the close of any bar with EMA(fast) > EMA(slow) while flat, buy at the next open
 *    (so the first entry is the open after the flip).
 *  - Initial stop: close − atrStopMult × ATR(atrPeriod), a catastrophe stop so every trade has R.
 *  - Exit: manage() closes at the next open after a close with EMA(fast) < EMA(slow).
 *
 * After a stop-out the filter is still long, so the next bar re-enters (subject to the engine's
 * cooldown / daily-loss rules).
 */
import type { DocumentedStrategy } from './doc.js'
import { atrOf, baseFrame, emaOf, finite } from './lib/frame.js'
import { int, num } from './lib/params.js'

const ID = 'BASE-3'

export const base3EmaTrend: DocumentedStrategy = {
  id: ID,
  name: 'EMA 50/200 trend filter (long above, flat below)',
  family: 'baseline',
  source: 'STRATEGY-CATALOG.md#wave-0--baselines-and-engine-checks-build-first',
  interval: '1d',
  warmupBars: 200,
  sides: ['long'],
  defaultParams: { emaFast: 50, emaSlow: 200, atrPeriod: 14, atrStopMult: 3 },
  description:
    'Long while EMA50 is above EMA200, flat below. Initial stop 3 ATR below the signal close; the ' +
    'position is closed at the next open after EMA50 closes below EMA200.',
  paramDocs: {
    emaFast: { description: 'Fast EMA length.' },
    emaSlow: { description: 'Slow EMA length.' },
    atrPeriod: { description: 'ATR period for the initial stop.' },
    atrStopMult: { description: 'Initial stop distance in ATRs below the signal close.' },
  },
  notes: [],
  onBar(ctx) {
    const p = ctx.params
    const f = baseFrame(ctx)
    const i = ctx.index
    const fast = emaOf(f, int(p, 'emaFast', ID))[i]
    const slow = emaOf(f, int(p, 'emaSlow', ID))[i]
    const atr = atrOf(f, int(p, 'atrPeriod', ID))[i]
    if (!finite(fast, slow, atr) || !(fast > slow) || atr <= 0) return null
    const close = ctx.candles[i].close
    return {
      side: 'long',
      entry: 'market',
      stop: close - num(p, 'atrStopMult', ID) * atr,
      tag: 'ema-trend',
    }
  },
  manage(ctx) {
    const p = ctx.params
    const f = baseFrame(ctx)
    const i = ctx.index
    const fast = emaOf(f, int(p, 'emaFast', ID))[i]
    const slow = emaOf(f, int(p, 'emaSlow', ID))[i]
    if (finite(fast, slow) && fast < slow) return { action: 'close', reason: 'ema-cross-down' }
    return null
  },
}
