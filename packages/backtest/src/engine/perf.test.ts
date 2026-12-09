import { describe, expect, it } from 'vitest'
import { DEFAULT_COSTS, DEFAULT_RISK, type Candle, type Strategy } from '../types.js'
import { runBacktest } from './run.js'
import { randomWalk } from './test-helpers.js'

const SYMBOLS = 10
const BARS = 80_000
/** Generous: the run itself typically takes ~1-2 s on a laptop. */
const BOUND_MS = 30_000

const trivial: Strategy = {
  id: 'PERF',
  name: 'perf: market long every 24 bars',
  interval: '1h',
  warmupBars: 20,
  defaultParams: {},
  sides: ['long'],
  onBar(ctx) {
    if (ctx.index % 24 !== 0) return null
    const close = ctx.candles[ctx.index].close
    return {
      side: 'long',
      entry: 'market',
      stop: close * 0.98,
      target: close * 1.03,
      timeStopBars: 48,
    }
  },
}

describe('performance', () => {
  it(`${SYMBOLS} symbols × ${BARS} bars with a trivial strategy runs in a few seconds`, () => {
    const data: Record<string, Candle[]> = {}
    for (let k = 0; k < SYMBOLS; k++) data[`SYM${k}USDT`] = randomWalk(BARS, 42 + k)

    const started = performance.now()
    const result = runBacktest({
      strategy: trivial,
      // maxNotionalPct 1000 so the portfolio notional cap doesn't throttle the 10 symbols: this
      // test measures engine throughput, not risk rules.
      config: {
        costs: DEFAULT_COSTS,
        risk: { ...DEFAULT_RISK, maxConcurrentPositions: SYMBOLS, maxNotionalPct: 1000 },
      },
      data,
    })
    const elapsed = performance.now() - started
    console.info(
      `[perf] ${SYMBOLS}×${BARS} bars: ${elapsed.toFixed(0)} ms, ${result.trades.length} trades, ${result.blocked.length} blocked`,
    )
    expect(result.equity).toHaveLength(BARS)
    expect(result.trades.length).toBeGreaterThan(10_000)
    expect(elapsed).toBeLessThan(BOUND_MS)
  }, 120_000)
})
