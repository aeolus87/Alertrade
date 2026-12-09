import { describe, it, expect } from 'vitest'
import { bollingerSeries } from './bands.js'
import { smaSeries } from './moving-averages.js'

function randomValues(n: number, start: number, step: number, seed = 3): number[] {
  let s = seed
  let price = start
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    s = (s * 1664525 + 1013904223) % 4294967296
    price += (s / 4294967296 - 0.5) * step
    out.push(price)
  }
  return out
}

function directPopulationSd(window: number[]): number {
  const mean = window.reduce((a, b) => a + b, 0) / window.length
  return Math.sqrt(window.reduce((a, b) => a + (b - mean) ** 2, 0) / window.length)
}

describe('bollingerSeries', () => {
  // period 3, mult 2 on [1, 2, 3, 4, 10]
  // i2: mean 2, pop var = (1 + 0 + 1)/3 = 2/3          → upper 2 + 2·√(2/3), lower 2 − 2·√(2/3)
  // i3: mean 3, pop var = 2/3
  // i4: [3, 4, 10] mean 17/3, deviations −8/3, −5/3, 13/3 → var = (64 + 25 + 169)/27 = 258/27
  const { middle, upper, lower } = bollingerSeries([1, 2, 3, 4, 10], 3, 2)

  it('computes hand-checked bands', () => {
    expect(middle.slice(0, 2)).toEqual([NaN, NaN])
    expect(upper.slice(0, 2)).toEqual([NaN, NaN])
    expect(middle[2]).toBeCloseTo(2, 12)
    expect(upper[2]).toBeCloseTo(2 + 2 * Math.sqrt(2 / 3), 12)
    expect(lower[2]).toBeCloseTo(2 - 2 * Math.sqrt(2 / 3), 12)
    expect(upper[3]).toBeCloseTo(3 + 2 * Math.sqrt(2 / 3), 12)
    expect(middle[4]).toBeCloseTo(17 / 3, 12)
    expect(upper[4]).toBeCloseTo(17 / 3 + 2 * Math.sqrt(258 / 27), 12)
    expect(lower[4]).toBeCloseTo(17 / 3 - 2 * Math.sqrt(258 / 27), 12)
  })

  it('uses the population σ, not the sample σ', () => {
    // Sample σ of [1, 2, 3] is exactly 1, which would put the upper band at 4.
    expect(upper[2]).not.toBeCloseTo(4, 3)
    expect(upper[2] - middle[2]).toBeCloseTo(2 * Math.sqrt(2 / 3), 12)
  })

  it('middle equals smaSeries and bands are symmetric', () => {
    const values = randomValues(100, 100, 4)
    const bb = bollingerSeries(values, 20, 2.5)
    expect(bb.middle).toEqual(smaSeries(values, 20))
    for (let i = 19; i < values.length; i++) {
      expect(bb.upper[i] - bb.middle[i]).toBeCloseTo(bb.middle[i] - bb.lower[i], 9)
    }
  })

  it('collapses to the mean on a flat series', () => {
    const bb = bollingerSeries(new Array(30).fill(50), 20, 2)
    expect(bb.upper[29]).toBe(50)
    expect(bb.lower[29]).toBe(50)
  })

  it('stays accurate on long, high-priced series (sliding σ vs direct σ)', () => {
    const values = randomValues(3000, 60000, 400)
    const bb = bollingerSeries(values, 20, 2)
    for (let i = 19; i < values.length; i += 7) {
      const sd = directPopulationSd(values.slice(i - 19, i + 1))
      expect(bb.upper[i] - bb.middle[i]).toBeCloseTo(2 * sd, 6)
    }
  })

  it('waits out a NaN warm-up in its input', () => {
    const bb = bollingerSeries([NaN, NaN, 1, 2, 3], 3, 2)
    expect(bb.upper.slice(0, 4)).toEqual([NaN, NaN, NaN, NaN])
    expect(bb.upper[4]).toBeCloseTo(2 + 2 * Math.sqrt(2 / 3), 12)
  })

  it('is causal', () => {
    const values = randomValues(200, 100, 4)
    const full = bollingerSeries(values)
    expect(full.upper).toHaveLength(200)
    for (const t of [0, 18, 19, 20, 21, 39, 40, 41, 77, 150, 199]) {
      const part = bollingerSeries(values.slice(0, t + 1))
      expect(part.middle).toEqual(full.middle.slice(0, t + 1))
      expect(part.upper).toEqual(full.upper.slice(0, t + 1))
      expect(part.lower).toEqual(full.lower.slice(0, t + 1))
    }
  })
})
