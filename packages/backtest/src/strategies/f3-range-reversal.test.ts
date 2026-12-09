import { atrSeries, type Candle } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import type { Params } from '../types.js'
import { f3RangeReversal as strategy } from './f3-range-reversal.js'
import { bars, legRows, makeContext } from './test-utils.js'
import { variantParity } from './variant-parity.js'

type Row = [number, number, number, number]

/**
 * 4H range 100–110: four swing highs at 110.5 (bars 9, 29, 49, 69), three swing lows at 99.5
 * (bars 19, 39, 59), every close inside; then a 9-bar drop to 101 and the `last` bar.
 */
function scenario(last: Row): Candle[] {
  const legs: Array<[number, number]> = []
  for (let k = 0; k < 3; k++) legs.push([10, 1], [10, -1])
  legs.push([10, 1], [9, -1])
  return bars([...legRows(100, legs), last], '4h')
}

/** Bullish pin bar whose low (99.4) reaches the support band and closes back at 101.3. */
const PIN: Row = [101, 101.4, 99.4, 101.3]

const run = (base: Candle[], params?: Params, index = base.length - 1) =>
  strategy.onBar(
    makeContext({ strategy, market: { base, htf: {} }, index, truncate: false, params }),
  )

describe('F3-RANGE-REVERSAL', () => {
  it('pin bar at range support: long, stop under the pin low, target the resistance band', () => {
    const c = scenario(PIN)
    const t = c.length - 1
    const atr = atrSeries(c, 14)[t]
    expect(run(c)).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop: 99.4 - 0.1 * atr,
      target: 110.5 - 0.5 * atr,
      tag: 'pin-range',
    })
    expect(run(c, { timeStop: true })).toMatchObject({ timeStopBars: 24 })
  })

  it('near misses: the same pin mid-range, or a range shorter than rangeMinHeightAtr', () => {
    const mid: Row = PIN.map((v) => v + 3) as Row
    expect(run(scenario(mid))).toBeNull()
    expect(run(scenario(PIN), { rangeMinHeightAtr: 8 })).toBeNull()
  })

  it('green-close (CR-07) accepts any green bar touching the band; bollinger needs a band pierce', () => {
    const green: Row = [100.2, 101, 99.8, 100.9]
    expect(run(scenario(green))).toBeNull()
    expect(run(scenario(green), { signal: 'green-close' })).toMatchObject({
      side: 'long',
      tag: 'green-close-range',
    })
    // Lower Bollinger band (20, 2σ of closes) at the pin bar: about 99.43.
    expect(run(scenario(PIN), { bollinger: true })).toMatchObject({ tag: 'pin-bb-range' })
    const shallow: Row = [101, 101.4, 99.5, 101.3]
    expect(run(scenario(shallow))).toMatchObject({ tag: 'pin-range' })
    expect(run(scenario(shallow), { bollinger: true })).toBeNull()
  })

  it.each<[string, Params]>([
    ['pin', { signal: 'pin' }],
    ['engulfing', { signal: 'engulfing' }],
    ['inside-bar', { signal: 'inside-bar' }],
    ['green-close', { signal: 'green-close' }],
    ['bollinger', { bollinger: true }],
    ['time stop', { timeStop: true }],
  ])('variant %s is point-in-time', (_name, params) => {
    const r = variantParity(strategy, params)
    expect(r.mismatches).toStrictEqual([])
    expect(r.checked).toBeGreaterThanOrEqual(28)
    expect(r.signals).toBeGreaterThan(0)
  })
})
