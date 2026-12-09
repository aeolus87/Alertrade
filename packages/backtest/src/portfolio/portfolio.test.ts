import { describe, expect, it } from 'vitest'
import type { Candle, CostModel } from '../types.js'
import { equalWeightReturns, holdReturns, trendReturns } from './benchmarks.js'
import { blockBootstrapDrawdown, fixedSizeMaxDrawdownPct } from './bootstrap.js'
import { alphaBeta } from './regression.js'
import { DAY_MS, fixedSizeReturns, portfolioStats, scaleToVol } from './stats.js'
import { mulberry32 } from '../engine/prng.js'

const FREE: CostModel = { takerFeePct: 0, makerFeePct: 0, slippageBps: 0, stopSlippageBps: 0 }
const COSTS: CostModel = { takerFeePct: 0.1, makerFeePct: 0.1, slippageBps: 5, stopSlippageBps: 10 }
// 2024-01-01 is a Monday.
const D0 = Date.UTC(2024, 0, 1) / DAY_MS

/** Daily candles from closes; each open is the previous close. */
function candles(closes: number[], firstDay = D0): Candle[] {
  return closes.map((close, i) => {
    const open = i === 0 ? close : closes[i - 1]
    return {
      openTime: (firstDay + i) * DAY_MS,
      open,
      high: Math.max(open, close),
      low: Math.min(open, close),
      close,
      volume: 1,
    }
  })
}

describe('fixedSizeReturns', () => {
  it('maps close-time equity points to their bar day and zero-fills gaps', () => {
    const eq = [
      { time: (D0 + 1) * DAY_MS, equity: 10_100 }, // close of the bar that opened on D0
      { time: (D0 + 3) * DAY_MS, equity: 9_900 }, // bar of D0 + 2
    ]
    expect(fixedSizeReturns(eq, 10_000, D0, D0 + 4)).toEqual([0.01, 0, -0.02, 0])
  })
})

describe('portfolioStats', () => {
  it('fixed-size: curve is 1 + cumulative sum', () => {
    const s = portfolioStats([0.1, -0.2, 0.1], 'fixed-size')
    expect(s.totalReturnPct).toBeCloseTo(0, 12)
    expect(s.maxDrawdownPct).toBeCloseTo((0.2 / 1.1) * 100, 9)
    expect(s.maxDrawdownDays).toBe(1)
    expect(s.longestUnderwaterDays).toBe(2)
  })

  it('compounded: curve is the cumulative product', () => {
    const s = portfolioStats([0.1, -0.5], 'compounded')
    expect(s.totalReturnPct).toBeCloseTo(-45, 9)
    expect(s.maxDrawdownPct).toBeCloseTo(50, 9)
  })

  it('scaleToVol hits the target annual volatility', () => {
    const rand = mulberry32(3)
    const r = Array.from({ length: 500 }, () => (rand() - 0.5) * 0.08)
    expect(portfolioStats(scaleToVol(r, 12), 'fixed-size').annualVolPct).toBeCloseTo(12, 9)
    expect(portfolioStats(scaleToVol(r, 12), 'fixed-size').sharpe).toBeCloseTo(
      portfolioStats(r, 'fixed-size').sharpe,
      9,
    )
  })
})

describe('blockBootstrapDrawdown', () => {
  // 60 losing days then 60 winning days, repeated: losses come in clusters.
  const clustered = Array.from({ length: 480 }, (_, i) =>
    Math.floor(i / 60) % 2 === 0 ? -0.004 : 0.005,
  )

  it('is deterministic for a seed', () => {
    const o = { runs: 200, seed: 7, meanBlock: 20 }
    expect(blockBootstrapDrawdown(clustered, o)).toStrictEqual(blockBootstrapDrawdown(clustered, o))
  })

  it('keeps clusters: long blocks see deeper drawdowns than day-by-day resampling', () => {
    const iid = blockBootstrapDrawdown(clustered, { runs: 400, seed: 1, meanBlock: 1 })
    const blocks = blockBootstrapDrawdown(clustered, { runs: 400, seed: 1, meanBlock: 40 })
    expect(iid.observedMaxDrawdownPct).toBeCloseTo(fixedSizeMaxDrawdownPct(clustered), 12)
    expect(blocks.p50).toBeGreaterThan(iid.p50 * 1.5)
  })

  it('counts ruin and caps it at 100%', () => {
    const s = blockBootstrapDrawdown([-0.6, -0.6, 0.1], { runs: 50, seed: 2, meanBlock: 1 })
    expect(s.max).toBe(100)
    expect(s.ruinShare).toBeGreaterThan(0)
  })
})

