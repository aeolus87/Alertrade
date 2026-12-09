/**
 * Slot order (engine revision 2026-12-08): who wins a contended position slot or the last
 * notional headroom within one time step.
 */
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { Candle, EngineConfig, RunResult, Strategy } from '../types.js'
import { BarFeed } from './feed.js'
import { runBacktest } from './run.js'
import { Simulator } from './simulator.js'
import {
  compareSlots,
  orderBySlot,
  resolveSlotRule,
  slotKey,
  validateSlotFields,
  type SlotRule,
} from './slot-order.js'
import {
  H,
  T0,
  busyStrategy,
  candles,
  randomWalk,
  scripted,
  testConfig,
  to4h,
} from './test-helpers.js'

const RANDOM: SlotRule = { order: 'random', seed: 1 }
const LEGACY: SlotRule = { order: 'symbol', seed: 1 }
const NAMES = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE']

function shuffled<T>(xs: readonly T[], k: number): T[] {
  const out = xs.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = (i * 7 + k * 13) % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

describe('slot order: the ordering function', () => {
  it('is a pure function of (seed, openTime, symbol), independent of input order and of the other symbols', () => {
    const t = T0 + 17 * H
    const order = orderBySlot(NAMES, (s) => s, t, RANDOM)
    expect(order.slice().sort()).toEqual(NAMES)
    for (let k = 0; k < 10; k++)
      expect(orderBySlot(shuffled(NAMES, k), (s) => s, t, RANDOM)).toEqual(order)
    // Dropping symbols keeps the relative order of the rest.
    const subset = ['EEE', 'BBB', 'DDD']
    expect(orderBySlot(subset, (s) => s, t, RANDOM)).toEqual(
      order.filter((s) => subset.includes(s)),
    )
    expect(slotKey(1, t, 'AAA')).toBe(slotKey(1, t, 'AAA'))
    expect(slotKey(1, t, 'AAA')).toBeGreaterThanOrEqual(0)
    expect(slotKey(1, t, 'AAA')).toBeLessThan(2 ** 32)
    for (let i = 0; i < NAMES.length - 1; i++) {
      expect(compareSlots(RANDOM, t, order[i], order[i + 1])).toBeLessThan(0)
      expect(compareSlots(RANDOM, t, order[i + 1], order[i])).toBeGreaterThan(0)
    }
  })

  it("'symbol' is code-unit order at every timestamp (the pre-2026-12-08 rule)", () => {
    for (let k = 0; k < 20; k++) {
      expect(orderBySlot(shuffled(NAMES, k), (s) => s, T0 + k * H, LEGACY)).toEqual(NAMES)
    }
    expect(orderBySlot(['b', 'B', 'a', 'A'], (s) => s, T0, LEGACY)).toEqual(['A', 'B', 'a', 'b'])
  })

  it('is fair: over many steps each symbol goes first, and beats any other, about equally often', () => {
    const steps = 20_000
    const first = new Map<string, number>(NAMES.map((s) => [s, 0]))
    const rankSum = new Map<string, number>(NAMES.map((s) => [s, 0]))
    let aBeforeB = 0
    for (let i = 0; i < steps; i++) {
      const order = orderBySlot(NAMES, (s) => s, T0 + i * H, RANDOM)
      first.set(order[0], (first.get(order[0]) as number) + 1)
      order.forEach((s, r) => rankSum.set(s, (rankSum.get(s) as number) + r))
      if (order.indexOf('AAA') < order.indexOf('BBB')) aBeforeB += 1
    }
    const expected = steps / NAMES.length
    let chi2 = 0
    for (const s of NAMES) {
      const n = first.get(s) as number
      chi2 += (n - expected) ** 2 / expected
      expect(Math.abs(n - expected) / expected).toBeLessThan(0.06)
      expect((rankSum.get(s) as number) / steps).toBeCloseTo((NAMES.length - 1) / 2, 1)
    }
    // 4 degrees of freedom: P(chi2 > 18.47) = 0.001.
    expect(chi2).toBeLessThan(18.47)
    expect(aBeforeB / steps).toBeGreaterThan(0.48)
    expect(aBeforeB / steps).toBeLessThan(0.52)
  })

  it('a different seed gives a different order on most steps', () => {
    let same = 0
    for (let i = 0; i < 1000; i++) {
      const a = orderBySlot(NAMES, (s) => s, T0 + i * H, RANDOM).join()
      const b = orderBySlot(NAMES, (s) => s, T0 + i * H, { order: 'random', seed: 2 }).join()
      if (a === b) same += 1
    }
    // 5! = 120 orders: about 8 coincidences expected.
    expect(same).toBeLessThan(30)
  })

  it('missing fields mean the legacy rule; invalid fields are rejected', () => {
    expect(resolveSlotRule({})).toEqual({ order: 'symbol', seed: 1 })
    expect(resolveSlotRule({ slotOrder: 'random' })).toEqual({ order: 'random', seed: 1 })
    expect(resolveSlotRule({ slotOrder: 'random', slotSeed: 9 })).toEqual({
      order: 'random',
      seed: 9,
    })
    expect(() => validateSlotFields({})).not.toThrow()
    expect(() => validateSlotFields({ slotOrder: 'ranked' as never })).toThrow(/slotOrder/)
    expect(() => validateSlotFields({ slotSeed: -1 })).toThrow(/slotSeed/)
    expect(() => validateSlotFields({ slotSeed: 1.5 })).toThrow(/slotSeed/)
    expect(() => validateSlotFields({ slotSeed: 2 ** 32 })).toThrow(/slotSeed/)
    expect(
      () => new Simulator({ strategy: scripted({}), config: testConfig({ slotSeed: NaN }) }),
    ).toThrow(/slotSeed/)
  })
})

// ---------------------------------------------------------------------------
// Contention in the engine
// ---------------------------------------------------------------------------

/**
 * Every symbol signals at the close of every `every`-th bar and holds for `hold` bars (time stop),
 * with hold < every: each contest starts with all slots free and every symbol competing.
 */
function contest(options: { stopPct?: number; every?: number; hold?: number } = {}): Strategy {
  const stopPct = options.stopPct ?? 50
  const every = options.every ?? 2
  return scripted({
    signal: (ctx) =>
      ctx.index % every === 0
        ? {
            side: 'long',
            entry: 'market',
            stop: ctx.candles[ctx.index].close * (1 - stopPct / 100),
            timeStopBars: options.hold ?? 1,
          }
        : null,
  })
}

function sameBars(n: number): Record<string, Candle[]> {
  const bars = randomWalk(n, 42)
  return Object.fromEntries(NAMES.map((s) => [s, bars]))
}

function winsBySymbol(r: RunResult): Record<string, number> {
  const wins: Record<string, number> = Object.fromEntries(NAMES.map((s) => [s, 0]))
  for (const t of r.trades) wins[t.symbol] += 1
  return wins
}

function expectFair(wins: Record<string, number>, contests: number): void {
  const expected = contests / NAMES.length
  for (const s of NAMES) expect(Math.abs(wins[s] - expected) / expected).toBeLessThan(0.25)
}

describe('slot order: contention in backtests', () => {
  const BARS = 4_000
  const CONTESTS = BARS / 2

  it("slots (max-concurrent): 'symbol' gives every contest to AAA, 'random' spreads them evenly", () => {
    const data = sameBars(BARS)
    const legacy = runBacktest({
      strategy: contest(),
      config: testConfig({ maxConcurrentPositions: 1, slotOrder: 'symbol' }),
      data,
    })
    expect(winsBySymbol(legacy)).toEqual({ AAA: CONTESTS, BBB: 0, CCC: 0, DDD: 0, EEE: 0 })
    const fair = runBacktest({
      strategy: contest(),
      config: testConfig({ maxConcurrentPositions: 1, slotOrder: 'random', slotSeed: 1 }),
      data,
    })
    expect(fair.trades).toHaveLength(CONTESTS)
    expectFair(winsBySymbol(fair), CONTESTS)
    expect(fair.blocked.filter((b) => b.reason === 'max-concurrent')).toHaveLength(
      CONTESTS * (NAMES.length - 1),
    )
  })

  it("notional headroom (zero-size): the first fill takes the cap; 'random' spreads who gets it", () => {
    // Stop 50% away at 60% risk wants ~120% notional: the first fill of a step takes the whole
    // cap. Held 2 bars (signals every 4th bar) with a stop that is never hit, so the winner still
    // holds the cap when the others' orders reach their fill.
    const data = sameBars(BARS)
    const strategy = contest({ stopPct: 50, every: 4, hold: 2 })
    const contests = BARS / 4
    const config = (extra: Partial<EngineConfig['risk']>): EngineConfig =>
      testConfig({ maxConcurrentPositions: 10, maxNotionalPct: 100, riskPct: 60, ...extra })
    const legacy = runBacktest({ strategy, config: config({}), data })
    expect(winsBySymbol(legacy)).toEqual({ AAA: contests, BBB: 0, CCC: 0, DDD: 0, EEE: 0 })
    const fair = runBacktest({
      strategy,
      config: config({ slotOrder: 'random', slotSeed: 3 }),
      data,
    })
    expect(fair.trades).toHaveLength(contests)
    expectFair(winsBySymbol(fair), contests)
    expect(fair.blocked).toHaveLength(contests * (NAMES.length - 1))
    expect(fair.blocked.every((b) => b.reason === 'zero-size')).toBe(true)
  })

  it('the slot order never depends on later bars: a run cut at T equals the full run before T', () => {
    const data: Record<string, Candle[]> = {}
    NAMES.forEach((s, k) => (data[s] = randomWalk(1_200, 70 + k, T0, H, 20 + k)))
    const config = testConfig({ maxConcurrentPositions: 2, slotOrder: 'random', slotSeed: 5 })
    const full = runBacktest({ strategy: contest({ stopPct: 2 }), config, data })
    const cut = T0 + 700 * H
    const part = runBacktest({ strategy: contest({ stopPct: 2 }), config, data, end: cut })
    const before = (r: RunResult) => ({
      trades: r.trades.filter((t) => t.exitTime < cut - H),
      blocked: r.blocked.filter((b) => b.time < cut - H),
    })
    expect(before(part).trades.length).toBeGreaterThan(100)
    expect(before(part)).toEqual(before(full))
  })
})

// ---------------------------------------------------------------------------
// 'symbol' reproduces the pre-revision engine exactly
// ---------------------------------------------------------------------------

/** The scenario whose fingerprint was recorded from the pre-revision build. */
function goldenRun(risk: Partial<EngineConfig['risk']>): RunResult {
  const syms = ['XRPUSDT', 'ADAUSDT', 'SOLUSDT', 'BTCUSDT', 'ETHUSDT', 'DOGEUSDT']
  const data: Record<string, Candle[]> = {}
  const htfData: Record<string, { '4h': Candle[] }> = {}
  syms.forEach((s, k) => {
    const offset = k % 3 === 2 ? 300 + 40 * k : 0 // two symbols list later
    const series = randomWalk(1200 - offset, 500 + k, T0 + offset * H, H, 10 + 7 * k)
    data[s] = series
    htfData[s] = { '4h': to4h(series) }
  })
  const config = testConfig({
    maxConcurrentPositions: 3,
    maxLossesPerDay: 3,
    cooldownBarsAfterLoss: 2,
    riskPct: 1.5,
    ...risk,
  })
  return runBacktest({ strategy: busyStrategy(), config, data, htfData, start: T0 + 100 * H })
}

function fingerprint(r: RunResult): string {
  return createHash('sha256')
    .update(JSON.stringify({ trades: r.trades, blocked: r.blocked, equity: r.equity }))
    .digest('hex')
}

/**
 * sha256 of JSON.stringify({ trades, blocked, equity }) of `goldenRun({})`, computed with the
 * engine build from before the slot-order revision (copy of packages/backtest/dist taken
 * 2026-12-08 before the change): 245 trades, 4218 blocked (640 max-concurrent, 557 zero-size).
 */
const PRE_REVISION_FINGERPRINT = '44e367b3b25b5542c6b511dff7350443966ac7f5b3303661fcb2c60a104ba7b9'

describe("slot order: 'symbol' reproduces the old behaviour exactly", () => {
  it('a legacy config (no slotOrder) and an explicit symbol order both match the pre-revision engine bit for bit', () => {
    const legacy = goldenRun({})
    expect(legacy.trades).toHaveLength(245)
    expect(legacy.blocked).toHaveLength(4218)
    expect(fingerprint(legacy)).toBe(PRE_REVISION_FINGERPRINT)
    expect(fingerprint(goldenRun({ slotOrder: 'symbol' }))).toBe(PRE_REVISION_FINGERPRINT)
    expect(fingerprint(goldenRun({ slotOrder: 'symbol', slotSeed: 99 }))).toBe(
      PRE_REVISION_FINGERPRINT,
    )
    // The random order really changes who gets the slots here.
    const fair = goldenRun({ slotOrder: 'random', slotSeed: 1 })
    expect(fingerprint(fair)).not.toBe(PRE_REVISION_FINGERPRINT)
    expect(fingerprint(goldenRun({ slotOrder: 'random', slotSeed: 1 }))).toBe(fingerprint(fair))
  })

  it('matches a hand-written copy of the old feed loop (every step in code-unit order)', () => {
    const data: Record<string, Candle[]> = {}
    NAMES.forEach((s, k) => (data[s] = randomWalk(600 - 40 * k, 90 + k, T0 + 40 * k * H, H, 30)))
    const config = testConfig({ maxConcurrentPositions: 2, riskPct: 1.5 })
    const strategy = contest({ stopPct: 1.5 })
    const sim = new Simulator({ strategy, config })
    const symbols = Object.keys(data).sort()
    const next = symbols.map(() => 0)
    for (;;) {
      let t = Number.POSITIVE_INFINITY
      symbols.forEach((s, k) => {
        if (next[k] < data[s].length) t = Math.min(t, data[s][next[k]].openTime)
      })
      if (t === Number.POSITIVE_INFINITY) break
      symbols.forEach((s, k) => {
        const i = next[k]
        if (i < data[s].length && data[s][i].openTime === t) {
          next[k] = i + 1
          sim.onBar(s, { candles: data[s], index: i })
        }
      })
      sim.markToMarket(t + H)
    }
    sim.finish()
    const result = runBacktest({ strategy, config, data })
    expect(result.blocked.some((b) => b.reason === 'max-concurrent')).toBe(true)
    expect(result.trades).toEqual(sim.trades)
    expect(result.blocked).toEqual(sim.blocked)
    expect(result.equity).toEqual(sim.equity)
  })
})

describe('slot order: drivers must feed each step in slot order', () => {
  it('the Simulator rejects a timestamp fed in the wrong order (random and legacy)', () => {
    const bars = candles([
      [100, 100, 100, 100],
      [100, 100, 100, 100],
    ])
    for (const rule of [RANDOM, LEGACY]) {
      const config = testConfig({ slotOrder: rule.order, slotSeed: rule.seed })
      const [a, b] = orderBySlot(['AAA', 'ZZZ'], (s) => s, T0, rule)
      const ok = new Simulator({ strategy: scripted({}), config })
      ok.onBar(a, { candles: bars, index: 0 })
      ok.onBar(b, { candles: bars, index: 0 })
      const bad = new Simulator({ strategy: scripted({}), config })
      bad.onBar(b, { candles: bars, index: 0 })
      expect(() => bad.onBar(a, { candles: bars, index: 0 })).toThrow(/against the .* slot order/)
    }
  })

  it('BarFeed feeds in the order the simulator expects, and restores mid-run exactly under random order', () => {
    const data: Record<string, Candle[]> = {}
    const htfData: Record<string, { '4h': Candle[] }> = {}
    NAMES.forEach((s, k) => {
      data[s] = randomWalk(800, 300 + k, T0, H, 50 + k)
      htfData[s] = { '4h': to4h(data[s]) }
    })
    const config = testConfig({
      maxConcurrentPositions: 2,
      riskPct: 1.5,
      slotOrder: 'random',
      slotSeed: 11,
    })
    const full = runBacktest({ strategy: busyStrategy(), config, data, htfData })
    expect(full.blocked.some((b) => b.reason === 'max-concurrent')).toBe(true)
    expect(full.blocked.some((b) => b.reason === 'zero-size')).toBe(true)
    const feed = new BarFeed({ strategy: busyStrategy(), data, htfData })
    let sim = new Simulator({ strategy: busyStrategy(), config })
    let steps = 0
    while (!feed.done) {
      const t = feed.step(sim)
      sim.markToMarket(t + H)
      steps += 1
      if (steps % 97 === 0) {
        sim = Simulator.restore(JSON.parse(JSON.stringify(sim.snapshot())), busyStrategy())
      }
    }
    sim.finish()
    expect(sim.trades).toEqual(full.trades)
    expect(sim.blocked).toEqual(full.blocked)
    expect(sim.equity).toEqual(full.equity)
  })
})

describe('slot order: simulator state does not depend on which bars a driver fed first', () => {
  it('random order keeps per-symbol state in code-unit order (equity / notional sums are order-free)', () => {
    // A backtest feeds warm-up bars; a paper bot starts at tradeStart. The first step's random
    // order differs, but the summation order over open positions must not.
    const bars = randomWalk(40, 5)
    const config = testConfig({ slotOrder: 'random', slotSeed: 1 })
    const firstStep = (from: number): string[] => {
      const sim = new Simulator({ strategy: scripted({}), config })
      for (let i = from; i < bars.length; i++) {
        for (const s of orderBySlot(NAMES, (x) => x, bars[i].openTime, RANDOM))
          sim.onBar(s, { candles: bars, index: i })
      }
      return sim.snapshot().symbols.map((s) => s.symbol)
    }
    const starts = [0, 1, 2, 3, 4, 5].map(
      (i) => orderBySlot(NAMES, (x) => x, bars[i].openTime, RANDOM)[0],
    )
    expect(new Set(starts).size).toBeGreaterThan(1) // the first symbol fed really differs
    for (const from of [0, 1, 2, 3, 4, 5]) expect(firstStep(from)).toEqual(NAMES)
    // The legacy order keeps first-seen order (as before the revision).
    const legacy = new Simulator({ strategy: scripted({}), config: testConfig() })
    legacy.onBar('CCC', { candles: bars, index: 0 })
    legacy.onBar('AAA', { candles: bars, index: 1 })
    expect(legacy.snapshot().symbols.map((s) => s.symbol)).toEqual(['CCC', 'AAA'])
  })
})
