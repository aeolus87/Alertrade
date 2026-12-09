/**
 * AT-01: Alertrade's own strategy. A trend-regime breakout with an ATR chandelier, daily, long only.
 * See docs/research/own-strategies.md#at-01 for the reasoning and the disclosure of what informed it.
 *
 *  - Regime: EMA(emaFast) > EMA(emaSlow) on the signal close (BASE-3's filter).
 *  - Setup: the close is above every close of the prior `breakoutLookback` bars (momentum resumes).
 *  - Entry: market at the next open.
 *  - Initial stop: signal close − stopAtr × ATR(atrPeriod).
 *  - Trail: the engine's ATR trailing rule, close − stopAtr × ATR(atrPeriod), raised after each close
 *    and never lowered (a chandelier on closes).
 *  - Exit: the stop, or the next open after EMA(fast) closes below EMA(slow).
 *
 * The idea: BASE-3 holds through the whole trend behind a wide catastrophe stop, so a few huge trades
 * carry it and it gives back a lot. PA-14 waits for rare 200-day highs and trails a fixed 20%.
 * AT-01 enters on fresh 50-day breakouts, so it trades more often across more coins. Its stop and
 * trail scale with each coin's volatility, so gains are locked in and it re-enters on the next breakout.
 */
import type { DocumentedStrategy } from './doc.js'
import { atrOf, baseFrame, emaOf, finite } from './lib/frame.js'
import { int, num } from './lib/params.js'

const ID = 'AT-01'

export const at01RegimeBreakout: DocumentedStrategy = {
  id: ID,
  name: 'Trend-regime breakout with ATR chandelier (own)',
  family: 'own',
  source: 'own-strategies.md#at-01',
  interval: '1d',
  warmupBars: 200,
  sides: ['long'],
  defaultParams: { emaFast: 50, emaSlow: 200, breakoutLookback: 50, atrPeriod: 20, stopAtr: 3 },
  description:
    'While EMA50 is above EMA200, buy the next open after a daily close above every close of the prior ' +
    '50 days. Stop 3 ATR(20) below the signal close, then trail 3 ATR below each close (never lowered). ' +
    'Also exit at the next open after EMA50 closes below EMA200.',
  paramDocs: {
    emaFast: { description: 'Fast EMA of the trend regime.', sweep: '[40–60]' },
    emaSlow: { description: 'Slow EMA of the trend regime.', sweep: '[160–240]' },
    breakoutLookback: {
      description: 'Prior closes the signal close must exceed.',
      sweep: '[40–60]',
    },
    atrPeriod: { description: 'ATR period for the stop and the trail.', sweep: '[16–24]' },
    stopAtr: {
      description: 'Initial stop and trailing distance, in ATRs below the close.',
      sweep: '[2.4–3.6]',
    },
  },
  notes: [
    'Defaults were chosen before any AT-01 run, from common values (EMA 50/200, 50-day breakout, ' +
      'chandelier 3 × ATR(20)). They were not fitted.',
    'Design was informed by the in-sample results of BASE-3 and PA-14, so its in-sample evidence is ' +
      'biased upward. OOS, the sealed period and forward paper trading carry the weight.',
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
    if (!finite(fast, slow, atr) || !(fast > slow) || atr <= 0) return null
    const c = ctx.candles
    const close = c[i].close
    for (let k = i - lookback; k < i; k++) if (c[k].close >= close) return null
    const stopAtr = num(p, 'stopAtr', ID)
    return {
      side: 'long',
      entry: 'market',
      stop: close - stopAtr * atr,
      trailing: { type: 'atr', multiple: stopAtr, period: atrPeriod },
      tag: 'regime-breakout',
    }
  },
  manage(ctx) {
    const p = ctx.params
    const f = baseFrame(ctx)
    const i = ctx.index
    const fast = emaOf(f, int(p, 'emaFast', ID))[i]
    const slow = emaOf(f, int(p, 'emaSlow', ID))[i]
    if (finite(fast, slow) && fast < slow) return { action: 'close', reason: 'regime-off' }
    return null
  },
}

/**
 * AT-01B: AT-01's rules and parameters unchanged, registered to run with 10 position slots
 * (engine maxConcurrentPositions 10, `--max-positions 10`) instead of 5. The 5-slot cap blocked
 * 83% of AT-01's signals in R-0022, so AT-01 failed only on the 200-trade bar. A separate id keeps
 * its own spec and trial count (docs/research/own-strategies.md#at-01b).
 */
export const at01bTenSlots: DocumentedStrategy = {
  ...at01RegimeBreakout,
  id: 'AT-01B',
  name: 'Trend-regime breakout with ATR chandelier, 10 slots (own)',
  source: 'own-strategies.md#at-01b',
  notes: [
    ...at01RegimeBreakout.notes,
    'Rules are identical to AT-01; only the engine slot cap differs (10 instead of 5). Pass ' +
      '--max-positions 10 to validate, and to the paper bot.',
  ],
}
