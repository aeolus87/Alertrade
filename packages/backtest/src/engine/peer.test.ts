import { describe, expect, it } from 'vitest'
import { runBacktest } from './run.js'
import { Simulator, peerView } from './simulator.js'
import { H, T0, candles, scripted, testConfig } from './test-helpers.js'

const flat = (n: number, price = 100) =>
  candles(
    Array.from(
      { length: n },
      () => [price, price + 1, price - 1, price] as [number, number, number, number],
    ),
  )

describe('peerView', () => {
  const c = flat(5)

  it('shows the last bar strictly before the current bar', () => {
    expect(peerView(c, T0 + 3 * H)).toStrictEqual({ candles: c, index: 2 })
    expect(peerView(c, T0 + 3 * H + 1)).toStrictEqual({ candles: c, index: 3 })
    expect(peerView(c, T0 + 99 * H)).toStrictEqual({ candles: c, index: 4 })
  })

  it('is null without an earlier bar or without a series', () => {
    expect(peerView(c, T0)).toBeNull()
    expect(peerView([], T0 + H)).toBeNull()
    expect(peerView(undefined, T0 + H)).toBeNull()
  })
})

describe('StrategyContext.peer in the simulator', () => {
  it('never shows a same-timestamp peer bar, whichever symbol is fed first', () => {
    const seen: Array<[string, number, number | null]> = []
    const strategy = scripted({
      signal: (ctx) => {
        const other = ctx.symbol === 'AAAUSDT' ? 'ZZZUSDT' : 'AAAUSDT'
        const v = ctx.peer(other)
        seen.push([ctx.symbol, ctx.index, v === null ? null : v.index])
        return null
      },
    })
    const a = flat(4, 100)
    const z = flat(4, 200)
    // Legacy 'symbol' slot order (no slotOrder in the test config): AAA is fed before ZZZ.
    const sim = new Simulator({ strategy, config: testConfig() })
    for (let i = 0; i < 4; i++) {
      sim.onBar('AAAUSDT', { candles: a, index: i })
      sim.onBar('ZZZUSDT', { candles: z, index: i })
    }
    // AAA at bar i: ZZZ not fed yet at i. ZZZ at bar i: AAA already fed at i. Both see i − 1.
    expect(seen).toStrictEqual([
      ['AAAUSDT', 0, null],
      ['ZZZUSDT', 0, null],
      ['AAAUSDT', 1, 0],
      ['ZZZUSDT', 1, 0],
      ['AAAUSDT', 2, 1],
      ['ZZZUSDT', 2, 1],
      ['AAAUSDT', 3, 2],
      ['ZZZUSDT', 3, 2],
    ])
  })

  it('observe primes a peer before its first bar is fed (paper bot resume)', () => {
    const seen: Array<number | null> = []
    const strategy = scripted({
      signal: (ctx) => {
        const v = ctx.peer('ZZZUSDT')
        seen.push(v === null ? null : v.index)
        return null
      },
    })
    const a = flat(3)
    const z = flat(3, 200)
    const sim = new Simulator({ strategy, config: testConfig() })
    expect(seen).toStrictEqual([])
    sim.observe('ZZZUSDT', z)
    sim.onBar('AAAUSDT', { candles: a, index: 2 })
    expect(seen).toStrictEqual([1])
  })

  it('returns null for a symbol that is not in the run', () => {
    let result: unknown = 'unset'
    const strategy = scripted({
      signal: (ctx) => {
        result = ctx.peer('BTCUSDT')
        return null
      },
    })
    const sim = new Simulator({ strategy, config: testConfig() })
    const a = flat(2)
    sim.onBar('AAAUSDT', { candles: a, index: 1 })
    expect(result).toBeNull()
  })

  it('batch runs give the same peer indices under random slot order', () => {
    const record = () => {
      const seen: string[] = []
      const strategy = scripted({
        signal: (ctx) => {
          for (const other of ['AAAUSDT', 'MMMUSDT', 'ZZZUSDT']) {
            if (other === ctx.symbol) continue
            const v = ctx.peer(other)
            seen.push(`${ctx.symbol}@${ctx.index}:${other}=${v === null ? '-' : v.index}`)
          }
          return null
        },
      })
      return { strategy, seen }
    }
    const data = { AAAUSDT: flat(6, 10), MMMUSDT: flat(6, 20), ZZZUSDT: flat(6, 30) }
    const runs = [1, 2, 3].map((seed) => {
      const { strategy, seen } = record()
      runBacktest({
        strategy,
        data,
        config: testConfig({ slotOrder: 'random', slotSeed: seed }),
      })
      return seen.sort()
    })
    expect(runs[1]).toStrictEqual(runs[0])
    expect(runs[2]).toStrictEqual(runs[0])
    expect(runs[0]).toContain('AAAUSDT@3:ZZZUSDT=2')
    expect(runs[0]).toContain('ZZZUSDT@3:AAAUSDT=2')
  })
})

describe('StrategyContext.members in the simulator', () => {
  it('lists every symbol seen so far (fed or primed), sorted', () => {
    const seen: string[] = []
    const strategy = scripted({
      signal: (ctx) => {
        seen.push(`${ctx.symbol}:${ctx.members().join(',')}`)
        return null
      },
    })
    const sim = new Simulator({ strategy, config: testConfig() })
    sim.observe('QQQUSDT', flat(2))
    sim.onBar('MMMUSDT', { candles: flat(2), index: 0 })
    sim.onBar('AAAUSDT', { candles: flat(2), index: 1 })
    expect(seen).toStrictEqual(['MMMUSDT:MMMUSDT,QQQUSDT', 'AAAUSDT:AAAUSDT,MMMUSDT,QQQUSDT'])
  })
})
