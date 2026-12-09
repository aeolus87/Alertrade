import { atrSeries, type Candle } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import type { Params } from '../types.js'
import { f8VolumeSignal as strategy } from './f8-volume-signal.js'
import { bars, legRows, makeContext } from './test-utils.js'
import { variantParity } from './variant-parity.js'

type Bar = [number, number, number, number, number]

/**
 * 15m uptrend (confirmed swing highs 108.5 → 112.5 → 116.5, lows 103.5 → 107.5 → 111.5) up to 120
 * at bar 43, all on volume 1000; then the extra bars (OHLC + volume) from bar 44 on.
 */
function scenario(extra: Bar[]): Candle[] {
  const rows = legRows(100, [
    [8, 1],
    [4, -1],
    [8, 1],
    [4, -1],
    [8, 1],
    [4, -1],
    [8, 1],
  ])
  const c = bars(rows, '15m')
  const tail = bars(
    extra.map(([o, h, l, cl]) => [o, h, l, cl]),
    '15m',
    c[c.length - 1].openTime + 15 * 60_000,
  ).map((b, i) => ({ ...b, volume: extra[i][4] }))
  return [...c, ...tail]
}

/** Red, small body (0.2 of a 1.6 range), volume 2000 vs a ~1050 average: a confused bar. */
const CONFUSED: Bar = [120, 120.8, 119.2, 119.8, 2000]

const run = (base: Candle[], params?: Params, index = base.length - 1) =>
  strategy.onBar(
    makeContext({ strategy, market: { base, htf: {} }, index, truncate: false, params }),
  )

describe('F8-VOLUME-SIGNAL', () => {
  it('red confused bar in an uptrend, next bar red on volume: short (CR-11 b)', () => {
    const c = scenario([CONFUSED, [119.8, 119.9, 118.6, 118.8, 1200]])
    const atr = atrSeries(c, 14)[c.length - 1]
    const stop = 120.8 + 0.25 * atr
    expect(run(c)).toStrictEqual({
      side: 'short',
      entry: 'market',
      stop,
      target: 118.8 - 2 * (stop - 118.8),
      tag: 'reversal-short',
    })
    expect(run(c, { mode: 'continuation' })).toBeNull()
  })

  it('next bar quiet, then a close above the confused high: long (CR-12 1)', () => {
    const c = scenario([
      CONFUSED,
      [119.8, 120.5, 119.5, 120.3, 800],
      [120.3, 121.2, 120.1, 121, 900],
    ])
    const atr = atrSeries(c, 14)[c.length - 1]
    const stop = 111.5 - 0.25 * atr
    expect(run(c)).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop,
      target: 121 + 2 * (121 - stop),
      tag: 'continuation-long',
    })
    expect(run(c, { mode: 'reversal' })).toBeNull()
    // Only the first close above the confused high triggers.
    const later = scenario([
      CONFUSED,
      [119.8, 121, 119.5, 120.9, 800],
      [120.9, 121.4, 120.6, 121.2, 900],
    ])
    expect(run(later, undefined, later.length - 2)).toMatchObject({ tag: 'continuation-long' })
    expect(run(later)).toBeNull()
  })

  it('near miss: the same bars with the spike at 1.37x the volume average', () => {
    const quiet: Bar = [...CONFUSED.slice(0, 4), 1400] as Bar
    expect(run(scenario([quiet, [119.8, 119.9, 118.6, 118.8, 1200]]))).toBeNull()
    expect(
      run(scenario([quiet, [119.8, 120.5, 119.5, 120.3, 800], [120.3, 121.2, 120.1, 121, 900]])),
    ).toBeNull()
  })

  it.each<[string, Params]>([
    ['reversal', { mode: 'reversal' }],
    ['continuation', { mode: 'continuation' }],
    ['exhaustion', { mode: 'exhaustion' }],
  ])('mode %s is point-in-time', (_name, params) => {
    const r = variantParity(strategy, params)
    expect(r.mismatches).toStrictEqual([])
    expect(r.checked).toBeGreaterThanOrEqual(28)
    expect(r.signals).toBeGreaterThan(0)
  })
})
