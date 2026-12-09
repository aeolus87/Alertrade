import { describe, expect, it } from 'vitest'
import type { EquityPoint, Metrics, Side, Trade } from '../types.js'
import { computeMetrics } from './metrics.js'

const DAY = 86_400_000

function trade(
  i: number,
  r: number,
  exitTime: number,
  symbol: string,
  side: Side,
  barsHeld = 1,
): Trade {
  return {
    id: `T#${i + 1}`,
    strategyId: 'T',
    symbol,
    side,
    signalTime: exitTime - 2 * 3_600_000,
    entryTime: exitTime - 3_600_000,
    entryPrice: 100,
    qty: 20,
    initialStop: 95,
    exitTime,
    exitPrice: 100 + r * 5,
    exitReason: r > 0 ? 'target' : 'stop',
    riskPerUnit: 5,
    grossPnl: r * 100,
    fees: 0,
    netPnl: r * 100,
    rMultiple: r,
    barsHeld,
    maeR: 0,
    mfeR: 0,
  }
}

/** Equity after each trade, stamped at its exit. */
function curve(trades: Trade[], initial = 10_000): EquityPoint[] {
  let equity = initial
  return trades.map((t) => {
    equity += t.netPnl
    return { time: t.exitTime, equity }
  })
}

function expectNoNonFinite(m: Metrics): void {
  // JSON.stringify turns NaN/Infinity into null: there must be none.
  expect(JSON.stringify(m)).not.toContain('null')
}

describe('computeMetrics on a known trade list', () => {
  // 22 trades: R = [5, −1 ×10, +1 ×10, 2]
  // idx 0..10 exit in 2023, idx 11..21 in 2024; even idx = AAA, odd = BBB; idx 21 is the only short.
  const rs = [5, ...Array<number>(10).fill(-1), ...Array<number>(10).fill(1), 2]
  const trades = rs
    .map((r, i) =>
      trade(
        i,
        r,
        i <= 10 ? Date.UTC(2023, 5, 1) + i * DAY : Date.UTC(2024, 5, 1) + i * DAY,
        i % 2 === 0 ? 'AAA' : 'BBB',
        i === 21 ? 'short' : 'long',
        (i % 3) + 1,
      ),
    )
    // Input order must not matter: metrics order by exitTime.
    .reverse()
  const m = computeMetrics(trades, curve(trades.slice().reverse()), 10_000)

  it('counts, rates and averages', () => {
    expect(m.trades).toBe(22)
    expect(m.wins).toBe(12) // 5, ten 1s, 2
    expect(m.losses).toBe(10)
    expect(m.winRate).toBeCloseTo(12 / 22, 12)
    expect(m.avgWinR).toBeCloseTo(17 / 12, 12) // (5 + 10 + 2) / 12
    expect(m.avgLossR).toBeCloseTo(-1, 12)
    expect(m.payoffRatio).toBeCloseTo(17 / 12, 12) // 1.41667 / 1
    expect(m.totalR).toBeCloseTo(7, 12) // 5 − 10 + 10 + 2
    expect(m.expectancyR).toBeCloseTo(7 / 22, 12)
    expect(m.profitFactorR).toBeCloseTo(1.7, 12) // 17 / 10
    expect(m.netPnl).toBeCloseTo(700, 9)
    expect(m.returnPct).toBeCloseTo(7, 12) // 700 / 10,000
    // barsHeld = i % 3 + 1: seven full cycles (1+2+3) × 7 = 42, plus i = 21 -> 1: 43 / 22
    expect(m.avgBarsHeld).toBeCloseTo(43 / 22, 12)
  })

  it('streaks, worst 20-trade window and drawdowns', () => {
    expect(m.longestLosingStreak).toBe(10)
    // windows of 20: idx 0..19 = 5 − 10 + 9 = 4; idx 1..20 = −10 + 10 = 0; idx 2..21 = −9 + 10 + 2 = 3
    expect(m.worst20TradeR).toBeCloseTo(0, 12)
    // cumulative R peaks at 5 (after idx 0), bottoms at −5 (after idx 10): 10R
    expect(m.maxDrawdownR).toBeCloseTo(10, 12)
    // equity peaks at 10,500, bottoms at 9,500: 1,000 / 10,500 = 9.5238095…%
    expect(m.maxDrawdownPct).toBeCloseTo((1000 / 10_500) * 100, 9)
  })

  it('breakdowns by year (exit time), symbol and side', () => {
    expect(m.byYear).toEqual([
      { year: 2023, trades: 11, totalR: -5, expectancyR: -5 / 11, winRate: 1 / 11 },
      { year: 2024, trades: 11, totalR: 12, expectancyR: 12 / 11, winRate: 1 },
    ])
    // AAA: 5, −1 ×5 (idx 2..10), +1 ×5 (idx 12..20) -> 5 ; BBB: −1 ×5, +1 ×5, 2 -> 2
    expect(m.bySymbol).toEqual([
      { symbol: 'AAA', trades: 11, totalR: 5, expectancyR: 5 / 11, winRate: 6 / 11 },
      { symbol: 'BBB', trades: 11, totalR: 2, expectancyR: 2 / 11, winRate: 6 / 11 },
    ])
    expect(m.bySide).toEqual([
      { side: 'long', trades: 21, totalR: 5, expectancyR: 5 / 21, winRate: 11 / 21 },
      { side: 'short', trades: 1, totalR: 2, expectancyR: 2, winRate: 1 },
    ])
  })

  it('bootstrap CI is seeded, deterministic and brackets the mean', () => {
    const again = computeMetrics(trades, curve(trades.slice().reverse()), 10_000)
    expect(again.expectancyCI95).toEqual(m.expectancyCI95)
    const [lo, hi] = m.expectancyCI95
    expect(lo).toBeLessThan(m.expectancyR)
    expect(hi).toBeGreaterThan(m.expectancyR)
    const other = computeMetrics(trades, [], 10_000, { seed: 7 })
    expect(other.expectancyCI95).not.toEqual(m.expectancyCI95)
    expectNoNonFinite(m)
  })
})

