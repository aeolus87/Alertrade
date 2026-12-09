/**
 * Bracket prices must be real prices (engine revision 2026-12-08): a stop, target or stop/limit
 * entry price that is <= 0 or not finite is blocked as 'invalid-stop', and trailing / moveStop
 * never set a stop <= 0.
 */
import { describe, expect, it } from 'vitest'
import { atrSeries } from '@alertrade/core'
import type { Candle, Signal } from '../types.js'
import { Simulator } from './simulator.js'
import { H, T0, at, candles, drive, scripted, testConfig } from './test-helpers.js'

const FLAT: [number, number, number, number] = [100, 100, 100, 100]
const bars3 = () => candles([FLAT, FLAT, FLAT])

/** Blocked reasons (by signal bar index) of single-signal runs, one per signal. */
function outcome(signal: Signal): { trades: number; blocked: string[] } {
  const sim = drive(scripted({ signal: at({ 0: signal }) }), bars3(), testConfig())
  return { trades: sim.trades.length, blocked: sim.blocked.map((b) => b.reason) }
}

describe('stops <= 0 or not finite', () => {
  it.each([0, -0.0001, -5, Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY])(
    'long market stop %s is blocked as invalid-stop (never throws, never trades)',
    (stop) => {
      expect(outcome({ side: 'long', entry: 'market', stop })).toEqual({
        trades: 0,
        blocked: ['invalid-stop'],
      })
    },
  )

  it('the post-crash case: a 3×ATR stop below zero on a $0.00032 coin is blocked', () => {
    // A crash from 80 to 0.0003: the ATR still remembers the crash bars, so close − 3×ATR < 0.
    const rows: Array<[number, number, number, number]> = []
    let p = 80
    for (let i = 0; i < 20; i++) {
      rows.push([p, p * 1.01, p * 0.99, p])
    }
    for (const next of [40, 8, 0.5, 0.01, 0.0004, 0.00032, 0.00032]) {
      rows.push([p, Math.max(p, next), next, next])
      p = next
    }
    const bars = candles(rows)
    const atr = atrSeries(bars, 14)
    const last = bars.length - 2
    const stop = bars[last].close - 3 * atr[last]
    expect(bars[last].close).toBeCloseTo(0.00032, 8)
    expect(stop).toBeLessThan(0)
    const sim = drive(
      scripted({
        signal: (ctx) =>
          ctx.index === last ? { side: 'long', entry: 'market', stop, tag: 'reentry' } : null,
      }),
      bars,
      testConfig(),
    )
    expect(sim.trades).toHaveLength(0)
    expect(sim.blocked).toEqual([
      {
        time: bars[last].openTime + H,
        symbol: 'TESTUSDT',
        side: 'long',
        reason: 'invalid-stop',
        tag: 'reentry',
      },
    ])
  })

  it('a valid positive stop still trades', () => {
    expect(outcome({ side: 'long', entry: 'market', stop: 95 }).trades).toBe(1)
  })
})

describe('targets <= 0 or not finite (handled like wrong-side targets)', () => {
  it.each<[string, Signal]>([
    ['short target 0', { side: 'short', entry: 'market', stop: 105, target: 0 }],
    ['short target −10', { side: 'short', entry: 'market', stop: 105, target: -10 }],
    ['long target NaN', { side: 'long', entry: 'market', stop: 95, target: Number.NaN }],
    ['long target +∞', { side: 'long', entry: 'market', stop: 95, target: Infinity }],
    ['short target −∞', { side: 'short', entry: 'market', stop: 105, target: -Infinity }],
    ['long target −1 (also wrong side)', { side: 'long', entry: 'market', stop: 95, target: -1 }],
  ])('%s is blocked as invalid-stop at signal time', (_label, signal) => {
    expect(outcome(signal)).toEqual({ trades: 0, blocked: ['invalid-stop'] })
  })

  it('a valid short target still trades', () => {
    expect(outcome({ side: 'short', entry: 'market', stop: 105, target: 90 }).trades).toBe(1)
  })
})

