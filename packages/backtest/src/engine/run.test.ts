import { describe, expect, it } from 'vitest'
import { INTERVAL_MS, type Candle, type RunResult } from '../types.js'
import { BarFeed } from './feed.js'
import { computeMetrics } from './metrics.js'
import { runBacktest } from './run.js'
import { Simulator } from './simulator.js'
import {
  H,
  T0,
  at,
  busyStrategy,
  candles,
  randomWalk,
  scripted,
  testConfig,
  to4h,
} from './test-helpers.js'

const FLAT: [number, number, number, number] = [100, 100, 100, 100]
const flat = (n: number, t0 = T0): Candle[] =>
  candles(
    Array.from({ length: n }, () => FLAT),
    t0,
  )

/** Everything in a RunResult except the wall-clock fields. */
function stable(r: RunResult): Omit<RunResult, 'startedAt' | 'durationMs'> {
  const { startedAt: _s, durationMs: _d, ...rest } = r
  return rest
}

describe('runBacktest: multi-symbol feed', () => {
  it('max concurrent counts open positions + pending entries across symbols (symbol order)', () => {
    const strategy = scripted({ signal: () => ({ side: 'long', entry: 'market', stop: 95 }) })
    const result = runBacktest({
      strategy,
      config: testConfig({ maxConcurrentPositions: 1 }),
      data: { BBB: flat(3), AAA: flat(3) },
    })
    // t0: AAA (first in code-unit order) becomes pending; BBB blocked. AAA then holds the only slot.
    expect(result.blocked.map((b) => [b.symbol, (b.time - T0) / H, b.reason])).toEqual([
      ['BBB', 1, 'max-concurrent'],
      ['BBB', 2, 'max-concurrent'],
      ['BBB', 3, 'max-concurrent'],
    ])
    expect(result.trades.map((t) => [t.symbol, t.exitReason])).toEqual([['AAA', 'end']])
    expect(result.equity).toHaveLength(3)
    expect(result.spec.symbols).toEqual(['AAA', 'BBB'])
  })

  it('merges symbols with different histories and calls markToMarket once per timestamp', () => {
    const result = runBacktest({
      strategy: scripted({}),
      config: testConfig(),
      data: { AAA: flat(4), BBB: flat(2, T0 + 3 * H) },
    })
    // timestamps T0..T0+4h (5 distinct), each point stamped at its bar close
    expect(result.equity.map((p) => (p.time - T0) / H)).toEqual([1, 2, 3, 4, 5])
  })
})

describe('runBacktest: higher timeframes', () => {
  it('HTF view only shows HTF bars closed by the base bar close', () => {
    const seen: number[] = []
    const strategy = scripted({
      htfIntervals: ['4h'],
      signal: (ctx) => {
        seen.push(ctx.htf('4h').index)
        return null
      },
    })
    const base = flat(9)
    const htf = candles([FLAT, FLAT, FLAT], T0, INTERVAL_MS['4h'])
    runBacktest({
      strategy,
      config: testConfig(),
      data: { AAA: base },
      htfData: { AAA: { '4h': htf } },
    })
    // base bar i closes at T0 + (i+1)h. The 4h bar at T0 closes at T0+4h -> visible from i = 3;
    // the 4h bar at T0+4h closes at T0+8h -> visible from i = 7.
    expect(seen).toEqual([-1, -1, -1, 0, 0, 0, 0, 1, 1])
  })

  it('throws a clear error if a declared HTF interval has no data', () => {
    const strategy = scripted({ htfIntervals: ['4h'] })
    expect(() => runBacktest({ strategy, config: testConfig(), data: { AAA: flat(3) } })).toThrow(
      /declares htf interval '4h' but no 4h candles were supplied for AAA/,
    )
    expect(() =>
      runBacktest({
        strategy,
        config: testConfig(),
        data: { AAA: flat(3) },
        htfData: { AAA: { '4h': [] } },
      }),
    ).toThrow(/no 4h candles/)
  })
})

describe('runBacktest: warm-up, start and end', () => {
  it('respects warmupBars', () => {
    const called: number[] = []
    const strategy = scripted({
      warmupBars: 3,
      signal: (ctx) => {
        called.push(ctx.index)
        return null
      },
    })
    runBacktest({ strategy, config: testConfig(), data: { AAA: flat(6) } })
    expect(called).toEqual([3, 4, 5])
  })

  it('bars before start are warm-up only; bars at/after end are not processed', () => {
    const called: number[] = []
    const strategy = scripted({
      signal: (ctx) => {
        called.push(ctx.index)
        return { side: 'long', entry: 'market', stop: 95 }
      },
    })
    const result = runBacktest({
      strategy,
      config: testConfig(),
      data: { AAA: flat(10) },
      start: T0 + 4 * H,
      end: new Date(T0 + 8 * H).toISOString(),
    })
    // Asked at bar 4 (first bar >= start); the position then lasts until the end, so never again.
    expect(called).toEqual([4])
    expect(result.trades).toHaveLength(1)
    expect(result.trades[0].signalTime).toBe(T0 + 5 * H)
    expect(result.trades[0].entryTime).toBe(T0 + 5 * H)
    expect(result.trades[0].exitTime).toBe(T0 + 8 * H) // 'end' at the close of bar 7
    expect(result.equity.map((p) => (p.time - T0) / H)).toEqual([5, 6, 7, 8])
    expect(result.spec.start).toBe('2024-01-01T04:00:00.000Z')
    expect(result.spec.end).toBe('2024-01-01T08:00:00.000Z')
    expect(result.spec.exchange).toBe('binance')
  })
})