describe('computeMetrics: daily Sharpe / Sortino', () => {
  it('annualises daily returns with √365', () => {
    // daily returns +2%, +1%, −1%, +2% (first day measured from initial equity 10,000)
    const noon = Date.UTC(2024, 0, 1, 12)
    const equity = [10_200, 10_302, 10_198.98, 10_402.9596].map((e, d) => ({
      time: noon + d * DAY,
      equity: e,
    }))
    const m = computeMetrics([], equity, 10_000)
    // mean = 0.01; deviations 0.01, 0, −0.02, 0.01 -> sample var = 6e-4 / 3 = 2e-4
    expect(m.sharpe).toBeCloseTo((0.01 / Math.sqrt(2e-4)) * Math.sqrt(365), 6) // ≈ 13.5093
    // downside deviation = sqrt((0.01²) / 4) = 0.005
    expect(m.sortino).toBeCloseTo((0.01 / 0.005) * Math.sqrt(365), 6) // ≈ 38.2099
  })

  it('days without a point count as 0 return; several points per day keep the last', () => {
    const d0 = Date.UTC(2024, 0, 1)
    const equity = [
      { time: d0 + 3_600_000, equity: 9_000 },
      { time: d0 + 7_200_000, equity: 10_100 }, // last of day 0: +1%
      { time: d0 + 2 * DAY, equity: 10_201 }, // day 1 missing (0%), day 2: +1%
    ]
    const m = computeMetrics([], equity, 10_000)
    // returns 0.01, 0, 0.01: mean 0.02/3, sample sd = √3 / 300
    expect(m.sharpe).toBeCloseTo((0.02 / 3 / (Math.sqrt(3) / 300)) * Math.sqrt(365), 6)
  })
})

describe('computeMetrics: exposure', () => {
  it('is the union of holding intervals over the equity span', () => {
    const t = (entry: number, exit: number): Trade => ({
      ...trade(0, 1, exit, 'AAA', 'long'),
      entryTime: entry,
    })
    const m = computeMetrics(
      [t(10, 30), t(20, 50), t(70, 80)],
      [
        { time: 0, equity: 10_000 },
        { time: 100, equity: 10_300 },
      ],
      10_000,
    )
    // [10, 50] ∪ [70, 80] = 40 + 10 = 50 of 100
    expect(m.exposure).toBeCloseTo(0.5, 12)
  })
})

describe('computeMetrics: degenerate inputs never leak NaN/Infinity', () => {
  it('zero trades and no equity', () => {
    const m = computeMetrics([], [], 10_000)
    expect(m).toMatchObject({
      trades: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      avgWinR: 0,
      avgLossR: 0,
      payoffRatio: 0,
      expectancyR: 0,
      expectancyCI95: [0, 0],
      profitFactorR: 0,
      totalR: 0,
      maxDrawdownPct: 0,
      maxDrawdownR: 0,
      longestLosingStreak: 0,
      worst20TradeR: 0,
      sharpe: 0,
      sortino: 0,
      exposure: 0,
      avgBarsHeld: 0,
      byYear: [],
      bySymbol: [],
      bySide: [],
    })
    expectNoNonFinite(m)
  })

  it('all wins: profit factor and payoff are reported as 0 (undefined)', () => {
    const trades = [trade(0, 1, DAY, 'AAA', 'long'), trade(1, 2, 2 * DAY, 'AAA', 'long')]
    const m = computeMetrics(trades, curve(trades), 10_000)
    expect(m).toMatchObject({
      wins: 2,
      losses: 0,
      winRate: 1,
      avgLossR: 0,
      profitFactorR: 0,
      payoffRatio: 0,
    })
    expect(m.worst20TradeR).toBeCloseTo(3, 12) // fewer than 20 trades: the whole list
    expectNoNonFinite(m)
  })

  it('all losses', () => {
    const trades = [trade(0, -1, DAY, 'AAA', 'long'), trade(1, -1, 2 * DAY, 'AAA', 'long')]
    const m = computeMetrics(trades, curve(trades), 10_000)
    expect(m).toMatchObject({
      wins: 0,
      losses: 2,
      winRate: 0,
      avgWinR: 0,
      profitFactorR: 0,
      payoffRatio: 0,
    })
    expect(m.longestLosingStreak).toBe(2)
    expect(m.maxDrawdownR).toBeCloseTo(2, 12)
    expect(m.worst20TradeR).toBeCloseTo(-2, 12)
    expect(m.expectancyCI95).toEqual([-1, -1])
    expectNoNonFinite(m)
  })
})
