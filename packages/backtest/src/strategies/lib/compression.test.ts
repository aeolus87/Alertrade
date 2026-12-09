import { describe, expect, it } from 'vitest'
import { bars, legRows } from '../test-utils.js'
import { tightBox, volumeBase } from './compression.js'
import { stopEntryLive } from './rolling-order.js'

describe('tightBox (PA D5 buildup)', () => {
  // 20 wide bars, then 10 bars of range 0.5 inside [100, 101].
  const rows: Array<[number, number, number, number]> = []
  for (let k = 0; k < 20; k++) rows.push([100, 101.5, 99.5, k % 2 === 0 ? 101 : 100])
  for (let k = 0; k < 10; k++)
    rows.push(k % 2 === 0 ? [100.2, 100.7, 100.2, 100.6] : [100.6, 100.6, 100.1, 100.2])
  const c = bars(rows, '4h')
  const t = c.length - 1
  const opts = { bars: 10, heightAtr: 1.5, meanRangeAtr: 0.75 }

  it('returns the last `bars` bars when height and mean range are small enough', () => {
    expect(tightBox(c, 1, t, opts)).toStrictEqual({ low: 100.1, high: 100.7, start: 20, end: t })
  })

  it('rejects a box that is too tall, too noisy or too long', () => {
    expect(tightBox(c, 1, t, { ...opts, heightAtr: 0.25 })).toBeNull()
    expect(tightBox(c, 1, t, { ...opts, meanRangeAtr: 0.2 })).toBeNull()
    expect(tightBox(c, 1, t, { ...opts, bars: 11 })).toBeNull()
    expect(tightBox(c, Number.NaN, t, opts)).toBeNull()
  })
})

describe('volumeBase (CR-10 leg-in + quiet base)', () => {
  // 20 flat bars (volume 1000), a 3-bar rally of +1/bar on volume 3000, then a 4-bar base on 500.
  const rows = legRows(100, [
    [20, 0],
    [3, 1],
  ])
  for (let k = 0; k < 4; k++) rows.push([103, 103.4, 102.8, k % 2 === 0 ? 103.2 : 103])
  const c = bars(rows, '4h').map((b, i) => ({ ...b, volume: i < 20 ? 1000 : i < 23 ? 3000 : 500 }))
  const t = c.length - 1
  const vma = c.map(() => 1000)
  const opts = { minBars: 3, maxBars: 8, rangeAtr: 1.5, legBars: 3, legAtr: 2, legVolBars: 2 }

  it('finds the longest qualifying base after a loud leg-in in the trade direction', () => {
    expect(volumeBase(c, 1, vma, t, true, opts)).toStrictEqual({
      low: 102.8,
      high: 103.4,
      start: 23,
      end: t,
    })
  })

  it('needs the leg in the trade direction, a quiet base and loud leg bars', () => {
    expect(volumeBase(c, 1, vma, t, false, opts)).toBeNull()
    expect(
      volumeBase(
        c.map((b, i) => (i >= 23 ? { ...b, volume: 1500 } : b)),
        1,
        vma,
        t,
        true,
        opts,
      ),
    ).toBeNull()
    expect(volumeBase(c, 1, vma, t, true, { ...opts, legVolBars: 4 })).toBeNull()
    expect(volumeBase(c, 1, vma, t, true, { ...opts, legAtr: 4 })).toBeNull()
  })
})

describe('stopEntryLive (re-issued one-bar stop orders)', () => {
  const c = bars(
    [
      [100, 102, 99, 101],
      [101, 101.5, 100, 101],
      [101, 101.8, 100.5, 101.2],
      [101.2, 102.5, 100.8, 102],
    ],
    '4h',
  )

  it('stays live until a later bar trades through the entry or beyond the cancel level', () => {
    expect(stopEntryLive(c, 0, 0, true, 102, 99)).toBe(true)
    expect(stopEntryLive(c, 0, 2, true, 102, 99)).toBe(true)
    expect(stopEntryLive(c, 0, 3, true, 102, 99)).toBe(false)
    expect(stopEntryLive(c, 0, 2, true, 102, 100.2)).toBe(false)
  })

  it('mirrors for shorts', () => {
    expect(stopEntryLive(c, 0, 3, false, 99, 103)).toBe(true)
    expect(stopEntryLive(c, 0, 1, false, 100, 103)).toBe(false)
    expect(stopEntryLive(c, 0, 3, false, 99, 102.2)).toBe(false)
  })
})