// ---------------------------------------------------------------------------
// Determinism and snapshot/restore on a busy multi-symbol run
// ---------------------------------------------------------------------------

const SYMBOLS = ['ETHUSDT', 'BTCUSDT', 'SOLUSDT']
const BARS = 1_500

function busyData(): {
  data: Record<string, Candle[]>
  htfData: Record<string, { '4h': Candle[] }>
} {
  const data: Record<string, Candle[]> = {}
  const htfData: Record<string, { '4h': Candle[] }> = {}
  SYMBOLS.forEach((symbol, k) => {
    // Different start offsets so timestamps don't all line up.
    const series = randomWalk(BARS - k * 50, 1_000 + k, T0 + k * 50 * H)
    data[symbol] = series
    htfData[symbol] = { '4h': to4h(series) }
  })
  return { data, htfData }
}

const BUSY_CONFIG = testConfig({
  maxConcurrentPositions: 2,
  maxLossesPerDay: 3,
  cooldownBarsAfterLoss: 2,
})

describe('determinism', () => {
  it('two runs on the same inputs are deep-equal (trades, blocked, equity, metrics, hash)', () => {
    const a = runBacktest({ strategy: busyStrategy(), config: BUSY_CONFIG, ...busyData() })
    const b = runBacktest({ strategy: busyStrategy(), config: BUSY_CONFIG, ...busyData() })
    expect(a.trades.length).toBeGreaterThan(100)
    expect(new Set(a.trades.map((t) => t.exitReason))).toEqual(
      new Set(['stop', 'target', 'trail', 'time', 'signal', 'end']),
    )
    expect(new Set(a.blocked.map((x) => x.reason))).toEqual(
      new Set([
        'invalid-stop',
        'max-concurrent',
        'order-expired',
        'cooldown',
        'daily-loss-limit',
        'zero-size', // portfolio notional cap exhausted
      ]),
    )
    expect(JSON.stringify(stable(a))).toBe(JSON.stringify(stable(b)))
    expect(a.dataHash).toMatch(/^[0-9a-f]{64}$/)
    // Metrics are reproducible from the result alone.
    expect(computeMetrics(a.trades, a.equity, BUSY_CONFIG.risk.initialEquity)).toEqual(a.metrics)
    // Final equity equals initial + sum of netPnl.
    const net = a.trades.reduce((s, t) => s + t.netPnl, 0)
    expect(a.equity[a.equity.length - 1].equity).toBeCloseTo(10_000 + net, 6)
  })
})

describe('snapshot / restore', () => {
  it('restoring mid-run (after a JSON round trip) reproduces the uninterrupted run exactly', () => {
    const inputs = busyData()
    const full = runBacktest({ strategy: busyStrategy(), config: BUSY_CONFIG, ...inputs })
    const ms = INTERVAL_MS['1h']

    let checkedWithState = 0
    for (const cut of [1, 37, 400, 777, 1234, 1499]) {
      const feed = new BarFeed({ strategy: busyStrategy(), ...inputs })
      let sim = new Simulator({ strategy: busyStrategy(), config: BUSY_CONFIG })
      let steps = 0
      while (!feed.done) {
        const t = feed.step(sim)
        sim.markToMarket(t + ms)
        steps += 1
        if (steps === cut) {
          const state = JSON.parse(JSON.stringify(sim.snapshot()))
          if (
            state.symbols.some(
              (s: { position: unknown; pending: unknown }) => s.position || s.pending,
            )
          ) {
            checkedWithState += 1
          }
          // Fresh strategy object: nothing may survive outside the snapshot.
          sim = Simulator.restore(state, busyStrategy())
          expect(sim.snapshot()).toEqual(state)
        }
      }
      sim.finish()
      expect(sim.trades).toEqual(full.trades)
      expect(sim.blocked).toEqual(full.blocked)
      expect(sim.equity).toEqual(full.equity)
      expect(computeMetrics(sim.trades, sim.equity, 10_000)).toEqual(full.metrics)
    }
    // The cuts must actually land on live positions / resting orders to mean anything.
    expect(checkedWithState).toBeGreaterThanOrEqual(3)
  })

  it('refuses a snapshot from another strategy', () => {
    const sim = new Simulator({ strategy: scripted({ id: 'A' }), config: testConfig() })
    expect(() => Simulator.restore(sim.snapshot(), scripted({ id: 'B' }))).toThrow(/strategy 'A'/)
  })

  it('a restored simulator keeps the run id, params and trade numbering', () => {
    const strategy = scripted({ signal: at({ 0: { side: 'long', entry: 'market', stop: 95 } }) })
    const bars = flat(3)
    const sim = new Simulator({ strategy, config: testConfig(), runId: 'run-1', params: { x: 2 } })
    sim.onBar('AAA', { candles: bars, index: 0 })
    sim.onBar('AAA', { candles: bars, index: 1 })
    const restored = Simulator.restore(JSON.parse(JSON.stringify(sim.snapshot())), strategy)
    restored.onBar('AAA', { candles: bars, index: 2 })
    restored.finish()
    expect(restored.runId).toBe('run-1')
    expect(restored.params).toEqual({ x: 2 })
    expect(restored.trades.map((t) => t.id)).toEqual(['run-1#1'])
  })
})
