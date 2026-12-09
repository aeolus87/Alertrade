import { atrSeries, type Candle } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import type { OpenPositionView, Params } from '../types.js'
import { f10CounterTrend as strategy } from './f10-counter-trend.js'
import { bars, legRows, makeContext } from './test-utils.js'
import { variantParity } from './variant-parity.js'

type Row = [number, number, number, number]

/**
 * Daily downtrend of Swing(3) pivots: highs 148.5 → 146.5 → 144.5 (bars 9, 19, 29), lows 143.5 →
 * 141.5 → 139.5 (bars 5, 15, 25); then a drop of `lastLeg` bars from 144 and the `last` bar.
 */
function scenario(last: Row, lastLeg = 4): Candle[] {
  const rows = legRows(150, [
    [6, -1],
    [4, 1],
    [6, -1],
    [4, 1],
    [6, -1],
    [4, 1],
    [lastLeg, -1],
  ])
  return bars([...rows, last], '1d')
}

/** D3 hammer under the 139.5 swing low: CLV 0.95, lower wick 1.6 vs body 0.5, upper wick 0.1. */
const HAMMER: Row = [140, 140.6, 138.4, 140.5]

const run = (base: Candle[], params?: Params, index = base.length - 1) =>
  strategy.onBar(
    makeContext({ strategy, market: { base, htf: {} }, index, truncate: false, params }),
  )

describe('F10-COUNTER-TREND', () => {
  it('hammer at the last swing low in a downtrend: long, stop 1 ATR under, target before the swing high', () => {
    const c = scenario(HAMMER)
    const atr = atrSeries(c, 20)[c.length - 1]
    expect(run(c)).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop: 138.4 - atr,
      target: 144.5 - 0.1 * atr,
      tag: 'hammer-swing',
    })
  })

  it('near misses: the hammer stops short of the swing low, or the target pays too little', () => {
    // Two-bar drop to 142: the hammer low (140.6) is more than 0.5 ATR above the 139.5 swing low.
    const c = scenario([142, 142.6, 140.6, 142.5], 2)
    const atr = atrSeries(c, 20)[c.length - 1]
    expect(140.6).toBeGreaterThan(139.5 + 0.5 * atr)
    expect(run(c)).toBeNull()
    expect(run(c, { swingProximityAtr: 1, minRewardToObstacle: 0.4 })).toMatchObject({
      side: 'long',
      tag: 'hammer-swing',
    })
    expect(run(scenario(HAMMER), { minRewardToObstacle: 1.2 })).toBeNull()
  })

  it('TR-PREVBAR closes a long after a close under the previous low', () => {
    const c = scenario(HAMMER)
    const next: Row[] = [
      [140.6, 141, 139.8, 140.2],
      [140.2, 140.4, 138.9, 139.1],
    ]
    const base = [...c, ...bars(next, '1d', c[c.length - 1].openTime + 86_400_000)]
    const position: OpenPositionView = {
      side: 'long',
      entryTime: base[base.length - 2].openTime,
      entryPrice: 140.6,
      qty: 1,
      initialStop: 136.5,
      stop: 136.5,
      barsHeld: 1,
    }
    const manage = (index: number, params?: Params) =>
      strategy.manage?.(
        makeContext({
          strategy,
          market: { base, htf: {} },
          index,
          truncate: false,
          position,
          params,
        }),
      )
    expect(manage(base.length - 2)).toBeNull()
    expect(manage(base.length - 1)).toStrictEqual({ action: 'close', reason: 'prev-bar' })
    expect(manage(base.length - 1, { prevBarTrail: false })).toBeNull()
  })

  it.each<[string, Params]>([
    ['hammer only', { trigger: 'hammer' }],
    ['strong rejection only', { trigger: 'strong-rejection' }],
    ['bull close', { requireBullClose: true }],
    ['power move', { requirePowerMove: true }],
  ])('variant %s is point-in-time', (_name, params) => {
    const r = variantParity(strategy, params)
    expect(r.mismatches).toStrictEqual([])
    expect(r.checked).toBeGreaterThanOrEqual(28)
  })
})
