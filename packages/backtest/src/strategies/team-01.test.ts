import { describe, expect, it } from 'vitest'
import type { OpenPositionView } from '../types.js'
import { team01 } from './team-01.js'
import { bars, legRows, makeContext } from './test-utils.js'

/**
 * 12 cycles of (20 bars +1, 7 bars −1.5): a rising zig-zag with EMA50 > EMA200 and rising swing
 * highs and lows. Then one more cycle, whose 7-bar pullback drives Stoch %K under 20, and two up
 * bars. The first up bar's Heikin Ashi candle is still bearish; the second is bullish with %K above
 * %D, so the trigger is the last bar.
 */
const CYCLE: Array<[number, number]> = [
  [20, 1],
  [7, -1.5],
]
const cycles = (n: number) => Array.from({ length: n }, () => CYCLE).flat()

describe('TEAM-01', () => {
  const rows = legRows(100, [...cycles(12), [20, 1], [7, -1.5], [2, 1]])
  const candles = bars(rows, '1h')
  const t = candles.length - 1
  const market = { base: candles, htf: {} }
  const at = (index: number, position: OpenPositionView | null = null) =>
    makeContext({ strategy: team01, market, index, truncate: false, position })

  it('buys the first HA-bullish %K>%D bar after the oversold pullback, stop at the last swing low', () => {
    const prevBottom = t - 2 - 7 - 20 // last bar of the previous pullback (a confirmed swing low)
    const top = t - 2 - 7 // last up bar before the final pullback
    const close = candles[t].close
    const stop = candles[prevBottom].low
    const risk = close - stop
    expect(stop).toBeLessThan(close)
    expect(candles[top].high).toBeLessThan(close + 2 * risk) // 2R target is further than the swing
    expect(team01.onBar(at(t - 1))).toBeNull() // HA still bearish on the first up bar
    expect(team01.onBar(at(t))).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop,
      target: close + 2 * risk,
      tag: 'team01-swing-stop',
    })
  })

  it('does not trigger after a shallow pullback that never takes %K under 20', () => {
    const shallow = bars(legRows(100, [...cycles(12), [20, 1], [7, -0.5], [2, 1], [3, 1]]), '1h')
    const m = { base: shallow, htf: {} }
    for (let i = shallow.length - 5; i < shallow.length; i++) {
      expect(team01.onBar(makeContext({ strategy: team01, market: m, index: i, truncate: false }))).toBeNull()
    }
  })

  it("exitMode 'haAfter1R' drops the target and exits on a bearish HA candle once +1R was reached", () => {
    const params = { exitMode: 'haAfter1R' }
    const signal = team01.onBar(makeContext({ strategy: team01, market, index: t, truncate: false, params }))
    expect(signal?.target).toBeUndefined()
    // Long opened 5 bars before the last top with R = 1: the up bars reach +1R, and by the 6th
    // bar of the pullback the Heikin Ashi candle is bearish.
    const top = t - 2 - 7
    const entryIdx = top - 5
    const entryPrice = candles[entryIdx].open
    const position: OpenPositionView = {
      side: 'long',
      entryTime: candles[entryIdx].openTime,
      entryPrice,
      qty: 1,
      initialStop: entryPrice - 1,
      stop: entryPrice - 1,
      barsHeld: t - 3 - entryIdx,
    }
    const ctx = (index: number, pos = position) =>
      makeContext({ strategy: team01, market, index, truncate: false, position: pos, params })
    expect(team01.manage?.(ctx(t - 3))).toStrictEqual({ action: 'close', reason: 'ha-against-after-1R' })
    // Same bar, but R = 20 so +1R was never reached: hold.
    expect(team01.manage?.(ctx(t - 3, { ...position, initialStop: entryPrice - 20, stop: entryPrice - 20 }))).toBeNull()
    expect(team01.manage?.(at(t - 3, position))).toBeNull() // default exitMode keeps the fixed target
  })
})
