import { describe, expect, it } from 'vitest'
import { computeMetrics } from '../engine/metrics.js'
import type { Trade } from '../types.js'
import {
  buildEntry,
  halfYearWindows,
  rankEntries,
  topTradeShare,
  windowResults,
} from './compute.js'

const day = 86_400_000
const T2019 = Date.UTC(2019, 0, 1)

function trade(
  i: number,
  r: number,
  entryTime: number,
  symbol = 'BTCUSDT',
  side: 'long' | 'short' = 'long',
): Trade {
  return {
    id: `T-${i}`,
    strategyId: 'X',
    symbol,
    side,
    signalTime: entryTime - day,
    entryTime,
    entryPrice: 100,
    qty: 1,
    initialStop: 90,
    exitTime: entryTime + day,
    exitPrice: 100 + 10 * r,
    exitReason: 'stop',
    riskPerUnit: 10,
    grossPnl: 10 * r,
    fees: 0,
    netPnl: 10 * r,
    rMultiple: r,
    barsHeld: 1,
    maeR: 0,
    mfeR: 0,
  }
}

describe('halfYearWindows', () => {
  it('splits the IS window into 10 calendar half-years', () => {
    const w = halfYearWindows('2019-01-01', '2024-01-01')
    expect(w.map((x) => x.label)).toStrictEqual([
      '2019 H1',
      '2019 H2',
      '2020 H1',
      '2020 H2',
      '2021 H1',
      '2021 H2',
      '2022 H1',
      '2022 H2',
      '2023 H1',
      '2023 H2',
    ])
    expect(w[0].start).toBe(T2019)
    expect(w[1].start).toBe(Date.UTC(2019, 6, 1))
    expect(w[9].end).toBe(Date.UTC(2024, 0, 1))
  })

  it('clips a window that starts or ends mid-half', () => {
    const w = halfYearWindows('2024-03-01', '2025-06-01')
    expect(w.map((x) => x.label)).toStrictEqual(['2024 H1', '2024 H2', '2025 H1'])
    expect(w[0].start).toBe(Date.UTC(2024, 2, 1))
    expect(w[2].end).toBe(Date.UTC(2025, 5, 1))
  })
})

describe('window and concentration stats', () => {
  const windows = halfYearWindows('2019-01-01', '2024-01-01')

  it('buckets trades by entry time; an empty window has 0 trades', () => {
    const trades = [
      trade(1, 2, T2019 + day),
      trade(2, -1, T2019 + 2 * day),
      trade(3, 1, Date.UTC(2023, 11, 31)),
    ]
    const res = windowResults(trades, windows)
    expect(res[0]).toStrictEqual({ label: '2019 H1', trades: 2, totalR: 1 })
    expect(res[1].trades).toBe(0)
    expect(res[9]).toStrictEqual({ label: '2023 H2', trades: 1, totalR: 1 })
  })

  it('top-3 share is the best three trades over net R, null when net R <= 0', () => {
    const trades = [10, 5, 3, 1, 1, -1, -1, -1, -1, -1].map((r, i) => trade(i, r, T2019 + i * day))
    expect(topTradeShare(trades)).toBeCloseTo(18 / 15, 12)
    expect(topTradeShare([trade(1, -1, T2019), trade(2, 0.5, T2019)])).toBeNull()
  })
})

describe('buildEntry and rankEntries', () => {
  const windows = halfYearWindows('2019-01-01', '2024-01-01')
  const end = Date.UTC(2024, 0, 1)

  const entryFor = (id: string, rs: number[]) => {
    const trades = rs.map((r, i) => trade(i, r, T2019 + i * 7 * day, i % 2 ? 'ETHUSDT' : 'BTCUSDT'))
    return buildEntry({
      strategyId: id,
      name: id,
      family: null,
      interval: '1d',
      market: 'binance majors',
      fairUniverse: false,
      params: {},
      trades,
      metrics: computeMetrics(trades, [], 10_000),
      end,
      windows,
    })
  }

  it('scores by the CI lower bound and lists the failed Stage-1 checks', () => {
    const e = entryFor('A', [2, -1, 2, -1, 2, -1])
    expect(e.trades).toBe(6)
    expect(e.expectancyR).toBeCloseTo(0.5, 12)
    expect(e.score).toBe(e.ci95[0])
    expect(e.stage1).toBe('fail')
    expect(e.stage1Failures.some((f) => f.startsWith('trades 6'))).toBe(true)
    expect(e.longTrades).toBe(6)
    expect(e.longExpectancyR).toBeCloseTo(0.5, 12)
  })

  it('a steady edge outranks a lottery with a higher mean', () => {
    const steady = entryFor(
      'STEADY',
      Array.from({ length: 300 }, (_, i) => (i % 2 ? 1.5 : -1)),
    )
    const lottery = entryFor('LOTTERY', [60, ...Array.from({ length: 60 }, () => -0.5)])
    expect(lottery.expectancyR).toBeGreaterThan(steady.expectancyR)
    const ranked = rankEntries([lottery, steady])
    expect(ranked.map((e) => e.strategyId)).toStrictEqual(['STEADY', 'LOTTERY'])
  })

  it('a strategy with no trades ranks last', () => {
    const none = entryFor('NONE', [])
    const bad = entryFor('BAD', [-1, -1, -1])
    expect(rankEntries([none, bad]).map((e) => e.strategyId)).toStrictEqual(['BAD', 'NONE'])
  })
})
