import { emaSeries } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import { at02BearBreakdown as strategy } from './at-02-bear-breakdown.js'
import { bars, legRows, makeContext } from './test-utils.js'

const ctxAt = (
  base: ReturnType<typeof bars>,
  index: number,
  position: Parameters<typeof makeContext>[0]['position'] = null,
) => makeContext({ strategy, market: { base, htf: {} }, index, truncate: false, position })

describe('AT-02 bear-regime breakdown (short)', () => {
  // 260 falling bars: −1 per bar, H = O + 0.3, L = C − 0.5, so every true range is 1.8.
  const down = bars(legRows(400, [[260, -1]]))

  it('in a downtrend, a new 50-day closing low shorts with a 3-ATR stop and a 3-ATR trail', () => {
    const i = 259
    const signal = strategy.onBar(ctxAt(down, i))
    expect(signal).toMatchObject({ side: 'short', entry: 'market', tag: 'regime-breakdown' })
    expect(signal?.stop).toBeCloseTo(down[i].close + 3 * 1.8, 9)
    expect(signal?.trailing).toStrictEqual({ type: 'atr', multiple: 3, period: 20 })
    expect(signal?.target).toBeUndefined()
  })

  it('no signal when the close is not below every prior close in the lookback', () => {
    // Fall for 250 bars, bounce 6 bars, then fall 4: the last close is above the pre-bounce low.
    const c = bars(
      legRows(400, [
        [250, -1],
        [6, 1],
        [4, -1],
      ]),
    )
    const closes = c.map((x) => x.close)
    const i = c.length - 1
    expect(emaSeries(closes, 50)[i]).toBeLessThan(emaSeries(closes, 200)[i])
    expect(Math.min(...closes.slice(i - 50, i))).toBeLessThan(closes[i])
    expect(strategy.onBar(ctxAt(c, i))).toBeNull()
  })

  it('a new closing low does not fire while EMA50 is above EMA200', () => {
    // Long rise, then a sharp 30-bar drop: a 50-day closing low, but EMA50 > EMA200 still.
    const c = bars(
      legRows(100, [
        [230, 1],
        [30, -2],
      ]),
    )
    const closes = c.map((x) => x.close)
    const i = c.length - 1
    expect(Math.min(...closes.slice(i - 50, i))).toBeGreaterThan(closes[i])
    expect(emaSeries(closes, 50)[i]).toBeGreaterThan(emaSeries(closes, 200)[i])
    expect(strategy.onBar(ctxAt(c, i))).toBeNull()
  })

  it('closes an open short once EMA50 closes above EMA200', () => {
    const up = bars(legRows(100, [[260, 1]]))
    const position = {
      side: 'short' as const,
      entryTime: up[250].openTime,
      entryPrice: 340,
      qty: 1,
      initialStop: 350,
      stop: 350,
      barsHeld: 9,
    }
    expect(strategy.manage?.(ctxAt(up, 259, position))).toStrictEqual({
      action: 'close',
      reason: 'regime-off',
    })
    const downPosition = { ...position, entryTime: down[250].openTime }
    expect(strategy.manage?.(ctxAt(down, 259, downPosition))).toBeNull()
  })

  it('uses the same parameters as AT-01', async () => {
    const { at01RegimeBreakout } = await import('./at-01-regime-breakout.js')
    expect(strategy.defaultParams).toStrictEqual(at01RegimeBreakout.defaultParams)
    expect(strategy.sides).toStrictEqual(['short'])
  })
})
