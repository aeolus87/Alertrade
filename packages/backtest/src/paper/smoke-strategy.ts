/**
 * PAPER-SMOKE: a deliberately simple SMA-cross strategy used only to smoke-test the paper bot's
 * plumbing on live data when the registry has no strategy yet (CLI: `--smoke-strategy`).
 * It is not a research strategy and is not in the registry.
 */
import type { Candle, Signal, Strategy, StrategyContext } from '../types.js'

export const PAPER_SMOKE_ID = 'PAPER-SMOKE'

function sma(candles: readonly Candle[], period: number): number[] {
  const out = new Array<number>(candles.length).fill(Number.NaN)
  let sum = 0
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close
    if (i >= period) sum -= candles[i - period].close
    if (i >= period - 1) out[i] = sum / period
  }
  return out
}

export const paperSmokeStrategy: Strategy = {
  id: PAPER_SMOKE_ID,
  name: 'Paper bot smoke test (SMA cross)',
  interval: '1h',
  warmupBars: 50,
  defaultParams: { fast: 10, slow: 30, stopLookback: 10, targetR: 2 },
  sides: ['long', 'short'],
  onBar(ctx: StrategyContext): Signal | null {
    const fast = Number(ctx.params.fast)
    const slow = Number(ctx.params.slow)
    const lookback = Number(ctx.params.stopLookback)
    const targetR = Number(ctx.params.targetR)
    const f = ctx.memo(`sma:${fast}`, () => sma(ctx.candles, fast))
    const s = ctx.memo(`sma:${slow}`, () => sma(ctx.candles, slow))
    const i = ctx.index
    if (i < 1 || !(f[i - 1] > 0) || !(s[i - 1] > 0)) return null
    const crossUp = f[i - 1] <= s[i - 1] && f[i] > s[i]
    const crossDown = f[i - 1] >= s[i - 1] && f[i] < s[i]
    if (!crossUp && !crossDown) return null
    let low = Number.POSITIVE_INFINITY
    let high = Number.NEGATIVE_INFINITY
    for (let k = Math.max(0, i - lookback + 1); k <= i; k++) {
      low = Math.min(low, ctx.candles[k].low)
      high = Math.max(high, ctx.candles[k].high)
    }
    const close = ctx.candles[i].close
    if (crossUp) {
      return {
        side: 'long',
        entry: 'market',
        stop: low,
        target: close + targetR * (close - low),
        tag: 'x-up',
      }
    }
    return {
      side: 'short',
      entry: 'market',
      stop: high,
      target: close - targetR * (high - close),
      tag: 'x-down',
    }
  },
}
