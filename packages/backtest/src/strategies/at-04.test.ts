import type { Candle } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import {
  at04RelativeStrength as strategy,
  relativeStrengthRank,
} from './at-04-relative-strength.js'
import { bars, legRows, makeContext } from './test-utils.js'

// SYNTH_T0 is a Monday, so index 125 (= 7 × 17 + 6) is a Sunday and 124 a Saturday.
const SUN = 125
const N = 130

const strong = bars(legRows(100, [[N, 2]])) // +2 per bar
const steady = bars(legRows(100, [[N, 1]])) // +1 per bar
const falling = bars(legRows(400, [[N, -1]])) // negative 90-day return

const universe: Record<string, Candle[]> = {
  AAAUSDT: strong,
  BBBUSDT: steady,
  CCCUSDT: falling,
}

const ctxFor = (
  symbol: string,
  o: {
    index?: number
    params?: Record<string, number>
    peers?: Record<string, Candle[]>
    members?: string[]
    truncate?: boolean
    position?: Parameters<typeof makeContext>[0]['position']
  } = {},
) => {
  const peers = o.peers ?? universe
  return makeContext({
    strategy,
    market: { base: peers[symbol], htf: {} },
    index: o.index ?? SUN,
    truncate: o.truncate ?? false,
    peers,
    symbol,
    params: o.params,
    members: o.members,
    position: o.position ?? null,
  })
}

describe('AT-04 relative-strength rotation', () => {
  it('ranks by 90-day return as of the previous close, among members', () => {
    expect(relativeStrengthRank(ctxFor('AAAUSDT'), 90)).toMatchObject({ rank: 1, field: 3 })
    expect(relativeStrengthRank(ctxFor('BBBUSDT'), 90)).toMatchObject({ rank: 2, field: 3 })
    const c = relativeStrengthRank(ctxFor('CCCUSDT'), 90)
    expect(c).toMatchObject({ rank: 3, field: 3 })
    expect(c?.score).toBeLessThan(0)
    // The 90-day return of AAA as of bar 124: close[124] / close[34] − 1.
    expect(relativeStrengthRank(ctxFor('AAAUSDT'), 90)?.score).toBeCloseTo(
      strong[124].close / strong[34].close - 1,
      12,
    )
  })

  it('buys the top ranks with a positive return, on Sundays only, with a fixed 3-ATR stop', () => {
    const signal = strategy.onBar(ctxFor('AAAUSDT'))
    expect(signal).toMatchObject({ side: 'long', entry: 'market', tag: 'rs-top' })
    expect(signal?.trailing).toBeUndefined()
    // Up bars: H = C + 0.5, L = O − 0.3, step 2 → true range 2.8 → stop = close − 3 × 2.8.
    expect(signal?.stop).toBeCloseTo(strong[SUN].close - 3 * 2.8, 9)
    expect(strategy.onBar(ctxFor('AAAUSDT', { index: SUN - 1 }))).toBeNull()
    expect(strategy.onBar(ctxFor('BBBUSDT'))).not.toBeNull()
    expect(strategy.onBar(ctxFor('BBBUSDT', { params: { entryRank: 1 } }))).toBeNull()
  })

  it('never buys a coin with a negative return, even inside the top ranks', () => {
    expect(strategy.onBar(ctxFor('CCCUSDT'))).toBeNull()
  })

  it("ignores the signal day's own bar when ranking (previous close only)", () => {
    // BBB jumps far above AAA on the Sunday bar itself: still rank 2 on Saturday's closes.
    const rows = legRows(100, [[N, 1]])
    const o = rows[SUN][0]
    rows[SUN] = [o, o + 10_000, o, o + 10_000]
    const jumpy = bars(rows)
    const peers = { ...universe, BBBUSDT: jumpy }
    expect(relativeStrengthRank(ctxFor('BBBUSDT', { peers }), 90)?.rank).toBe(2)
    expect(strategy.onBar(ctxFor('BBBUSDT', { peers, params: { entryRank: 1 } }))).toBeNull()
  })

  it('leaves out coins that are not members or have no fresh previous bar', () => {
    expect(
      relativeStrengthRank(ctxFor('BBBUSDT', { members: ['BBBUSDT', 'CCCUSDT'] }), 90),
    ).toMatchObject({ rank: 1, field: 2 })
    const stale = { ...universe, AAAUSDT: strong.slice(0, SUN - 3) } // last AAA bar 121
    expect(relativeStrengthRank(ctxFor('BBBUSDT', { peers: stale }), 90)).toMatchObject({
      rank: 1,
      field: 2,
    })
  })

  it('exits on Sundays when the rank falls past exitRank or the return turns negative', () => {
    const position = {
      side: 'long' as const,
      entryTime: steady[100].openTime,
      entryPrice: 200,
      qty: 1,
      initialStop: 180,
      stop: 180,
      barsHeld: 25,
    }
    // BBB is rank 2: kept with exitRank 10, sold with exitRank 1.
    expect(strategy.manage?.(ctxFor('BBBUSDT', { position }))).toBeNull()
    expect(
      strategy.manage?.(ctxFor('BBBUSDT', { position, params: { exitRank: 1 } })),
    ).toStrictEqual({ action: 'close', reason: 'rank-exit' })
    // Not a decision day: nothing happens.
    expect(
      strategy.manage?.(ctxFor('BBBUSDT', { position, params: { exitRank: 1 }, index: SUN - 1 })),
    ).toBeNull()
    // Negative return: sold even at rank 3 of 3 inside the top 10.
    expect(strategy.manage?.(ctxFor('CCCUSDT', { position }))).toStrictEqual({
      action: 'close',
      reason: 'rank-exit',
    })
  })

  it('gives the same answers on truncated arrays (no lookahead)', () => {
    for (const symbol of Object.keys(universe)) {
      for (const index of [118, SUN, SUN - 7]) {
        expect(strategy.onBar(ctxFor(symbol, { index, truncate: true }))).toStrictEqual(
          strategy.onBar(ctxFor(symbol, { index })),
        )
      }
    }
  })
})
