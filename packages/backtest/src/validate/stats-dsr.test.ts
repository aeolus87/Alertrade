import { describe, expect, it } from 'vitest'
import {
  deflatedSharpe,
  deflatedSharpeOfTrades,
  expectedMaxSharpe,
  probabilisticSharpe,
  sharpeOf,
} from './dsr.js'
import { median, moments, normCdf, normInv, percentileRank, quantile, summarize } from './stats.js'

describe('quantiles and percentile rank', () => {
  it('uses linear interpolation (type 7)', () => {
    const xs = [5, 1, 4, 2, 3]
    expect(quantile(xs, 0)).toBe(1)
    expect(quantile(xs, 1)).toBe(5)
    expect(quantile(xs, 0.5)).toBe(3)
    expect(quantile(xs, 0.25)).toBe(2)
    expect(quantile([1, 2, 3, 4], 0.95)).toBeCloseTo(3.85, 12)
    expect(median([4, 1, 3, 2])).toBe(2.5)
    expect(quantile([], 0.5)).toBe(0)
  })

  it('percentile rank counts samples below, ties as half', () => {
    const samples = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    expect(percentileRank(11, samples)).toBe(100)
    expect(percentileRank(0, samples)).toBe(0)
    expect(percentileRank(5.5, samples)).toBe(50)
    expect(percentileRank(5, samples)).toBe(45)
    expect(percentileRank(1, [1, 1, 1, 1])).toBe(50)
    expect(percentileRank(1, [])).toBe(0)
  })

  it('a value above the type-7 p95 has a percentile rank of at least 95', () => {
    const samples = Array.from({ length: 1000 }, (_, i) => i / 1000)
    const p95 = quantile(samples, 0.95)
    expect(p95).toBeCloseTo(0.94905, 10)
    expect(percentileRank(p95 + 1e-9, samples)).toBeGreaterThanOrEqual(95)
    expect(percentileRank(p95 - 0.002, samples)).toBeLessThan(95)
  })

  it('summarizes a distribution', () => {
    const s = summarize([3, 1, 2])
    expect(s).toMatchObject({ n: 3, mean: 2, min: 1, p50: 2, max: 3 })
    expect(s.sd).toBeCloseTo(1, 12)
  })

  it('computes population skewness and Pearson kurtosis', () => {
    const symmetric = moments([-2, -1, 0, 1, 2])
    expect(symmetric.skewness).toBeCloseTo(0, 12)
    expect(symmetric.kurtosis).toBeCloseTo(1.7, 12) // m4/m2² = 6.8 / 4
    expect(moments([1, 1, 1]).kurtosis).toBe(3)
    expect(moments([0, 0, 0, 10]).skewness).toBeCloseTo(1.1547, 4)
  })
})

describe('normal distribution', () => {
  it('matches standard table values', () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 7)
    expect(normCdf(1.959964)).toBeCloseTo(0.975, 6)
    expect(normCdf(-1)).toBeCloseTo(0.158655, 6)
    expect(normInv(0.975)).toBeCloseTo(1.959964, 6)
    expect(normInv(0.99)).toBeCloseTo(2.326348, 6)
    expect(normInv(0.001)).toBeCloseTo(-3.090232, 5)
    expect(normInv(0)).toBe(Number.NEGATIVE_INFINITY)
    for (const p of [0.01, 0.2, 0.5, 0.8, 0.999]) expect(normCdf(normInv(p))).toBeCloseTo(p, 6)
  })
})

describe('deflated Sharpe ratio (Bailey & López de Prado 2014)', () => {
  it("reproduces the paper's numerical example: SR* ≈ 0.1132 and DSR ≈ 0.9004", () => {
    // N = 100 trials, V[SR_n] = 1/2 annualised, T = 1250 daily returns (5 years of 250 days),
    // SR = 2.5 annualised, skewness −3, kurtosis 10.
    const daysPerYear = 250
    const variance = 0.5 / daysPerYear
    const sharpe = 2.5 / Math.sqrt(daysPerYear)
    expect(expectedMaxSharpe(100, variance)).toBeCloseTo(0.1132, 4)
    const { benchmarkSharpe, dsr } = deflatedSharpe({
      sharpe,
      observations: 1250,
      skewness: -3,
      kurtosis: 10,
      trials: 100,
      sharpeVariance: variance,
    })
    expect(benchmarkSharpe).toBeCloseTo(0.1132, 4)
    expect(dsr).not.toBeNull()
    expect(dsr as number).toBeCloseTo(0.9004, 3)
  })

  it('PSR against 0 of a normal series grows with T and is 0.5 at SR = benchmark', () => {
    expect(probabilisticSharpe(0.1, 0.1, 500, 0, 3)).toBeCloseTo(0.5, 6)
    const a = probabilisticSharpe(0.05, 0, 100, 0, 3) as number
    const b = probabilisticSharpe(0.05, 0, 1000, 0, 3) as number
    expect(b).toBeGreaterThan(a)
    expect(probabilisticSharpe(0.1, 0, 1, 0, 3)).toBeNull()
  })

  it('more trials raise the bar, a single trial has SR* = 0', () => {
    expect(expectedMaxSharpe(1, 0.01)).toBe(0)
    expect(expectedMaxSharpe(10, 0.01)).toBeLessThan(expectedMaxSharpe(1000, 0.01))
  })

  it('works on a per-trade R series and falls back to the estimator variance', () => {
    const rs = [1, -1, 2, -1, -1, 3, -1, 0.5, -1, 2]
    expect(sharpeOf(rs)).toBeCloseTo(0.35 / 1.56436, 4)
    const few = deflatedSharpeOfTrades(rs, 5, [0.1])
    expect(few.sharpeVarianceSource).toMatch(/estimator variance/)
    expect(few.trials).toBe(5)
    const many = deflatedSharpeOfTrades(rs, 5, [0.1, 0.12, 0.08, 0.15])
    expect(many.sharpeVarianceSource).toMatch(/sample variance .* 4 trials/)
    expect(many.dsr).toBeGreaterThan(0)
    expect(many.dsr).toBeLessThan(1)
  })
})
