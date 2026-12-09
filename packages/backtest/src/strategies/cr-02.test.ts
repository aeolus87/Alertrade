import { atrSeries, emaSeries, rsiSeries } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import { resample } from '../data/resample.js'
import type { Candle } from '../types.js'
import { cr02EmaRsiScalp } from './cr-02-ema-rsi-scalp.js'
import { bars, legRows, makeContext } from './test-utils.js'

/** 60 five-minute bars rising +1, then two down bars; the second wicks through EMA34. */
function scenario(firstDrop: number, secondClose: number): Candle[] {
  const rows = legRows(100, [[60, 1]]) // closes 101..160
  const c1 = 160 - firstDrop
  rows.push([160, Math.max(160, c1) + 0.3, Math.min(160, c1) - 0.5, c1])
  const o = c1
  rows.push([o, o + 0.3, 142, secondClose])
  return bars(rows, '5m')
}

function marketOf(base: Candle[]) {
  return { base, htf: { '15m': resample(base, '5m', '15m'), '1h': resample(base, '5m', '1h') } }
}

describe('CR-02 EMA 9/21/34 + RSI(2) scalp', () => {
  it('buys a wick into EMA34 that closes back above it with RSI(2) <= 10 in a stacked uptrend', () => {
    const base = scenario(5, 151)
    const t = base.length - 1
    const closes = base.map((c) => c.close)
    const e34 = emaSeries(closes, 34)[t]
    expect(base[t].low).toBeLessThanOrEqual(e34)
    expect(base[t].close).toBeGreaterThan(e34)
    expect(rsiSeries(base, 2)[t]).toBeLessThanOrEqual(10)
    const atr = atrSeries(base, 14)[t]
    const stop = 142 - 0.1 * atr
    const signal = cr02EmaRsiScalp.onBar(makeContext({ strategy: cr02EmaRsiScalp, market: marketOf(base), index: t, truncate: false }))
    expect(signal).toStrictEqual({
      side: 'long',
      entry: 'market',
      stop,
      target: 151 + 2 * Math.abs(151 - stop),
      timeStopBars: 5,
      tag: 'ema34-rsi2-long',
    })
  })

  it('does not buy when the dip is one bar only and RSI(2) stays above 10', () => {
    const base = scenario(-2, 151) // the first bar rises, so RSI(2) only falls to ~12
    const t = base.length - 1
    expect(rsiSeries(base, 2)[t]).toBeGreaterThan(10)
    expect(cr02EmaRsiScalp.onBar(makeContext({ strategy: cr02EmaRsiScalp, market: marketOf(base), index: t, truncate: false }))).toBeNull()
  })

  it('does not buy when the bar closes below EMA34', () => {
    const base = scenario(5, 143)
    const t = base.length - 1
    expect(base[t].close).toBeLessThan(emaSeries(base.map((c) => c.close), 34)[t])
    expect(cr02EmaRsiScalp.onBar(makeContext({ strategy: cr02EmaRsiScalp, market: marketOf(base), index: t, truncate: false }))).toBeNull()
  })

  it('exits early on a strong opposite candle (body >= 1 ATR)', () => {
    const base = scenario(5, 151)
    const t = base.length - 1
    const position = { side: 'long' as const, entryTime: base[t - 1].openTime, entryPrice: 160, qty: 1, initialStop: 150, stop: 150, barsHeld: 2 }
    const ctx = (index: number) =>
      makeContext({ strategy: cr02EmaRsiScalp, market: marketOf(base), index, truncate: false, position })
    expect(cr02EmaRsiScalp.manage?.(ctx(t))).toStrictEqual({ action: 'close', reason: 'strong-opposite-candle' })
    expect(cr02EmaRsiScalp.manage?.(ctx(t - 2))).toBeNull() // a green bar
  })
})
