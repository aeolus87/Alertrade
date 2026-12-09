import { atrSeries, smaSeries } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import { pa10MaPullback } from './pa-10-ma-pullback.js'
import { bars, legRows, makeContext } from './test-utils.js'

/**
 * 10 zig-zag cycles (20 bars +1, 7 bars −1.5) for warm-up and rising structure, then a 55-bar
 * impulse (A → B) and a 10-bar pullback of −1.5, ending in a hammer whose low reaches SMA50:
 * retracement ≈ 0.33 with the low far below SMA20 (so not "strong"), and within 1 ATR of SMA50
 * ("healthy").
 */
function scenario(hammerUpperWick: number) {
  const cycles = Array.from({ length: 10 }, () => [[20, 1], [7, -1.5]] as Array<[number, number]>).flat()
  const rows = legRows(100, [...cycles, [55, 1], [10, -1.5]])
  const p = rows[rows.length - 1][3]
  rows.push([p - 0.2, p + hammerUpperWick, p - 3, p]) // body 0.2, lower wick 2.8
  return bars(rows)
}

describe('PA-10 MA pullback bounce', () => {
  it('buys a hammer at SMA50 in a healthy pullback: stop 1 ATR under min(low, SMA50), target just under B', () => {
    const candles = scenario(0.1)
    const t = candles.length - 1
    const top = t - 11 // last bar of the impulse = swing high B
    const atr = atrSeries(candles, 20)[t]
    const sma50 = smaSeries(candles.map((c) => c.close), 50)[t]
    const low = candles[t].low
    expect(Math.abs(low - sma50)).toBeLessThanOrEqual(atr)
    const signal = pa10MaPullback.onBar(makeContext({ strategy: pa10MaPullback, market: { base: candles, htf: {} }, index: t, truncate: false }))
    expect(signal).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop: Math.min(low, sma50) - atr,
      target: candles[top].high - 0.1 * atr,
      tag: 'healthy-ma-hammer',
    })
  })

  it('does not buy the same bar when its upper wick is too long to be a hammer', () => {
    const candles = scenario(1) // upper wick 1 > 0.1 × range
    const t = candles.length - 1
    expect(pa10MaPullback.onBar(makeContext({ strategy: pa10MaPullback, market: { base: candles, htf: {} }, index: t, truncate: false }))).toBeNull()
  })

  it("healthyExit 'trailAtr3' replaces the target with a 3-ATR(20) trailing stop", () => {
    const candles = scenario(0.1)
    const t = candles.length - 1
    const signal = pa10MaPullback.onBar(
      makeContext({ strategy: pa10MaPullback, market: { base: candles, htf: {} }, index: t, truncate: false, params: { healthyExit: 'trailAtr3' } }),
    )
    expect(signal?.target).toBeUndefined()
    expect(signal?.trailing).toStrictEqual({ type: 'atr', multiple: 3, period: 20 })
  })
})
