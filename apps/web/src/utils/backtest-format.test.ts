import { describe, it, expect } from 'vitest'
import {
  ciVerdict,
  defaultSortDir,
  fmtAge,
  fmtAmount,
  fmtCI,
  fmtPct,
  fmtPrice,
  fmtR,
  fmtRatioPct,
  fmtSymbols,
  fmtUtc,
  runPath,
  sortRuns,
} from './backtest-format'
import { runSummary } from './backtest-test-fixtures'
import { equityToSeriesData } from '@/components/backtests/EquityChart'

describe('backtest formatting', () => {
  it('formats R-multiples to 2 dp with a sign', () => {
    expect(fmtR(0.7267)).toBe('+0.73R')
    expect(fmtR(-0.393)).toBe('-0.39R')
    expect(fmtR(0)).toBe('0.00R')
    expect(fmtR(-0.001)).toBe('0.00R')
    expect(fmtR(-774.697)).toBe('-774.70R')
    expect(fmtR(NaN)).toBe('—')
    expect(fmtR(undefined)).toBe('—')
    expect(fmtCI([-0.4139, 2.2616])).toBe('[-0.41R, +2.26R]')
    // Too few closed trades for an interval: a dash, not [0.00R, 0.00R].
    expect(fmtCI([0, 0], 0)).toBe('—')
    expect(fmtCI([0.5, 0.5], 1)).toBe('—')
    expect(fmtCI([-0.4139, 2.2616], 30)).toBe('[-0.41R, +2.26R]')
  })

  it('formats percentages to 2 dp', () => {
    expect(fmtPct(5.938)).toBe('5.94%')
    expect(fmtPct(351.565)).toBe('351.57%')
    expect(fmtPct(0.4, true)).toBe('+0.40%')
    expect(fmtRatioPct(0.2541)).toBe('25.41%')
    expect(fmtAmount(-10)).toBe('-10.00')
    expect(fmtAmount(10_040)).toBe('10,040.00')
    expect(fmtAmount(5, true)).toBe('+5.00')
  })

  it('formats prices with the chart precision rules', () => {
    expect(fmtPrice(42_123.4)).toBe('42,123')
    expect(fmtPrice(3.14159)).toBe('3.14')
    expect(fmtPrice(0.012345)).toBe('0.0123')
    expect(fmtPrice(0.00001234)).toBe('0.00001234')
  })

  it('formats times in UTC', () => {
    expect(fmtUtc(Date.UTC(2024, 0, 31, 14, 5))).toBe('2024-01-31 14:05 UTC')
    expect(fmtUtc(null)).toBe('—')
    const now = Date.UTC(2026, 11, 8, 10, 0, 0)
    expect(fmtAge('2026-12-08T09:59:30.000Z', now)).toBe('30s ago')
    expect(fmtAge('2026-12-08T07:00:00.000Z', now)).toBe('3h ago')
  })

  it('places the expectancy CI relative to zero', () => {
    expect(ciVerdict([-0.41, 2.26], 14)).toBe('includes-zero')
    expect(ciVerdict([0, 0.5], 14)).toBe('includes-zero')
    expect(ciVerdict([0.1, 0.5], 140)).toBe('above-zero')
    expect(ciVerdict([-0.49, -0.3], 1971)).toBe('below-zero')
    expect(ciVerdict([0, 0], 0)).toBe('no-trades')
  })

  it('sorts runs by expectancy, total R and drawdown, stable on ties', () => {
    const runs = [
      runSummary({ runId: 'a', expectancyR: 0.1, totalR: 5, maxDrawdownPct: 10 }),
      runSummary({ runId: 'b', expectancyR: 0.3, totalR: 1, maxDrawdownPct: 30 }),
      runSummary({ runId: 'c', expectancyR: -0.2, totalR: 5, maxDrawdownPct: 3 }),
    ]
    const ids = (key: Parameters<typeof sortRuns>[1], dir: 'asc' | 'desc') =>
      sortRuns(runs, key, dir).map((r) => r.runId)
    expect(ids('expectancyR', 'desc')).toEqual(['b', 'a', 'c'])
    expect(ids('totalR', 'desc')).toEqual(['a', 'c', 'b'])
    expect(ids('maxDrawdownPct', 'asc')).toEqual(['c', 'a', 'b'])
    expect(defaultSortDir('maxDrawdownPct')).toBe('asc')
    expect(defaultSortDir('expectancyR')).toBe('desc')
    expect(runs.map((r) => r.runId)).toEqual(['a', 'b', 'c'])
  })

  it('builds run paths and symbol summaries', () => {
    expect(runPath({ strategyId: 'TEAM-01', runId: '20261208-050422-b520e55c' })).toBe(
      '/backtests/TEAM-01/20261208-050422-b520e55c',
    )
    expect(fmtSymbols(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C +2')
    expect(fmtSymbols([])).toBe('—')
  })
})

describe('equityToSeriesData', () => {
  it('converts to ascending seconds and keeps the last point of a duplicate time', () => {
    const data = equityToSeriesData([
      { time: 1_000, equity: 1 },
      { time: 1_500, equity: 2 },
      { time: 2_000, equity: 3 },
      { time: 1_000, equity: 9 },
      { time: 3_000, equity: NaN },
    ])
    expect(data).toEqual([
      { time: 1, value: 2 },
      { time: 2, value: 3 },
    ])
  })
})
