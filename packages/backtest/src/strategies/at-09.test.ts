import { describe, expect, it } from 'vitest'
import { at09TsmomEnsemble as strategy, at10BtcEth, ensembleScore } from './at-09-tsmom-ensemble.js'
import { bars, legRows, makeContext } from './test-utils.js'

// SYNTH_T0 is a Monday, so index 69 (= 7 × 9 + 6) is a Sunday.
const SUN = 69
const up = bars(legRows(100, [[80, 1]]))
const down = bars(legRows(400, [[80, -1]]))
// Up for 60 bars, then down: on day 69 the 1- and 2-week returns are negative, 4 and 8 positive.
const mixed = bars(
  legRows(100, [
    [60, 1],
    [20, -1],
  ]),
)

const ctxAt = (
  base: ReturnType<typeof bars>,
  index = SUN,
  position: Parameters<typeof makeContext>[0]['position'] = null,
  truncate = false,
) => makeContext({ strategy, market: { base, htf: {} }, index, truncate, position })

const position = (base: ReturnType<typeof bars>) => ({
  side: 'long' as const,
  entryTime: base[50].openTime,
  entryPrice: base[50].close,
  qty: 1,
  initialStop: base[50].close * 0.9,
  stop: base[50].close * 0.9,
  barsHeld: 19,
})

describe('AT-09 time-series momentum ensemble', () => {
  it('scores the mean sign of the 7/14/28/56-day returns', () => {
    const sign = (l: number) => Math.sign(mixed[SUN].close / mixed[SUN - l].close - 1)
    expect([7, 14, 28, 56].map(sign)).toEqual([-1, -1, 1, 1])
    expect(ensembleScore(ctxAt(mixed))).toBe(0)
    expect(ensembleScore(ctxAt(up))).toBe(1)
    expect(ensembleScore(ctxAt(down))).toBe(-1)
    expect(ensembleScore(ctxAt(up, 50))).toBeNull() // under 56 bars of history
  })

  it('buys on Sundays only when the score is above 0, with a fixed 3-ATR stop', () => {
    const signal = strategy.onBar(ctxAt(up))
    expect(signal).toMatchObject({ side: 'long', entry: 'market', tag: 'tsmom-ensemble' })
    expect(signal?.trailing).toBeUndefined()
    expect(signal?.stop).toBeCloseTo(up[SUN].close - 3 * 1.8, 9)
    expect(strategy.onBar(ctxAt(up, SUN - 1))).toBeNull()
    expect(strategy.onBar(ctxAt(mixed))).toBeNull()
    expect(strategy.onBar(ctxAt(down))).toBeNull()
  })

  it('sells on Sundays when the score is 0 or below, and holds otherwise', () => {
    const close = { action: 'close', reason: 'momentum-off' }
    expect(strategy.manage?.(ctxAt(mixed, SUN, position(mixed)))).toStrictEqual(close)
    expect(strategy.manage?.(ctxAt(down, SUN, position(down)))).toStrictEqual(close)
    expect(strategy.manage?.(ctxAt(mixed, SUN - 1, position(mixed)))).toBeNull()
    expect(strategy.manage?.(ctxAt(up, SUN, position(up)))).toBeNull()
  })

  it('gives the same answers on truncated arrays (no lookahead)', () => {
    for (const base of [up, down, mixed]) {
      for (const index of [62, SUN, 76]) {
        expect(strategy.onBar(ctxAt(base, index, null, true))).toStrictEqual(
          strategy.onBar(ctxAt(base, index)),
        )
      }
    }
  })

  it('AT-10 has the same rules and parameters under its own id', () => {
    expect(at10BtcEth.id).toBe('AT-10')
    expect(at10BtcEth.defaultParams).toStrictEqual(strategy.defaultParams)
    expect(at10BtcEth.onBar).toBe(strategy.onBar)
    expect(at10BtcEth.manage).toBe(strategy.manage)
  })
})
