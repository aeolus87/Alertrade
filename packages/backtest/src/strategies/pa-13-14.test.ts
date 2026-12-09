import { describe, expect, it } from 'vitest'
import type { OpenPositionView } from '../types.js'
import { pa13StopAndReverse, sarSide } from './pa-13-sar.js'
import { pa14HighBreakout } from './pa-14-200d-high.js'
import { bars, legRows, makeContext } from './test-utils.js'

describe('PA-13 prior-day high/low stop-and-reverse', () => {
  const candles = bars([
    [100, 105, 95, 100], // 0
    [100, 106, 97, 104], // 1: higher high, higher low -> long
    [104, 105, 98, 103], // 2: inside bar -> still long
    [103, 104, 96, 97], // 3: lower low only -> short
    [97, 107, 94, 100], // 4: outside bar -> skipped, still short
    [100, 108, 95, 107], // 5: higher high, higher low -> long
  ])
  const market = { base: candles, htf: {} }
  const at = (index: number, position: OpenPositionView | null = null) =>
    makeContext({ strategy: pa13StopAndReverse, market, index, truncate: false, position })

  it('derives the always-in side from the last bar that broke exactly one prior extreme', () => {
    expect([1, 2, 3, 4, 5].map((i) => sarSide(candles, i, 500))).toStrictEqual([1, 1, -1, -1, 1])
  })

  it('enters on the SAR side at market with the opposite prior extreme as stop', () => {
    expect(pa13StopAndReverse.onBar(at(1))).toStrictEqual({ side: 'long', entry: 'market', stop: 97, tag: 'sar-long' })
    expect(pa13StopAndReverse.onBar(at(3))).toStrictEqual({ side: 'short', entry: 'market', stop: 104, tag: 'sar-short' })
  })

  it('an outside bar does not flip the side (adverse same-bar rule), and bar 0 has no prior bar', () => {
    expect(pa13StopAndReverse.onBar(at(4))).toStrictEqual({ side: 'short', entry: 'market', stop: 107, tag: 'sar-short' })
    expect(pa13StopAndReverse.onBar(at(0))).toBeNull()
  })

  it('trails the stop to the prior bar extreme, tighten-only', () => {
    const long: OpenPositionView = { side: 'long', entryTime: candles[2].openTime, entryPrice: 104, qty: 1, initialStop: 97, stop: 97, barsHeld: 1 }
    expect(pa13StopAndReverse.manage?.(at(2, long))).toStrictEqual({ action: 'moveStop', stop: 98, reason: 'prior-low' })
    expect(pa13StopAndReverse.manage?.(at(3, { ...long, stop: 98 }))).toBeNull()
    const short: OpenPositionView = { side: 'short', entryTime: candles[4].openTime, entryPrice: 97, qty: 1, initialStop: 104, stop: 104, barsHeld: 1 }
    expect(pa13StopAndReverse.manage?.(at(4, short))).toBeNull() // high 107 is above the stop
  })
})

describe('PA-14 200-day-high breakout', () => {
  // 230 bars rising +1 per bar (H = C + 0.5): every bar makes a new 200-bar high above SMA200.
  const rising = bars(legRows(100, [[230, 1]]))

  it('buys a new 200-bar high above the 200 SMA with the stop 20% under the signal high', () => {
    const i = 229
    const ctx = makeContext({ strategy: pa14HighBreakout, market: { base: rising, htf: {} }, index: i, truncate: false })
    const signal = pa14HighBreakout.onBar(ctx)
    expect(signal).toStrictEqual({ side: 'long', entry: 'market', stop: rising[i].high * 0.8, tag: 'new-high' })
    expect(rising[i].high).toBe(330.5)
  })

  it('does not buy a bar whose high is a hair below the 200-bar high', () => {
    const candles = bars(legRows(100, [[229, 1]]))
    const prev = candles[228]
    // Last bar: closes above SMA200 but its high is 0.01 below the prior bar's high.
    candles.push({ ...prev, openTime: prev.openTime + 86_400_000, open: prev.close, high: prev.high - 0.01, low: prev.close - 1, close: prev.close - 0.2 })
    const ctx = makeContext({ strategy: pa14HighBreakout, market: { base: candles, htf: {} }, index: 229, truncate: false })
    expect(pa14HighBreakout.onBar(ctx)).toBeNull()
  })

  it('raises the stop to 80% of the latest high, never lowers it', () => {
    const position: OpenPositionView = { side: 'long', entryTime: rising[220].openTime, entryPrice: 320, qty: 1, initialStop: 255, stop: 255, barsHeld: 9 }
    const ctx = (stop: number) =>
      makeContext({ strategy: pa14HighBreakout, market: { base: rising, htf: {} }, index: 229, truncate: false, position: { ...position, stop } })
    expect(pa14HighBreakout.manage?.(ctx(255))).toStrictEqual({ action: 'moveStop', stop: 330.5 * 0.8, reason: 'trail-20pct' })
    expect(pa14HighBreakout.manage?.(ctx(300))).toBeNull()
  })
})
