import { emaSeries } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import { at01RegimeBreakout as strategy } from './at-01-regime-breakout.js'
import { bars, legRows, makeContext } from './test-utils.js'

const ctxAt = (
  base: ReturnType<typeof bars>,
  index: number,
  position: Parameters<typeof makeContext>[0]['position'] = null,
) => makeContext({ strategy, market: { base, htf: {} }, index, truncate: false, position })

describe('AT-01 trend-regime breakout', () => {
  // 260 rising bars: +1 per bar, H = C + 0.5, L = O − 0.3, so every true range is 1.8.
  const up = bars(legRows(100, [[260, 1]]))

  it('in an uptrend, a new 50-day closing high buys with a 3-ATR stop and a 3-ATR trail', () => {
    const i = 259
    const signal = strategy.onBar(ctxAt(up, i))
    expect(signal).toMatchObject({ side: 'long', entry: 'market', tag: 'regime-breakout' })
    expect(signal?.stop).toBeCloseTo(up[i].close - 3 * 1.8, 9)
    expect(signal?.trailing).toStrictEqual({ type: 'atr', multiple: 3, period: 20 })
    expect(signal?.target).toBeUndefined()
  })

  it('no signal when the close does not beat every prior close in the lookback', () => {
    // Rise for 250 bars, dip 6 bars, then recover 4: the last close is below the pre-dip high.
    const c = bars(
      legRows(100, [
        [250, 1],
        [6, -1],
        [4, 1],
      ]),
    )
    const closes = c.map((x) => x.close)
    const i = c.length - 1
    expect(emaSeries(closes, 50)[i]).toBeGreaterThan(emaSeries(closes, 200)[i])
    expect(Math.max(...closes.slice(i - 50, i))).toBeGreaterThan(closes[i])
    expect(strategy.onBar(ctxAt(c, i))).toBeNull()
  })

  it('a new closing high does not fire while EMA50 is below EMA200', () => {
    // Long decline, then a sharp 30-bar rally: a 50-day closing high, but EMA50 < EMA200 still.
    const c = bars(
      legRows(400, [
        [230, -1],
        [30, 2],
      ]),
    )
    const closes = c.map((x) => x.close)
    const i = c.length - 1
    expect(Math.max(...closes.slice(i - 50, i))).toBeLessThan(closes[i])
    expect(emaSeries(closes, 50)[i]).toBeLessThan(emaSeries(closes, 200)[i])
    expect(strategy.onBar(ctxAt(c, i))).toBeNull()
  })

  it('closes an open long once EMA50 closes below EMA200', () => {
    const down = bars(legRows(400, [[260, -1]]))
    const position = {
      side: 'long' as const,
      entryTime: down[250].openTime,
      entryPrice: 160,
      qty: 1,
      initialStop: 150,
      stop: 150,
      barsHeld: 9,
    }
    expect(strategy.manage?.(ctxAt(down, 259, position))).toStrictEqual({
      action: 'close',
      reason: 'regime-off',
    })
    const upPosition = { ...position, entryTime: up[250].openTime }
    expect(strategy.manage?.(ctxAt(up, 259, upPosition))).toBeNull()
  })
})

describe('AT-01B (AT-01 rules, 10 slots)', () => {
  it('signals exactly like AT-01; only the id, source and notes differ', async () => {
    const { at01bTenSlots } = await import('./at-01-regime-breakout.js')
    const up = bars(legRows(100, [[260, 1]]))
    const a = strategy.onBar(ctxAt(up, 259))
    const b = at01bTenSlots.onBar(
      makeContext({
        strategy: at01bTenSlots,
        market: { base: up, htf: {} },
        index: 259,
        truncate: false,
      }),
    )
    expect(b).toStrictEqual(a)
    expect(at01bTenSlots.defaultParams).toStrictEqual(strategy.defaultParams)
    expect(at01bTenSlots.id).toBe('AT-01B')
  })
})
