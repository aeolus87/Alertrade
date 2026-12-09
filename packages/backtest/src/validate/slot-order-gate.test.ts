/** Gate 2e, slot-order sensitivity: informational only, skipped when nothing competes. */
import { describe, expect, it } from 'vitest'
import { runBacktest, type RunBacktestOptions } from '../engine/run.js'
import { resolveSlotRule } from '../engine/slot-order.js'
import { H, randomWalk, scripted, T0, testConfig } from '../engine/test-helpers.js'
import type { Candle, EngineConfig, GateResult } from '../types.js'
import { SLOT_ORDER } from './constants.js'
import { computeVerdict, slotOrderGate } from './gates.js'
import {
  runSlotSeeds,
  sensitivitySeeds,
  slotContention,
  slotSkipReason,
  summarizeSlotRun,
  withSlotRule,
} from './slot-sensitivity.js'

/** Long at every 3rd close, 2% stop and 4% target: busy enough to fight over 2 slots. */
const strategy = scripted({
  signal: (ctx) => {
    if (ctx.index % 3 !== 0) return null
    const c = ctx.candles[ctx.index].close
    return { side: 'long', entry: 'market', stop: c * 0.98, target: c * 1.04, timeStopBars: 5 }
  },
})

function options(symbols: number, config: EngineConfig): RunBacktestOptions {
  const data: Record<string, Candle[]> = {}
  for (let k = 0; k < symbols; k++) data[`S${k}USDT`] = randomWalk(1_500, 40 + k, T0, H, 10 + k)
  return { strategy, config, data }
}

/** The gate exactly as runValidation builds it. */
function gateFor(o: RunBacktestOptions, symbols: number): GateResult {
  const base = summarizeSlotRun(runBacktest(o))
  const skip = slotSkipReason(symbols, base.contention)
  return slotOrderGate({
    symbols,
    rule: resolveSlotRule(o.config.risk),
    base,
    runs: skip === null ? runSlotSeeds(o, sensitivitySeeds(o.config)) : null,
    skipReason: skip,
  })
}

const PASS_GATE: GateResult = {
  id: '1-is',
  name: 'IS backtest',
  status: 'pass',
  measured: {},
  threshold: '',
  notes: [],
}

describe('gate 2e: slot-order sensitivity', () => {
  it('is skipped (info) for a single symbol', () => {
    const o = options(
      1,
      testConfig({ maxConcurrentPositions: 1, slotOrder: 'random', slotSeed: 1 }),
    )
    const gate = gateFor(o, 1)
    expect(gate.id).toBe('2e-slot-order')
    expect(gate.status).toBe('info')
    expect(gate.measured.skipped).toBe(true)
    expect(String(gate.measured.reason)).toMatch(/single symbol/)
    expect(gate.measured.runs).toBeUndefined()
    expect(gate.notes[0]).toMatch(/^skipped: single symbol/)
  })

  it('is skipped (info) when the base run never blocked a signal for slots or notional', () => {
    const o = options(
      3,
      testConfig({ maxConcurrentPositions: 10, maxNotionalPct: 10_000, slotOrder: 'random' }),
    )
    const base = runBacktest(o)
    expect(base.trades.length).toBeGreaterThan(50)
    expect(slotContention(base).blocked).toBe(0)
    const gate = gateFor(o, 3)
    expect(gate.status).toBe('info')
    expect(gate.measured.skipped).toBe(true)
    expect(String(gate.measured.reason)).toMatch(/never blocked/)
  })

  it('reruns the base with K = 5 other seeds and reports min / median / max, never pass or fail', () => {
    const config = testConfig({ maxConcurrentPositions: 2, slotOrder: 'random', slotSeed: 1 })
    const o = options(5, config)
    const base = runBacktest(o)
    const contention = slotContention(base)
    expect(contention.maxConcurrent).toBeGreaterThan(0)
    expect(contention.signals).toBe(base.trades.length + base.blocked.length)

    expect(SLOT_ORDER.runs).toBe(5)
    expect(sensitivitySeeds(config)).toEqual([2, 3, 4, 5, 6])
    const gate = gateFor(o, 5)
    expect(gate.status).toBe('info')
    const m = gate.measured as Record<string, never>
    expect(m.skipped).toBe(false)
    expect(m.seeds).toEqual([2, 3, 4, 5, 6])
    expect(m.baseSlotOrder).toBe('random')
    expect(m.baseSeed).toBe(1)
    const runs = m.runs as Array<Record<string, number>>
    expect(runs).toHaveLength(5)
    // Each rerun is a plain backtest with that seed.
    const seed4 = runBacktest({ ...o, config: withSlotRule(config, 'random', 4) })
    expect(runs[2]).toMatchObject({
      seed: 4,
      trades: seed4.metrics.trades,
      expectancyR: seed4.metrics.expectancyR,
    })
    const trades = runs.map((r) => r.trades).sort((a, b) => a - b)
    const exps = runs.map((r) => r.expectancyR).sort((a, b) => a - b)
    expect(m.trades).toEqual({ min: trades[0], median: trades[2], max: trades[4] })
    expect(m.expectancyR).toEqual({ min: exps[0], median: exps[2], max: exps[4] })
    const shares = m.slotBlockedShare as unknown as Record<string, number>
    expect(shares.min).toBeGreaterThan(0)
    expect(shares.min).toBeLessThanOrEqual(shares.median)
    expect(shares.median).toBeLessThanOrEqual(shares.max)
    // The seeds really move the result here (otherwise the check would be vacuous).
    expect(new Set(runs.map((r) => r.expectancyR)).size).toBeGreaterThan(1)
    expect(gate.notes.join('\n')).toMatch(/not trials/)

    // Informational: it never decides the verdict.
    expect(computeVerdict('is', [PASS_GATE, gate])).toEqual(computeVerdict('is', [PASS_GATE]))
  })

  it('a legacy base (symbol order) is compared against random reruns, and says so', () => {
    const o = options(5, testConfig({ maxConcurrentPositions: 2 }))
    const gate = gateFor(o, 5)
    expect(gate.status).toBe('info')
    expect(gate.measured.baseSlotOrder).toBe('symbol')
    expect(gate.measured.baseSeed).toBeNull()
    expect(gate.measured.seeds).toEqual([2, 3, 4, 5, 6])
    expect(gate.notes.join('\n')).toMatch(/legacy symbol order/)
  })
})
