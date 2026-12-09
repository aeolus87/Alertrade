import { atrSeries, type Candle } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import type { OpenPositionView, Params } from '../types.js'
import { f6CompressionBo as strategy } from './f6-compression-bo.js'
import { bars, legRows, makeContext } from './test-utils.js'

type Row = [number, number, number, number]

const MOTHER: Row = [128, 129.8, 127.6, 129.6]
const INSIDE: Row = [129.6, 129.7, 128.9, 129.2]

/**
 * 4H uptrend (swing highs 125.5 → 130.5, lows 109.5 → 116.5) with a double top at 130.5 (bars 29
 * and 85), a small dip, then a mother bar (91) and an inside bar (92) just under the 130.5 zone.
 * With `doubleTop` false the first top is 134.5, so 130.5 is a lone pivot (no zone).
 */
function scenario(after: Row[] = [], doubleTop = true): Candle[] {
  const head: Array<[number, number]> = doubleTop
    ? [
        [30, 1],
        [20, -1],
      ]
    : [
        [34, 1],
        [24, -1],
      ]
  const rows = legRows(100, [...head, [15, 1], [8, -1], [13, 1], [5, -0.4]])
  rows.push(MOTHER, INSIDE, ...after)
  return bars(rows, '4h')
}

const S = 92
const run = (base: Candle[], params?: Params, index = base.length - 1) =>
  strategy.onBar(
    makeContext({ strategy, market: { base, htf: {} }, index, truncate: false, params }),
  )

describe('F6-COMPRESSION-BO', () => {
  it('inside bar under a zone: buy-stop through the zone, stop under the mother, 3R fallback target', () => {
    const c = scenario()
    expect(c.length - 1).toBe(S)
    const atr = atrSeries(c, 14)[S]
    const entry = 130.5 + 0.125 * atr
    const stop = 127.6 - 0.1 * atr
    expect(run(c)).toStrictEqual({
      side: 'long',
      entry: 'stop',
      price: entry,
      stop,
      expiryBars: 1,
      tag: 'inside-bar-level-fallback',
      target: entry + 3 * (entry - stop),
    })
  })

  it('re-issues the order while live, drops it after an other-side trade or after orderBars', () => {
    const quiet: Row[] = [
      [129.2, 129.6, 128.8, 129.3],
      [129.3, 129.65, 128.7, 129.1],
      [129.1, 129.68, 128.6, 129.4],
    ]
    const c = scenario(quiet)
    const first = run(c, undefined, S)
    expect(first).not.toBeNull()
    expect(run(c, undefined, S + 1)).toStrictEqual(first)
    expect(run(c, undefined, S + 2)).toStrictEqual(first)
    expect(run(c, undefined, S + 3)).toBeNull()
    const cancelled = scenario([[129.2, 129.4, 127.5, 128]])
    expect(run(cancelled)).toBeNull()
    const filled = scenario([[129.2, 131, 129, 130.9]])
    expect(run(filled)).toBeNull()
  })

  it('needs a level near the box (near miss); requireLevel = false breaks the mother high instead', () => {
    const c = scenario([], false)
    expect(run(c)).toBeNull()
    const atr = atrSeries(c, 14)[c.length - 1]
    const signal = run(c, { requireLevel: false })
    expect(signal).toMatchObject({
      side: 'long',
      entry: 'stop',
      price: 129.8,
      stop: 127.6 - 0.1 * atr,
      tag: 'inside-bar-box-fallback',
    })
  })

  it('needs the strong-trend move (near miss)', () => {
    expect(run(scenario(), { trendMoveAtr: 10 })).toBeNull()
  })

  it('exit = trail: no target, ATR trailing stop', () => {
    const signal = run(scenario(), { exit: 'trail' })
    expect(signal).toMatchObject({
      tag: 'inside-bar-level-trail',
      trailing: { type: 'atr', multiple: 3, period: 14 },
    })
    expect(signal?.target).toBeUndefined()
  })

  it('volumeConfirm closes a fill bar without an up close on above-average volume', () => {
    const c = scenario([[129.2, 131, 129, 130.9]]).map((b, i) =>
      i === S + 1 ? { ...b, volume: 500 } : b,
    )
    const position: OpenPositionView = {
      side: 'long',
      entryTime: c[S + 1].openTime,
      entryPrice: 130.8,
      qty: 1,
      initialStop: 127.4,
      stop: 127.4,
      barsHeld: 1,
    }
    const manage = (params: Params, base = c) =>
      strategy.manage?.(
        makeContext({
          strategy,
          market: { base, htf: {} },
          index: S + 1,
          truncate: false,
          position,
          params,
        }),
      )
    expect(manage({})).toBeNull()
    expect(manage({ volumeConfirm: true })).toStrictEqual({
      action: 'close',
      reason: 'no-volume-confirmation',
    })
    const loud = c.map((b, i) => (i === S + 1 ? { ...b, volume: 5000 } : b))
    expect(manage({ volumeConfirm: true }, loud)).toBeNull()
  })
})
