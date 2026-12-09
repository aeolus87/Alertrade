import { atrSeries, smaSeries } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import { resample } from '../data/resample.js'
import { cb02SmaPullback } from './cb-02-sma-pullback.js'
import { bars, legRows, makeContext } from './test-utils.js'

/**
 * 4H zig-zag: 8 cycles of (60 bars +1, 30 bars −1) — a 15-day cycle, so the 1D series has rising
 * confirmed swings (1D uptrend) and the 1W series no opposing trend. Then `m − 1` up bars and a
 * bullish pin bar (body 0.3, lower wick `wick`) as bar m of the new up leg. The previous cycle top
 * (high 370.5) is the nearest S/R level above.
 */
function scenario(m: number, wick: number) {
  const cycles = Array.from({ length: 8 }, () => [[60, 1], [30, -1]] as Array<[number, number]>).flat()
  const rows = legRows(100, [...cycles, [m - 1, 1]])
  const p = rows[rows.length - 1][3]
  rows.push([p, p + 0.4, p + 0.3 - wick, p + 0.3])
  const base = bars(rows, '4h')
  return { base, htf: { '1d': resample(base, '4h', '1d'), '1w': resample(base, '4h', '1w') } }
}

const signalAtEnd = (market: ReturnType<typeof scenario>) =>
  cb02SmaPullback.onBar(makeContext({ strategy: cb02SmaPullback, market, index: market.base.length - 1, truncate: false }))

describe('CB-02 8/21 SMA pullback', () => {
  it('buys a pin bar touching SMA8: stop past the tail, target at the next S/R level (>= 2R)', () => {
    const market = scenario(21, 3.9)
    const c = market.base
    const t = c.length - 1
    const atr = atrSeries(c, 14)[t]
    const sma8 = smaSeries(c.map((x) => x.close), 8)[t]
    expect(c[t].low).toBeLessThanOrEqual(sma8 + 0.1 * atr)
    const stop = c[t].low - 0.1 * atr
    const previousTop = t - 21 - 30 // last bar of the previous up leg
    expect(c[previousTop].high).toBe(370.5)
    expect((370.5 - c[t].close) / (c[t].close - stop)).toBeGreaterThanOrEqual(2)
    expect(signalAtEnd(market)).toStrictEqual({ side: 'long', entry: 'market', stop, target: 370.5, tag: 'pin-zone' })
  })

  it('uses the 3R fallback target when no level exists above', () => {
    const market = scenario(40, 3.9)
    const c = market.base
    const t = c.length - 1
    const stop = c[t].low - 0.1 * atrSeries(c, 14)[t]
    expect(signalAtEnd(market)).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop,
      target: c[t].close + 3 * (c[t].close - stop),
      tag: 'pin-fallback',
    })
  })

  it('skips the trade when the next level is closer than 2R (RR-GATE)', () => {
    const market = scenario(25, 3.9)
    const c = market.base
    const t = c.length - 1
    const stop = c[t].low - 0.1 * atrSeries(c, 14)[t]
    expect((370.5 - c[t].close) / (c[t].close - stop)).toBeLessThan(2)
    expect(signalAtEnd(market)).toBeNull()
  })

  it('skips a pin whose tail stays above both SMAs', () => {
    const market = scenario(21, 1.5)
    const c = market.base
    const t = c.length - 1
    const sma8 = smaSeries(c.map((x) => x.close), 8)[t]
    expect(c[t].low).toBeGreaterThan(sma8 + 0.1 * atrSeries(c, 14)[t])
    expect(signalAtEnd(market)).toBeNull()
  })
})
