import { describe, expect, it } from 'vitest'
import { at05Tsmom as strategy, ownMomentum } from './at-05-tsmom.js'
import { bars, legRows, makeContext } from './test-utils.js'

// SYNTH_T0 is a Monday, so index 69 (= 7 × 9 + 6) is a Sunday.
const SUN = 69
const up = bars(legRows(100, [[80, 1]]))
const down = bars(legRows(400, [[80, -1]]))

const ctxAt = (
  base: ReturnType<typeof bars>,
  index = SUN,
  position: Parameters<typeof makeContext>[0]['position'] = null,
  truncate = false,
) => makeContext({ strategy, market: { base, htf: {} }, index, truncate, position })

describe('AT-05 time-series momentum', () => {
  it('measures the 28-day return at the current close', () => {
    expect(ownMomentum(ctxAt(up), 28)).toBeCloseTo(up[SUN].close / up[SUN - 28].close - 1, 12)
  })

  it('buys on Sundays when the 28-day return is positive, with a fixed 3-ATR stop', () => {
    const signal = strategy.onBar(ctxAt(up))
    expect(signal).toMatchObject({ side: 'long', entry: 'market', tag: 'tsmom' })
    expect(signal?.trailing).toBeUndefined()
    expect(signal?.stop).toBeCloseTo(up[SUN].close - 3 * 1.8, 9)
    expect(strategy.onBar(ctxAt(up, SUN - 1))).toBeNull()
    expect(strategy.onBar(ctxAt(down))).toBeNull()
  })

  it('sells on Sundays when the 28-day return turns non-positive, and holds otherwise', () => {
    const position = {
      side: 'long' as const,
      entryTime: down[50].openTime,
      entryPrice: 350,
      qty: 1,
      initialStop: 330,
      stop: 330,
      barsHeld: 19,
    }
    expect(strategy.manage?.(ctxAt(down, SUN, position))).toStrictEqual({
      action: 'close',
      reason: 'momentum-off',
    })
    expect(strategy.manage?.(ctxAt(down, SUN - 1, position))).toBeNull()
    expect(
      strategy.manage?.(ctxAt(up, SUN, { ...position, entryTime: up[50].openTime })),
    ).toBeNull()
  })

  it('gives the same answers on truncated arrays (no lookahead)', () => {
    for (const base of [up, down]) {
      for (const index of [62, SUN, 76]) {
        expect(strategy.onBar(ctxAt(base, index, null, true))).toStrictEqual(
          strategy.onBar(ctxAt(base, index)),
        )
      }
    }
  })
})
