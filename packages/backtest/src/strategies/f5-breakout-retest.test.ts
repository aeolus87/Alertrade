import { atrSeries, type Candle } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import type { Params } from '../types.js'
import { f5BreakoutRetest as strategy } from './f5-breakout-retest.js'
import { bars, legRows, makeContext } from './test-utils.js'

type Row = [number, number, number, number]

const B = 52
const PIN: Row = [122, 122.3, 120.6, 122.2]

/**
 * Double top at 120.5 (bars 19 and 35; double bottom 111.5 at 27 and 43), a rally back to 120, the
 * breakout bar 52 (close 122, or `breakClose`), a move to 125, a pullback to 122 and then `retest`
 * (a bullish pin whose low reaches the broken zone) at bar 59, followed by `after`.
 */
function scenario(retest: Row = PIN, after: Row[] = [], breakClose = 122): Candle[] {
  const rows = legRows(100, [
    [20, 1],
    [8, -1],
    [8, 1],
    [8, -1],
    [8, 1],
    [1, 2],
    [3, 1],
    [3, -1],
  ])
  rows[B] = [120, Math.max(122.5, breakClose + 0.5), 119.7, breakClose]
  rows.push(retest, ...after)
  return bars(rows, '4h')
}

const run = (base: Candle[], params?: Params, index = base.length - 1) =>
  strategy.onBar(
    makeContext({ strategy, market: { base, htf: {} }, index, truncate: false, params }),
  )

/** The 120.5 zone as the strategy sees it at the breakout (padded with ATR of bar B − 1). */
const zoneLow = (c: Candle[]) => 120.5 - 0.125 * atrSeries(c, 14)[B - 1]

describe('F5-BREAKOUT-RETEST', () => {
  it('buys a pin bar on the first retest of the broken zone: stop 1 ATR under the zone, 3R fallback', () => {
    const c = scenario()
    const t = c.length - 1
    expect(t).toBe(59)
    const atr = atrSeries(c, 14)[t]
    const stop = zoneLow(c) - atr
    expect(run(c)).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop,
      target: c[t].close + 3 * (c[t].close - stop),
      tag: 'pin-retest-fallback',
    })
    for (let k = B; k < t; k++) expect(run(c, undefined, k), `bar ${k}`).toBeNull()
  })

  it('sells the mirror: breakdown of a double bottom and a bearish pin on the retest', () => {
    const c = scenario().map((b) => ({
      ...b,
      open: 240 - b.open,
      close: 240 - b.close,
      high: 240 - b.low,
      low: 240 - b.high,
    }))
    const signal = run(c)
    expect(signal).toMatchObject({ side: 'short', entry: 'market', tag: 'pin-retest-fallback' })
    expect(signal?.stop).toBeCloseTo(240 - zoneLow(c) + atrSeries(c, 14)[59], 10)
  })

  it('needs a breakout close >= 0.25 ATR beyond the zone (near miss)', () => {
    const c = scenario(PIN, [], 121)
    expect(121).toBeLessThan(120.5 + 0.125 * atrSeries(c, 14)[B - 1] + 0.25 * atrSeries(c, 14)[B])
    expect(run(c)).toBeNull()
  })

  it('needs the retest to reach the zone (near miss) and trades only the first trigger', () => {
    const shallow = scenario([122, 122.3, 121.45, 122.2])
    expect(shallow[59].low).toBeGreaterThan(
      120.5 + 0.125 * atrSeries(shallow, 14)[B - 1] + 0.25 * atrSeries(shallow, 14)[59],
    )
    expect(run(shallow)).toBeNull()
    const second = scenario(PIN, [[122.2, 122.6, 121.6, 121.7], PIN])
    expect(run(second)).toBeNull()
  })

  it('dies on a close more than 1 ATR back under the zone before the trigger', () => {
    const later: Row[] = [[119.5, 120, 118.9, 119.8], [119.8, 120.8, 119.6, 120.6], PIN]
    expect(run(scenario([122, 122.1, 117, 117.2], later))).toBeNull()
    // Control: the same path with a dip that closes only just under the zone still trades the pin.
    expect(run(scenario([122, 122.1, 117, 119.5], later))).toMatchObject({
      side: 'long',
      tag: 'pin-retest-fallback',
    })
  })

  it('trigger = inside-bar (CB-08): buy-stop over the retest bar, cancelled once its low trades', () => {
    const inside: Row = [122.1, 122.25, 121.0, 122.0]
    const c = scenario(PIN, [inside])
    const t = c.length - 1
    const stop = zoneLow(c) - atrSeries(c, 14)[t] // ATR of the setup (inside) bar
    expect(run(c, { trigger: 'inside-bar' })).toStrictEqual({
      side: 'long',
      entry: 'stop',
      price: 122.3,
      stop,
      expiryBars: 1,
      target: 122.3 + 3 * (122.3 - stop),
      tag: 'inside-bar-retest-fallback',
    })
    expect(
      run(scenario(PIN, [inside, [122, 122.2, 120.5, 121]]), { trigger: 'inside-bar' }),
    ).toBeNull()
  })
})
