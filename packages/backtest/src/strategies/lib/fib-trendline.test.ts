import { atrSeries, swingsWithConfirmation } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import { bars, legRows } from '../test-utils.js'
import { fibBandAt } from './fib.js'
import { trendlineAt } from './trendline.js'

describe('fibBandAt (CB-04 band of the last confirmed leg)', () => {
  // Swing low 89.5 at bar 9, swing high 110.5 at bar 29 (confirmed at 34), then a pullback.
  const c = bars(
    legRows(100, [
      [10, -1],
      [20, 1],
      [6, -1],
    ]),
    '4h',
  )
  const swings = swingsWithConfirmation(c, 5)

  it('spans 50–61.8% of the leg from the last confirmed swing low to swing high', () => {
    const band = fibBandAt(swings, c, 35, true, 0.5, 0.618)
    expect(band).not.toBeNull()
    expect(band?.origin.index).toBe(9)
    expect(band?.extreme.index).toBe(29)
    expect(band?.leg).toBe(21)
    expect(band?.low).toBeCloseTo(110.5 - 0.618 * 21, 10)
    expect(band?.high).toBeCloseTo(100, 10)
  })

  it('does not use the swing high before it is confirmed', () => {
    expect(fibBandAt(swings, c, 33, true, 0.5, 0.618)?.extreme.index).not.toBe(29)
  })

  it('is void once price trades past the leg origin', () => {
    const deep = bars(
      legRows(100, [
        [10, -1],
        [20, 1],
        [25, -1],
      ]),
      '4h',
    )
    expect(
      fibBandAt(swingsWithConfirmation(deep, 5), deep, deep.length - 1, true, 0.5, 0.618),
    ).toBeNull()
  })
})

describe('trendlineAt (CB-05 line through the last two confirmed swing lows)', () => {
  // Swing lows 89.5 (bar 9) and 95.5 (bar 27, confirmed at 32): slope 1/3 per bar.
  const c = bars(
    legRows(100, [
      [10, -1],
      [12, 1],
      [6, -1],
      [12, 1],
      [4, -1],
    ]),
    '4h',
  )
  const swings = swingsWithConfirmation(c, 5)
  const atr = atrSeries(c, 14)

  it('extrapolates the rising line to the current bar', () => {
    const t = c.length - 1
    const line = trendlineAt(swings, c, t, true, 10, 0.25 * atr[t])
    expect(line?.first.index).toBe(9)
    expect(line?.second.index).toBe(27)
    expect(line?.slope).toBeCloseTo(1 / 3, 10)
    expect(line?.value).toBeCloseTo(89.5 + (t - 9) / 3, 10)
  })

  it('needs anchors at least minGapBars apart and the second one confirmed', () => {
    const t = c.length - 1
    expect(trendlineAt(swings, c, t, true, 20, 0.25 * atr[t])).toBeNull()
    expect(trendlineAt(swings, c, 31, true, 10, 0.25 * atr[31])).toBeNull()
  })

  it('is broken by an earlier close below the line', () => {
    const broken = bars(
      legRows(100, [
        [10, -1],
        [12, 1],
        [6, -1],
        [12, 1],
        [12, -1],
      ]),
      '4h',
    )
    const t = broken.length - 1
    expect(
      trendlineAt(
        swingsWithConfirmation(broken, 5),
        broken,
        t,
        true,
        10,
        0.25 * atrSeries(broken, 14)[t],
      ),
    ).toBeNull()
  })
})
