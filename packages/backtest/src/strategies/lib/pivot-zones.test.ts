import { atrSeries, swingsWithConfirmation } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import { bars, legRows } from '../test-utils.js'
import type { Zone } from './levels.js'
import { nextLevelTarget, paramKey, pivotZones, roomToNextLevel } from './pivot-zones.js'

const zone = (low: number, high: number): Zone => ({
  low,
  high,
  count: 2,
  firstIndex: 0,
  lastIndex: 0,
  lastHighIndex: -1,
  lastLowIndex: -1,
})

describe('pivotZones', () => {
  // Double top at 120.5 (bars 19 and 35), double bottom at 111.5 (bars 27 and 43), Swing(5).
  const c = bars(
    legRows(100, [
      [20, 1],
      [8, -1],
      [8, 1],
      [8, -1],
      [10, 1],
    ]),
    '4h',
  )
  const swings = swingsWithConfirmation(c, 5)
  const atr = atrSeries(c, 14)
  const opts = { lookback: 300, clusterAtr: 0.5, minSwings: 2, minWidthAtr: 0.25 }

  it('builds a zone only once its second pivot is confirmed (pivot bar + lookback)', () => {
    expect(pivotZones(swings, 39, atr[39], opts)).toStrictEqual([])
    const zones = pivotZones(swings, 40, atr[40], opts)
    expect(zones).toHaveLength(1)
    expect(zones[0].count).toBe(2)
    expect(zones[0].low).toBeLessThan(120.5)
    expect(zones[0].high).toBeGreaterThan(120.5)
    expect(zones[0].high - zones[0].low).toBeCloseTo(0.25 * atr[40], 10)
    expect(pivotZones(swings, 48, atr[48], opts).map((z) => z.count)).toStrictEqual([2, 2])
  })

  it('treats every confirmed pivot as a level with minSwings = 1 and no padding', () => {
    const levels = pivotZones(swings, 48, atr[48], { ...opts, minSwings: 1, minWidthAtr: 0 })
    expect(levels.map((z) => [z.low, z.high])).toStrictEqual([
      [111.5, 111.5],
      [120.5, 120.5],
    ])
  })

  it('drops pivots older than the lookback and returns [] without a usable ATR', () => {
    expect(pivotZones(swings, 48, atr[48], { ...opts, lookback: 10 })).toStrictEqual([])
    expect(pivotZones(swings, 48, Number.NaN, opts)).toStrictEqual([])
    expect(pivotZones(swings, -1, 1, opts)).toStrictEqual([])
  })
})

describe('nextLevelTarget (T-NEXT + RR-GATE)', () => {
  it('targets the near edge of the closest level beyond the entry', () => {
    expect(nextLevelTarget([zone(110, 111), zone(106, 107)], 100, 2, true, 2, 3)).toStrictEqual({
      target: 106,
      fromLevel: true,
    })
    expect(nextLevelTarget([zone(93, 94), zone(80, 81)], 100, 2, false, 2, 3)).toStrictEqual({
      target: 94,
      fromLevel: true,
    })
  })

  it('ignores a level straddling the entry and falls back to fallbackR·R when nothing is beyond', () => {
    expect(nextLevelTarget([zone(99, 101)], 100, 2, true, 2, 3)).toStrictEqual({
      target: 106,
      fromLevel: false,
    })
    expect(nextLevelTarget([], 100, 2, false, 2, 3)).toStrictEqual({ target: 94, fromLevel: false })
  })

  it('skips the trade when the level is closer than minRR', () => {
    expect(nextLevelTarget([zone(103, 104)], 100, 2, true, 2, 3)).toBeNull()
    expect(nextLevelTarget([], 100, 0, true, 2, 3)).toBeNull()
  })
})

describe('roomToNextLevel', () => {
  it('passes with no level or a far one, fails with a near one', () => {
    expect(roomToNextLevel([], 100, 2, true, 2)).toBe(true)
    expect(roomToNextLevel([zone(104, 105)], 100, 2, true, 2)).toBe(true)
    expect(roomToNextLevel([zone(103, 104)], 100, 2, true, 2)).toBe(false)
    expect(roomToNextLevel([zone(96, 97)], 100, 2, false, 2)).toBe(false)
  })
})

describe('paramKey', () => {
  it('is independent of key order', () => {
    expect(paramKey({ b: 1, a: 'x', c: true })).toBe('a=x&b=1&c=true')
    expect(paramKey({ c: true, b: 1, a: 'x' })).toBe(paramKey({ a: 'x', b: 1, c: true }))
  })
})
