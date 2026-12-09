import { atrSeries, type Candle } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import type { Params } from '../types.js'
import { f4FalseBreakout as strategy } from './f4-false-breakout.js'
import { bars, legRows, makeContext } from './test-utils.js'
import { variantParity } from './variant-parity.js'

type Row = [number, number, number, number]

/**
 * 4H range 100–110: swing highs at 110.5 (bars 9, 29, 49, 69) and lows at 99.5 (bars 19, 39, 59)
 * make two PA D4 zones (padded to 0.25 ATR around 99.5 and 110.5); then a drop to 101 and `last`.
 */
function scenario(last: Row): Candle[] {
  const legs: Array<[number, number]> = []
  for (let k = 0; k < 3; k++) legs.push([10, 1], [10, -1])
  legs.push([10, 1], [9, -1])
  return bars([...legRows(100, legs), last], '4h')
}

/** Pierces the support zone to 98.8 and closes back at 100.9, in the top quarter of its range. */
const TRAP: Row = [101, 101.2, 98.8, 100.9]

const run = (base: Candle[], params?: Params, index = base.length - 1) =>
  strategy.onBar(
    makeContext({ strategy, market: { base, htf: {} }, index, truncate: false, params }),
  )

describe('F4-FALSE-BREAKOUT', () => {
  it('pierce and reclaim of support: long, stop 1 ATR under the spike, target the resistance zone', () => {
    const c = scenario(TRAP)
    const atr = atrSeries(c, 14)[c.length - 1]
    expect(run(c)).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop: 98.8 - atr,
      target: 110.5 - 0.125 * atr,
      tag: 'level-clv',
    })
    // The support zone is on the range's lower boundary, so the range context passes too.
    expect(run(c, { context: 'range' })).toMatchObject({ tag: 'level-clv' })
  })

  it('near misses: a pierce deeper than maxPierceAtr, or a close that stays below the zone', () => {
    expect(run(scenario([101, 101.2, 96.5, 100.9]))).toBeNull()
    // Closes in the top of its own range (CLV 0.89) but under the zone's padded low (~99.27).
    expect(run(scenario([99, 99.25, 98.8, 99.2]))).toBeNull()
  })

  // minSignals 0: the range context and the PowerMove filter never fire on this synthetic market,
  // so their parity check only covers bars where they stay silent.
  it.each<[string, Params, number]>([
    ['ibfb', { setup: 'ibfb' }, 1],
    ['volume', { setup: 'volume' }, 1],
    ['engulfing trigger', { trigger: 'engulfing' }, 1],
    ['reclaim in 3 bars', { reclaimBars: 3 }, 1],
    ['ranging context', { context: 'ranging' }, 1],
    ['range context', { context: 'range' }, 0],
    ['trend context', { context: 'trend' }, 1],
    ['power move', { powerMove: true }, 0],
  ])('variant %s is point-in-time', (_name, params, minSignals) => {
    const r = variantParity(strategy, params)
    expect(r.mismatches).toStrictEqual([])
    expect(r.checked).toBeGreaterThanOrEqual(28)
    expect(r.signals).toBeGreaterThanOrEqual(minSignals)
  })
})
