/**
 * AT-02: Alertrade's own strategy. The short-side mirror of AT-01: a bear-regime breakdown with an
 * ATR chandelier, daily, short only. See docs/research/own-strategies.md#at-02.
 *
 *  - Regime: EMA(emaFast) < EMA(emaSlow) on the signal close.
 *  - Setup: the close is below every close of the prior `breakoutLookback` bars (a fresh breakdown).
 *  - Entry: short at the next open.
 *  - Initial stop: signal close + stopAtr × ATR(atrPeriod).
 *  - Trail: the engine's ATR trailing rule, close + stopAtr × ATR(atrPeriod), lowered after each
 *    close and never raised (a chandelier on closes).
 *  - Exit: the stop, or the next open after EMA(fast) closes above EMA(slow).
 *
 * Why it exists: AT-01 and the other trend strategies are long only, so in a bear market they sit
 * flat and the forward test collects nothing. AT-02 asks whether the same trend logic, mirrored,
 * has an edge on the way down. Parameters are AT-01's, copied unchanged, not fitted.
 *
 * The engine has no funding or borrow model (shorts are simulated as borrowable at no cost), and a
 * position on a listing that stops trading is held at its last close. Both can flatter a short, so
 * the pre-registration adds a funding stress and a check without those trades
 * (docs/research/own-strategies.md#at-02).
 */
import type { DocumentedStrategy } from './doc.js'
import { atrOf, baseFrame, emaOf, finite } from './lib/frame.js'
import { int, num } from './lib/params.js'

const ID = 'AT-02'

export const at02BearBreakdown: DocumentedStrategy = {
  id: ID,
  name: 'Bear-regime breakdown with ATR chandelier, short (own)',
  family: 'own',
  source: 'own-strategies.md#at-02',
  interval: '1d',
  warmupBars: 200,
  sides: ['short'],
  defaultParams: { emaFast: 50, emaSlow: 200, breakoutLookback: 50, atrPeriod: 20, stopAtr: 3 },
  description:
    'While EMA50 is below EMA200, short the next open after a daily close below every close of the ' +
    'prior 50 days. Stop 3 ATR(20) above the signal close, then trail 3 ATR above each close (never ' +
    'raised). Also exit at the next open after EMA50 closes above EMA200.',
  paramDocs: {
    emaFast: { description: 'Fast EMA of the trend regime.', sweep: '[40–60]' },
    emaSlow: { description: 'Slow EMA of the trend regime.', sweep: '[160–240]' },
    breakoutLookback: {
      description: 'Prior closes the signal close must be below.',
      sweep: '[40–60]',
    },
    atrPeriod: { description: 'ATR period for the stop and the trail.', sweep: '[16–24]' },
    stopAtr: {
      description: 'Initial stop and trailing distance, in ATRs above the close.',
      sweep: '[2.4–3.6]',
    },
  },
  notes: [
    "Parameters are AT-01's defaults, copied unchanged before any AT-02 run. They were not fitted.",
    'Registered to run with 10 position slots (pass --max-positions 10), as AT-01B, because the ' +
      '5-slot cap blocked most of AT-01 signals (R-0022).',
    'Design was informed by AT-01 / AT-01B results (R-0022 to R-0024), so it is not independent of ' +
      'them. It is a new trial and counts toward the deflated-Sharpe trial total.',
    'No funding or borrow model: shorts are simulated as borrowable at no cost. Spot prices stand in ' +
      'for perpetual futures prices.',
  ],
  onBar(ctx) {
    const p = ctx.params
    const i = ctx.index
    const lookback = int(p, 'breakoutLookback', ID)
    if (i < lookback) return null
    const f = baseFrame(ctx)
    const fast = emaOf(f, int(p, 'emaFast', ID))[i]
    const slow = emaOf(f, int(p, 'emaSlow', ID))[i]
    const atrPeriod = int(p, 'atrPeriod', ID)
    const atr = atrOf(f, atrPeriod)[i]
    if (!finite(fast, slow, atr) || !(fast < slow) || atr <= 0) return null
    const c = ctx.candles
    const close = c[i].close
    for (let k = i - lookback; k < i; k++) if (c[k].close <= close) return null
    const stopAtr = num(p, 'stopAtr', ID)
    return {
      side: 'short',
      entry: 'market',
      stop: close + stopAtr * atr,
      trailing: { type: 'atr', multiple: stopAtr, period: atrPeriod },
      tag: 'regime-breakdown',
    }
  },
  manage(ctx) {
    const p = ctx.params
    const f = baseFrame(ctx)
    const i = ctx.index
    const fast = emaOf(f, int(p, 'emaFast', ID))[i]
    const slow = emaOf(f, int(p, 'emaSlow', ID))[i]
    if (finite(fast, slow) && fast > slow) return { action: 'close', reason: 'regime-off' }
    return null
  },
}
