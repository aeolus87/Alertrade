import { atrSeries, type Candle } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import { bars } from '../test-utils.js'
import { findFreshZones, zonesByFirstTouch, type FreshZoneOptions } from './fresh-zones.js'

const OPTS: FreshZoneOptions = {
  baseMaxBars: 3,
  baseBodyAtr: 0.5,
  departureBars: 3,
  departureAtr: 2,
  maxAgeBars: 300,
}

/**
 * 30 warm-up bars (range 1.5, body 1: never "small"), a 2-bar base [99.8, 100.4] at bars 30–31,
 * a rally that closes >= 2 ATR above the base on bar 33, four bars that stay well above it, then a
 * decline whose third bar (40) is the first to reach the zone.
 */
function scenario(): Candle[] {
  const rows: Array<[number, number, number, number]> = []
  for (let k = 0; k < 30; k++)
    rows.push(k % 2 === 0 ? [100, 101.25, 99.75, 101] : [101, 101.25, 99.75, 100])
  rows.push([100, 100.3, 99.8, 100.1], [100.1, 100.4, 99.9, 100])
  rows.push([100, 102.2, 99.9, 102], [102, 104.2, 101.9, 104])
  rows.push(
    [104, 105.2, 103.9, 105],
    [105, 105.1, 103.9, 104],
    [104, 105.2, 103.9, 105],
    [105, 105.1, 103.9, 104],
  )
  rows.push([104, 104.2, 102.4, 102.5], [102.5, 102.6, 101, 101.2], [101.2, 101.3, 100.2, 100.3])
  rows.push([100.3, 101.5, 100.1, 101.4])
  return bars(rows, '4h')
}

describe('findFreshZones', () => {
  const c = scenario()
  const atr = atrSeries(c, 14)

  it('finds the base, its departure bar and its first touch', () => {
    expect(findFreshZones(c, atr, OPTS)).toStrictEqual([
      {
        side: 'demand',
        low: 99.8,
        high: 100.4,
        baseStart: 30,
        baseEnd: 31,
        departIndex: 33,
        firstTouch: 40,
      },
    ])
  })

  it('knows the zone only after the departure bar has closed, untouched until bar 40', () => {
    const at = (t: number) => {
      const cut = c.slice(0, t + 1)
      return findFreshZones(cut, atrSeries(cut, 14), OPTS)
    }
    expect(at(32)).toStrictEqual([])
    expect(at(33).map((z) => [z.departIndex, z.firstTouch])).toStrictEqual([[33, -1]])
    expect(at(39).map((z) => z.firstTouch)).toStrictEqual([-1])
    expect(at(40).map((z) => z.firstTouch)).toStrictEqual([40])
  })

  it('rejects a base longer than baseMaxBars, a slow departure and a touch past maxAgeBars', () => {
    expect(findFreshZones(c, atr, { ...OPTS, baseMaxBars: 1 })).toStrictEqual([])
    expect(findFreshZones(c, atr, { ...OPTS, departureBars: 1 })).toStrictEqual([])
    expect(findFreshZones(c, atr, { ...OPTS, departureAtr: 5 })).toStrictEqual([])
    expect(
      findFreshZones(c, atr, { ...OPTS, maxAgeBars: 8 }).map((z) => z.firstTouch),
    ).toStrictEqual([-1])
  })

  it('mirrors for supply zones', () => {
    const flipped = c.map((b) => ({
      ...b,
      open: 200 - b.open,
      close: 200 - b.close,
      high: 200 - b.low,
      low: 200 - b.high,
    }))
    const zones = findFreshZones(flipped, atrSeries(flipped, 14), OPTS)
    expect(zones).toHaveLength(1)
    expect(zones[0].side).toBe('supply')
    expect(zones[0].low).toBeCloseTo(99.6, 10)
    expect(zones[0].high).toBeCloseTo(100.2, 10)
    expect([zones[0].departIndex, zones[0].firstTouch]).toStrictEqual([33, 40])
  })

  it('groups touched zones by their first-touch bar', () => {
    const byTouch = zonesByFirstTouch(findFreshZones(c, atr, OPTS))
    expect([...byTouch.keys()]).toStrictEqual([40])
    expect(zonesByFirstTouch(findFreshZones(c, atr, { ...OPTS, maxAgeBars: 8 })).size).toBe(0)
  })
})