describe('stop / limit entry prices <= 0', () => {
  it.each<[string, Signal]>([
    // Before the revision this one filled at the open (limit at −1 is "below" every price).
    ['short limit at −1', { side: 'short', entry: 'limit', price: -1, stop: 200 }],
    ['short limit at 0', { side: 'short', entry: 'limit', price: 0, stop: 200 }],
    ['short stop entry at −1', { side: 'short', entry: 'stop', price: -1, stop: 1 }],
    ['long limit at 0', { side: 'long', entry: 'limit', price: 0, stop: -1 }],
    ['long stop entry at −3', { side: 'long', entry: 'stop', price: -3, stop: -5 }],
  ])('%s is blocked as invalid-stop', (_label, signal) => {
    expect(outcome(signal)).toEqual({ trades: 0, blocked: ['invalid-stop'] })
  })

  it('a non-finite stop/limit price still throws (a strategy bug, as before)', () => {
    expect(() => outcome({ side: 'long', entry: 'limit', price: Number.NaN, stop: 90 })).toThrow(
      /requires a finite price/,
    )
  })
})

describe('trailing and moveStop never set a stop <= 0', () => {
  /** A long opened at ~100 with a positive stop, then a crash toward zero. */
  function crash(): Candle[] {
    const rows: Array<[number, number, number, number]> = [FLAT, FLAT]
    let p = 100
    for (let i = 0; i < 12; i++) {
      const next = p * 0.55
      rows.push([p, p, next * 1.02, next * 1.01])
      p = next
    }
    return candles(rows)
  }

  it('an ATR trail far wider than the price never moves a long stop to <= 0', () => {
    const stops: number[] = []
    const sim = drive(
      scripted({
        signal: at({
          0: {
            side: 'long',
            entry: 'market',
            stop: 0.001,
            trailing: { type: 'atr', multiple: 50, period: 2 },
          },
        }),
      }),
      crash(),
      testConfig(),
      (s) => {
        for (const p of s.openPositions) stops.push(p.stop)
      },
    )
    expect(stops.length).toBeGreaterThan(5)
    for (const stop of stops) expect(stop).toBeGreaterThan(0)
    expect(sim.trades).toHaveLength(1)
  })

  it('a restored legacy position with a stop <= 0 is never trailed or moved to another stop <= 0', () => {
    // A snapshot written before the revision could hold a long whose stop is below zero.
    const strategy = scripted({
      signal: at({
        0: {
          side: 'long',
          entry: 'market',
          stop: 50,
          // close 100 − 52 × ATR 2 = −4: tighter than the legacy −10, but <= 0.
          trailing: { type: 'atr', multiple: 52, period: 2 },
        },
      }),
      manage: (ctx) => {
        const i = ctx.index
        if (i === 3) return { action: 'moveStop', stop: -2 } // tighter than −10, still <= 0
        if (i === 4) return { action: 'moveStop', stop: 0 }
        if (i === 5) return { action: 'moveStop', stop: 60 } // a real stop: applied
        return null
      },
    })
    const bars = candles(Array.from({ length: 8 }, () => [100, 101, 99, 100]))
    const sim = new Simulator({ strategy, config: testConfig() })
    sim.onBar('AAA', { candles: bars, index: 0 })
    sim.onBar('AAA', { candles: bars, index: 1 })
    const state = JSON.parse(JSON.stringify(sim.snapshot()))
    state.symbols[0].position.stop = -10
    state.symbols[0].position.initialStop = -10
    const restored = Simulator.restore(state, strategy)
    const seen: number[] = []
    for (let i = 2; i < bars.length; i++) {
      restored.onBar('AAA', { candles: bars, index: i })
      seen.push(restored.openPositions[0]?.stop ?? Number.NaN)
    }
    // bars 2..4: the ATR candidate (−4) and both moveStops (−2, 0) are <= 0: never applied.
    expect(seen.slice(0, 3)).toEqual([-10, -10, -10])
    // bar 5: moveStop 60 is a real stop and tightens.
    expect(seen[3]).toBe(60)
  })

  it('a pending order restored from a legacy snapshot with a stop <= 0 is cancelled at the fill', () => {
    const strategy = scripted({ signal: at({ 0: { side: 'long', entry: 'market', stop: 90 } }) })
    const bars = candles([FLAT, FLAT, FLAT])
    const sim = new Simulator({ strategy, config: testConfig() })
    sim.onBar('AAA', { candles: bars, index: 0 })
    const state = JSON.parse(JSON.stringify(sim.snapshot()))
    expect(state.symbols[0].pending).not.toBeNull()
    state.symbols[0].pending.stop = -1
    const restored = Simulator.restore(state, strategy)
    restored.onBar('AAA', { candles: bars, index: 1 })
    restored.onBar('AAA', { candles: bars, index: 2 })
    restored.finish()
    expect(restored.trades).toHaveLength(0)
    expect(restored.blocked.map((b) => [(b.time - T0) / H, b.reason])).toEqual([
      [1, 'invalid-stop'],
    ])
  })
})
