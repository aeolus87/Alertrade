import { atrSeries, type Candle } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import type { Params } from '../types.js'
import { f9Mtf as strategy } from './f9-mtf.js'
import { bars, legRows, makeContext } from './test-utils.js'
import { variantParity } from './variant-parity.js'

type Row = [number, number, number, number]

/** A straight 20-day drop from 150 to 130, then the `last` daily bar. */
const scenario = (last: Row): Candle[] => bars([...legRows(150, [[20, -1]]), last], '1d')

/** Bullish pin bar: tail 2.2 of a 2.5 range, body 0.2, nose 0.1. */
const HAMMER: Row = [130, 130.3, 127.8, 130.2]

const run = (base: Candle[], params?: Params, index = base.length - 1) =>
  strategy.onBar(
    makeContext({ strategy, market: { base, htf: {} }, index, truncate: false, params }),
  )

describe('F9-MTF', () => {
  it("CR-06: daily hammer → long at the next open, stop under its low, out at that day's close", () => {
    const c = scenario(HAMMER)
    const atr = atrSeries(c, 14)[c.length - 1]
    expect(run(c)).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop: 127.8 - 0.25 * atr,
      timeStopBars: 1,
      tag: 'cr06-hammer',
    })
  })

  it('near misses: a nose above 20% of the range is not a pin; patterns and priorDecline filter', () => {
    expect(run(scenario([130, 130.9, 127.8, 130.2]))).toBeNull()
    expect(run(scenario(HAMMER), { patterns: 'engulfing' })).toBeNull()
    // A straight drop has no confirmed lower highs and lows, so the swing trend is not down.
    expect(run(scenario(HAMMER), { priorDecline: true })).toBeNull()
  })

  it('CR-06 takes the lowest low of every matched pattern for the stop', () => {
    // Bear bar, then a bullish engulfing whose first bar holds the lower low (128.5 vs 129).
    const c = bars([
      ...legRows(150, [[20, -1]]),
      [130, 130.2, 128.5, 129.2],
      [129.1, 131, 129, 130.9],
    ])
    const atr = atrSeries(c, 14)[c.length - 1]
    expect(run(c)).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop: 128.5 - 0.25 * atr,
      timeStopBars: 1,
      tag: 'cr06-engulfing',
    })
  })

  it.each<[string, Params]>([
    ['weekly-level', { mode: 'weekly-level' }],
    ['weekly-level, no weekly rejection', { mode: 'weekly-level', requireWeeklyRejection: false }],
    ['prior decline', { priorDecline: true }],
    ['two-day hold', { holdBars: 2 }],
  ])('variant %s is point-in-time', (_name, params) => {
    const r = variantParity(strategy, params)
    expect(r.mismatches).toStrictEqual([])
    expect(r.checked).toBeGreaterThanOrEqual(28)
    expect(r.signals).toBeGreaterThan(0)
  })
})