describe('alphaBeta', () => {
  it('recovers α and β, and Newey–West t is finite', () => {
    const rand = mulberry32(11)
    const x = Array.from({ length: 1000 }, () => (rand() - 0.5) * 0.06)
    const y = x.map((v) => 0.001 + 0.5 * v + (rand() - 0.5) * 0.002)
    const r = alphaBeta(y, x)
    expect(r.beta).toBeCloseTo(0.5, 2)
    expect(r.alphaAnnualPct).toBeCloseTo(36.5, 0)
    expect(r.alphaT).toBeGreaterThan(10)
    expect(r.correlation).toBeGreaterThan(0.99)
  })

  it('zero α gives a small t', () => {
    const rand = mulberry32(5)
    const x = Array.from({ length: 1500 }, () => (rand() - 0.5) * 0.06)
    const y = x.map((v) => 1.2 * v + (rand() - 0.5) * 0.02)
    expect(Math.abs(alphaBeta(y, x).alphaT)).toBeLessThan(3)
  })
})

describe('benchmarks', () => {
  it('hold: free of costs, compounds to last close / first open', () => {
    const c = candles([100, 110, 99, 120])
    const b = holdReturns(c, D0, D0 + 4, FREE)
    const total = b.returns.reduce((v, r) => v * (1 + r), 1)
    expect(total).toBeCloseTo(120 / 100, 12)
  })

  it('hold: pays one entry and one exit', () => {
    const c = candles([100, 100, 100])
    const total = holdReturns(c, D0, D0 + 3, COSTS).returns.reduce((v, r) => v * (1 + r), 1)
    expect(total).toBeCloseTo((1 / 1.0005) * 0.999 * 0.9995 * 0.999, 12)
  })

  it('trend: in while the previous close is above its average, out otherwise', () => {
    // 5-day SMA; 10 rising days, then 10 falling.
    const closes = [
      ...Array.from({ length: 10 }, (_, i) => 100 + i),
      ...Array.from({ length: 10 }, (_, i) => 108 - 3 * i),
    ]
    const c = candles(closes)
    const b = trendReturns(c, D0 + 5, D0 + 20, FREE, 5)
    expect(b.returns[0]).toBeCloseTo(closes[5] / closes[4] - 1, 12) // entered at the open (= prev close)
    expect(b.returns.at(-1)).toBe(0) // out by the end of the fall
    expect(b.timeInMarket).toBeGreaterThan(0.3)
    expect(b.timeInMarket).toBeLessThan(0.8)
  })

  it('trend: no lookahead — changing the last close does not change earlier returns', () => {
    const closes = Array.from({ length: 30 }, (_, i) => 100 + 10 * Math.sin(i / 3))
    const a = trendReturns(candles(closes), D0 + 10, D0 + 30, COSTS, 5).returns
    const changed = [...closes]
    changed[29] = 500
    const b = trendReturns(candles(changed), D0 + 10, D0 + 30, COSTS, 5).returns
    expect(b.slice(0, -1)).toStrictEqual(a.slice(0, -1))
  })

  it('equal weight: holds members only and rebalances on Mondays', () => {
    const up = candles(Array.from({ length: 14 }, (_, i) => 100 * 1.01 ** i))
    const flat = candles(Array.from({ length: 14 }, () => 50))
    const out = candles(Array.from({ length: 14 }, (_, i) => 10 * 2 ** i))
    const b = equalWeightReturns(
      { data: { UP: up, FLAT: flat, OUT: out }, isMember: (k) => k !== 'OUT' },
      D0,
      D0 + 14,
      FREE,
    )
    // Half in a coin rising 1% a day, half flat: ~0.5% on day 1, drifting up; OUT never held.
    expect(b.returns[1]).toBeCloseTo(0.005, 12)
    expect(b.returns.every((r) => r < 0.01)).toBe(true)
    expect(b.fills).toBe(2) // start + the Monday rebalance (D0 + 7)
  })

  it('equal weight: sells a coin whose data ended at its last close', () => {
    const a = candles(Array.from({ length: 14 }, () => 100))
    const dies = candles([100, 100, 100, 50])
    const b = equalWeightReturns(
      { data: { A: a, D: dies }, isMember: () => true },
      D0,
      D0 + 14,
      FREE,
    )
    const total = b.returns.reduce((v, r) => v * (1 + r), 1)
    expect(total).toBeCloseTo(0.75, 12) // half the account lost half its value, then all in A
  })
})
