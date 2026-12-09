import { emaSeries } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import { base2RandomEntry, createRandomEntry } from './base-2-random.js'
import { base3EmaTrend } from './base-3-ema-trend.js'
import { buyAndHoldBenchmark } from './baselines.js'
import { hashUniform } from './lib/hash.js'
import { bars, legRows, makeContext, SYNTH_T0 } from './test-utils.js'

/** n identical bars O=C=100, H=101, L=99: true range 2, so ATR(any) = 2. */
function constantBars(n: number) {
  return bars(Array.from({ length: n }, () => [100, 101, 99, 100] as [number, number, number, number]))
}

describe('BASE-2 random entry', () => {
  const candles = constantBars(60)
  const market = { base: candles, htf: {} }

  it('signals with the ATR stop, fixed-R target and time stop when the coin says yes', () => {
    const ctx = makeContext({
      strategy: base2RandomEntry,
      market,
      index: 30,
      truncate: false,
      params: { probability: 1, longOnly: true },
    })
    expect(base2RandomEntry.onBar(ctx)).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop: 96, // 100 − 2 × ATR 2
      target: 108, // 100 + 2 × 4
      timeStopBars: 20,
      tag: 'random',
    })
  })

  it('stays out when probability is 0', () => {
    const ctx = makeContext({ strategy: base2RandomEntry, market, index: 30, truncate: false, params: { probability: 0 } })
    expect(base2RandomEntry.onBar(ctx)).toBeNull()
  })

  it('is a pure function of (seed, symbol, bar time) and hits the requested rate', () => {
    const long = bars(Array.from({ length: 4000 }, () => [100, 101, 99, 100] as [number, number, number, number]))
    const m = { base: long, htf: {} }
    const run = (seed: number) =>
      long.map((_, i) =>
        i < 20 ? null : base2RandomEntry.onBar(makeContext({ strategy: base2RandomEntry, market: m, index: i, truncate: false, params: { seed } })),
      )
    const a = run(1)
    expect(run(1)).toStrictEqual(a)
    expect(run(2)).not.toStrictEqual(a)
    const hits = a.filter((s) => s !== null)
    expect(hits.length / 3980).toBeGreaterThan(0.035)
    expect(hits.length / 3980).toBeLessThan(0.065)
    const shorts = hits.filter((s) => s?.side === 'short').length
    expect(shorts / hits.length).toBeGreaterThan(0.35)
    expect(shorts / hits.length).toBeLessThan(0.65)
    expect(hashUniform(1, 'SYNUSDT', long[100].openTime, 'entry')).toBe(
      hashUniform(1, 'SYNUSDT', long[100].openTime, 'entry'),
    )
  })

  it('builds placebo variants for other intervals', () => {
    const s = createRandomEntry({ interval: '1h', id: 'BASE-2-1h' })
    expect(s.interval).toBe('1h')
    expect(s.id).toBe('BASE-2-1h')
  })
})

describe('BASE-3 EMA 50/200 trend filter', () => {
  // 260 rising bars: +1 per bar, H = C + 0.5, L = O − 0.3.
  const up = bars(legRows(100, [[260, 1]]))
  const down = bars(legRows(400, [[260, -1]]))

  it('goes long with a 3-ATR stop when EMA50 > EMA200', () => {
    const i = 259
    const signal = base3EmaTrend.onBar(makeContext({ strategy: base3EmaTrend, market: { base: up, htf: {} }, index: i, truncate: false }))
    // Every bar has true range 1.8 (H − L = 1 + 0.5 + 0.3), so ATR(14) = 1.8.
    expect(signal).toMatchObject({ side: 'long', entry: 'market', tag: 'ema-trend' })
    expect(signal?.stop).toBeCloseTo(up[i].close - 3 * 1.8, 9)
    expect(signal?.target).toBeUndefined()
  })

  it('stays flat when EMA50 < EMA200 and closes an open long on the cross down', () => {
    const ctx = makeContext({ strategy: base3EmaTrend, market: { base: down, htf: {} }, index: 259, truncate: false })
    const closes = down.map((c) => c.close)
    expect(emaSeries(closes, 50)[259]).toBeLessThan(emaSeries(closes, 200)[259])
    expect(base3EmaTrend.onBar(ctx)).toBeNull()
    const position = { side: 'long' as const, entryTime: down[250].openTime, entryPrice: 160, qty: 1, initialStop: 150, stop: 150, barsHeld: 9 }
    const managed = base3EmaTrend.manage?.(
      makeContext({ strategy: base3EmaTrend, market: { base: down, htf: {} }, index: 259, truncate: false, position }),
    )
    expect(managed).toStrictEqual({ action: 'close', reason: 'ema-cross-down' })
  })
})

describe('BASE-1 buy & hold benchmark', () => {
  const day = 86_400_000
  const candles = bars([
    [100, 101, 99, 100],
    [100, 121, 99, 120],
    [120, 121, 89, 90],
    [90, 151, 89, 150],
    [150, 151, 149, 150],
  ])

  it('measures return, drawdown and CAGR over [start, end)', () => {
    const r = buyAndHoldBenchmark(candles, SYNTH_T0 + day, SYNTH_T0 + 4 * day)
    expect(r).not.toBeNull()
    expect(r?.entryPrice).toBe(100) // open of bar 1
    expect(r?.exitPrice).toBe(150) // close of bar 3
    expect(r?.returnPct).toBeCloseTo(50, 10)
    expect(r?.maxDrawdownPct).toBeCloseTo(25, 10) // 120 → 90
    expect(r?.bars).toBe(3)
    expect(r?.cagrPct).toBeCloseTo((Math.pow(1.5, 365.25 / 3) - 1) * 100, 6)
  })

  it('returns null for a window with no bars', () => {
    expect(buyAndHoldBenchmark(candles, SYNTH_T0 + 10 * day, SYNTH_T0 + 11 * day)).toBeNull()
  })
})
