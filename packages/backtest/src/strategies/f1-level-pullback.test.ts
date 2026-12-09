import { atrSeries, type Candle } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import type { Params } from '../types.js'
import { f1LevelPullback as strategy } from './f1-level-pullback.js'
import { bars, legRows, makeContext } from './test-utils.js'

/**
 * 4H uptrend with a role-reversal zone at 120.5 (swing high at bar 74, swing low at bar 113) and
 * a double top at 145.5 (bars 9 and 137). Rising confirmed swings: highs 132.5 → 145.5, lows
 * 111.5 → 120.5. The last leg pulls back `pullback` bars from 145 and bar t prints a bullish pin.
 * Without `earlyTop`, the 145.5 top is a lone pivot (not a zone).
 */
function scenario(pullback = 24, earlyTop = true): Candle[] {
  const head: Array<[number, number]> = earlyTop
    ? [
        [10, 1],
        [45, -1],
      ]
    : [[55, -0.6363636363636364]]
  const rows = legRows(135, [...head, [20, 1], [8, -1], [20, 1], [11, -1], [24, 1], [pullback, -1]])
  const p = rows[rows.length - 1][3]
  rows.push([p, p + 0.3, p - 1.2, p + 0.2])
  return bars(rows, '4h')
}

const run = (base: Candle[], params?: Params, index = base.length - 1) =>
  strategy.onBar(
    makeContext({ strategy, market: { base, htf: {} }, index, truncate: false, params }),
  )

describe('F1-LEVEL-PULLBACK', () => {
  it('buys a pin bar into the support zone: stop 1 ATR past the pin low, target the zone above', () => {
    const c = scenario()
    const t = c.length - 1
    const atr = atrSeries(c, 14)[t]
    expect([c[t].open, c[t].low, c[t].close]).toStrictEqual([121, 119.8, 121.2])
    const zoneLow = 120.5 - 0.125 * atr
    expect(c[t].low).toBeLessThan(zoneLow)
    const stop = c[t].low - atr
    const target = 145.5 - 0.125 * atr
    expect((target - c[t].close) / (c[t].close - stop)).toBeGreaterThanOrEqual(2)
    expect(run(c)).toStrictEqual({ side: 'long', entry: 'market', stop, target, tag: 'pin-zone' })
  })

  it('falls back to 3R when no zone lies above (a lone swing high is not a level)', () => {
    const c = scenario(24, false)
    const t = c.length - 1
    const stop = c[t].low - atrSeries(c, 14)[t]
    expect(run(c)).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop,
      target: c[t].close + 3 * (c[t].close - stop),
      tag: 'pin-zone-fallback',
    })
  })

  it('confirm = next-candle: buy-stop at the pin high for one bar', () => {
    const c = scenario()
    const t = c.length - 1
    const signal = run(c, { confirm: 'next-candle' })
    expect(signal).toMatchObject({
      side: 'long',
      entry: 'stop',
      price: c[t].high,
      expiryBars: 1,
      tag: 'pin-zone',
    })
  })

  it('skips a pin whose low stays above the zone (near miss)', () => {
    const c = scenario(20)
    const t = c.length - 1
    expect(c[t].low).toBeGreaterThan(120.5 + 0.25 * atrSeries(c, 14)[t])
    expect(run(c)).toBeNull()
  })

  it('needs the trigger candle: no signal for engulfing-only or on the bar before the pin (near miss)', () => {
    const c = scenario()
    expect(run(c, { pattern: 'engulfing' })).toBeNull()
    expect(run(c, undefined, c.length - 2)).toBeNull()
  })
})
