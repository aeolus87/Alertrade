import { describe, expect, it } from 'vitest'
import { mulberry32 } from '../engine/prng.js'
import { monteCarloReshuffle, pathStats, type McTrade } from './monte-carlo.js'

const t = (r: number, pnl = r * 100): McTrade => ({ rMultiple: r, netPnl: pnl })

describe('pathStats', () => {
  it('measures drawdown in R and %, the losing streak and ruin', () => {
    const s = pathStats([t(2), t(-1), t(-1), t(-1), t(3), t(-1)], 10_000)
    expect(s.maxDrawdownR).toBe(3)
    // peak 10 200 → trough 9 900: 300 / 10 200
    expect(s.maxDrawdownPct).toBeCloseTo((300 / 10_200) * 100, 10)
    expect(s.longestLosingStreak).toBe(3)
    expect(s.ruined).toBe(false)
  })

  it('caps the drawdown at 100% once equity reaches zero', () => {
    const s = pathStats([t(-60), t(-50), t(5)], 10_000)
    expect(s.ruined).toBe(true)
    expect(s.maxDrawdownPct).toBe(100)
  })
})

describe('monteCarloReshuffle', () => {
  const rand = mulberry32(7)
  const trades = Array.from({ length: 300 }, () => t(rand() < 0.4 ? 2 : -1))

  it('is deterministic for a seed and changes with the seed', () => {
    const a = monteCarloReshuffle(trades, {
      runs: 500,
      seed: 42,
      initialEquity: 10_000,
      thresholdPct: 30,
    })
    const b = monteCarloReshuffle(trades, {
      runs: 500,
      seed: 42,
      initialEquity: 10_000,
      thresholdPct: 30,
    })
    const c = monteCarloReshuffle(trades, {
      runs: 500,
      seed: 43,
      initialEquity: 10_000,
      thresholdPct: 30,
    })
    expect(b).toStrictEqual(a)
    expect(c.maxDrawdownR.p95).not.toBe(a.maxDrawdownR.p95)
    expect(a.runs).toBe(500)
    expect(a.trades).toBe(300)
  })

  it('reports ordered quantiles and keeps the original order as observed', () => {
    const mc = monteCarloReshuffle(trades, {
      runs: 1000,
      seed: 1,
      initialEquity: 10_000,
      thresholdPct: 30,
    })
    const q = mc.maxDrawdownR
    expect(q.p50).toBeLessThanOrEqual(q.p95)
    expect(q.p95).toBeLessThanOrEqual(q.p99)
    expect(q.p99).toBeLessThanOrEqual(q.max)
    expect(mc.maxDrawdownR.observed).toBe(pathStats(trades, 10_000).maxDrawdownR)
    expect(mc.longestLosingStreak.p95).toBeGreaterThanOrEqual(mc.longestLosingStreak.p50)
    expect(mc.ruinShare).toBe(0)
  })

  it('every reshuffle is a permutation: the final total is unchanged, so a zero-sum list never ends up', () => {
    const mixed = [t(1), t(-1), t(2), t(-2)]
    const mc = monteCarloReshuffle(mixed, {
      runs: 200,
      seed: 5,
      initialEquity: 10_000,
      thresholdPct: 30,
    })
    // Max drawdown can never exceed the sum of all losses.
    expect(mc.maxDrawdownR.max).toBeLessThanOrEqual(3)
    expect(mc.maxDrawdownR.max).toBeGreaterThan(0)
  })

  it('counts ruin across reshuffles', () => {
    const losing = Array.from({ length: 150 }, () => t(-1))
    const mc = monteCarloReshuffle(losing, {
      runs: 20,
      seed: 1,
      initialEquity: 10_000,
      thresholdPct: 30,
    })
    expect(mc.ruinShare).toBe(1)
    expect(mc.maxDrawdownPct.p95).toBe(100)
  })
})
