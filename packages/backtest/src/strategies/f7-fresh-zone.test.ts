import { atrSeries, swingsWithConfirmation, type Candle } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import type { Params } from '../types.js'
import { f7FreshZone as strategy } from './f7-fresh-zone.js'
import { pivotZones } from './lib/pivot-zones.js'
import { bars, makeContext } from './test-utils.js'

type Row = [number, number, number, number]

/**
 * Demand zone [99.8, 100.4]: 30 warm-up bars, a 2-bar small-body base (bars 30–31), a departure
 * close >= 2 ATR above it on bar 33, four bars well above, then a decline whose bar 40 is the first
 * to reach the zone (a bearish bar). `after` rows follow bar 40.
 */
function scenario(after: Row[], firstTouch: Row = [101.2, 101.3, 100.2, 100.3]): Candle[] {
  const rows: Row[] = []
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
  rows.push([104, 104.2, 102.4, 102.5], [102.5, 102.6, 101, 101.2], firstTouch)
  rows.push(...after)
  return bars(rows, '4h')
}

const ENGULF: Row = [100.2, 101.8, 100.0, 101.7]
const flip = (c: Candle[]): Candle[] =>
  c.map((b) => ({
    ...b,
    open: 200 - b.open,
    close: 200 - b.close,
    high: 200 - b.low,
    low: 200 - b.high,
  }))

const run = (base: Candle[], params?: Params, index = base.length - 1) =>
  strategy.onBar(
    makeContext({ strategy, market: { base, htf: {} }, index, truncate: false, params }),
  )

/** T-NEXT with the strategy's default level settings, for the expected target. */
function expectedTarget(c: Candle[], t: number, entry: number, stop: number, long: boolean) {
  const atr = atrSeries(c, 14)[t]
  const levels = pivotZones(swingsWithConfirmation(c, 5), t, atr, {
    lookback: 300,
    clusterAtr: 0.5,
    minSwings: 2,
    minWidthAtr: 0.25,
  })
  expect(levels.filter((z) => (long ? z.low > entry : z.high < entry))).toStrictEqual([])
  return entry + (long ? 3 : -3) * Math.abs(entry - stop)
}

describe('F7-FRESH-ZONE', () => {
  it('buys a bullish engulfing on the first return to a fresh demand zone', () => {
    const c = scenario([ENGULF])
    const t = c.length - 1
    const stop = 99.8 - 0.1 * atrSeries(c, 14)[t]
    expect(run(c)).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop,
      target: expectedTarget(c, t, c[t].close, stop, true),
      tag: 'engulfing-demand-fallback',
    })
  })

  it('sells the mirror: bearish engulfing on the first return to a fresh supply zone', () => {
    const c = flip(scenario([ENGULF]))
    const t = c.length - 1
    const stop = 200 - 99.8 + 0.1 * atrSeries(c, 14)[t]
    const signal = run(c)
    expect(signal).toMatchObject({
      side: 'short',
      entry: 'market',
      tag: 'engulfing-supply-fallback',
    })
    expect(signal?.stop).toBeCloseTo(stop, 10)
    expect(signal?.target).toBeCloseTo(expectedTarget(c, t, c[t].close, stop, false), 10)
  })

  it('ignores the same engulfing on a later return: the zone is consumed by its first touch (near miss)', () => {
    const c = scenario([[100.3, 101.0, 100.25, 100.9], [100.9, 101.0, 100.1, 100.2], ENGULF])
    for (let t = 40; t < c.length; t++) expect(run(c, undefined, t), `bar ${t}`).toBeNull()
  })

  it('needs an engulfing bar on the return: an up bar that does not engulf is not enough (near miss)', () => {
    const c = scenario([[100.25, 101.0, 100.0, 100.9]])
    expect(c[c.length - 1].close).toBeLessThan(c[c.length - 2].open)
    expect(run(c)).toBeNull()
  })

  it('trigger = reclaim (CR-09): the first-touch bar closes back above the zone', () => {
    const touch: Row = [101.2, 101.3, 100.2, 100.6]
    const c = scenario([], touch)
    const t = c.length - 1
    expect(run(c)).toBeNull()
    const signal = run(c, { trigger: 'reclaim' })
    expect(signal).toMatchObject({
      side: 'long',
      entry: 'market',
      stop: 99.8 - 0.1 * atrSeries(c, 14)[t],
    })
    expect(signal?.tag).toMatch(/^reclaim-demand/)
    expect(run(scenario([]), { trigger: 'reclaim' })).toBeNull()
  })

  it('rsiExit closes the position once RSI is overbought', () => {
    const c = scenario([ENGULF])
    const position = {
      side: 'long' as const,
      entryTime: c[c.length - 1].openTime,
      entryPrice: 101.7,
      qty: 1,
      initialStop: 99.6,
      stop: 99.6,
      barsHeld: 1,
    }
    const ctx = (params: Params) =>
      makeContext({
        strategy,
        market: { base: c, htf: {} },
        index: 36,
        truncate: false,
        position,
        params,
      })
    expect(strategy.manage?.(ctx({}))).toBeNull()
    expect(strategy.manage?.(ctx({ rsiExit: true, rsiOverbought: 50 }))).toStrictEqual({
      action: 'close',
      reason: 'rsi-exit',
    })
  })
})
