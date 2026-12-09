import { describe, it, expect } from 'vitest'
import { closes, emaSeries, smaSeries } from './moving-averages.js'
import type { Candle } from './market.js'

function randomValues(n: number, seed = 7): number[] {
  let s = seed
  let price = 100
  const out: number[] = []
  for (let i = 0; i < n; i++) {
    s = (s * 1664525 + 1013904223) % 4294967296
    price += (s / 4294967296 - 0.5) * 4
    out.push(price)
  }
  return out
}

const CUTS = [0, 1, 5, 19, 20, 21, 57, 120, 199]

function expectCausal(fn: (values: number[]) => number[], values: number[]) {
  const full = fn(values)
  expect(full).toHaveLength(values.length)
  for (const t of CUTS) {
    expect(fn(values.slice(0, t + 1))).toEqual(full.slice(0, t + 1))
  }
}

describe('closes', () => {
  it('extracts close prices in order', () => {
    const candles: Candle[] = [
      { open: 1, high: 3, low: 0, close: 2, volume: 1, openTime: 0 },
      { open: 2, high: 6, low: 2, close: 5, volume: 1, openTime: 1 },
    ]
    expect(closes(candles)).toEqual([2, 5])
  })
})

describe('smaSeries', () => {
  it('averages the last period values: [1..5], period 3 → NaN, NaN, 2, 3, 4', () => {
    expect(smaSeries([1, 2, 3, 4, 5], 3)).toEqual([NaN, NaN, 2, 3, 4])
  })

  it('handles uneven values: [2, 4, 6, 8, 3], period 2 → NaN, 3, 5, 7, 5.5', () => {
    expect(smaSeries([2, 4, 6, 8, 3], 2)).toEqual([NaN, 3, 5, 7, 5.5])
  })

  it('skips leading NaN warm-up and is NaN while a NaN sits in the window', () => {
    expect(smaSeries([NaN, NaN, 2, 4, 6], 2)).toEqual([NaN, NaN, NaN, 3, 5])
    expect(smaSeries([1, 2, NaN, 4, 6, 8], 2)).toEqual([NaN, 1.5, NaN, NaN, 5, 7])
  })

  it('returns all NaN for invalid periods or short input', () => {
    expect(smaSeries([1, 2, 3], 0)).toEqual([NaN, NaN, NaN])
    expect(smaSeries([1, 2, 3], 2.5)).toEqual([NaN, NaN, NaN])
    expect(smaSeries([1, 2], 3)).toEqual([NaN, NaN])
  })

  it('period 1 is the input itself', () => {
    expect(smaSeries([3, 1, 4], 1)).toEqual([3, 1, 4])
  })

  it('is causal', () => {
    expectCausal((v) => smaSeries(v, 20), randomValues(200))
  })
})

describe('emaSeries', () => {
  it('seeds with the SMA of the first period values (TA-Lib style)', () => {
    // period 3 → alpha = 2/4 = 0.5; seed = (2 + 4 + 6)/3 = 4
    // i3: 0.5·8 + 0.5·4 = 6;  i4: 0.5·3 + 0.5·6 = 4.5;  i5: 0.5·10 + 0.5·4.5 = 7.25
    const ema = emaSeries([2, 4, 6, 8, 3, 10], 3)
    expect(ema.slice(0, 2)).toEqual([NaN, NaN])
    expect(ema[2]).toBeCloseTo(4, 12)
    expect(ema[3]).toBeCloseTo(6, 12)
    expect(ema[4]).toBeCloseTo(4.5, 12)
    expect(ema[5]).toBeCloseTo(7.25, 12)
  })

  it('uses alpha = 2/(period+1): period 4 → alpha 0.4', () => {
    // seed = (1 + 2 + 3 + 4)/4 = 2.5; i4: 0.4·10 + 0.6·2.5 = 5.5; i5: 0.4·0 + 0.6·5.5 = 3.3
    const ema = emaSeries([1, 2, 3, 4, 10, 0], 4)
    expect(ema[3]).toBeCloseTo(2.5, 12)
    expect(ema[4]).toBeCloseTo(5.5, 12)
    expect(ema[5]).toBeCloseTo(3.3, 12)
  })

  it('skips leading NaN: the seed is the SMA of the first period finite values', () => {
    const ema = emaSeries([NaN, NaN, 2, 4, 6, 8], 3)
    expect(ema.slice(0, 4)).toEqual([NaN, NaN, NaN, NaN])
    expect(ema[4]).toBeCloseTo(4, 12)
    expect(ema[5]).toBeCloseTo(6, 12)
  })

  it('a NaN after seeding outputs NaN and restarts the seed', () => {
    const ema = emaSeries([1, 3, NaN, 5, 7, 9], 2)
    // seed (1+3)/2 = 2 at i1; NaN at i2; reseed (5+7)/2 = 6 at i4; i5: (2/3)·9 + (1/3)·6 = 8
    expect(ema[1]).toBeCloseTo(2, 12)
    expect(ema[2]).toBeNaN()
    expect(ema[3]).toBeNaN()
    expect(ema[4]).toBeCloseTo(6, 12)
    expect(ema[5]).toBeCloseTo(8, 12)
  })

  it('returns all NaN for invalid periods', () => {
    expect(emaSeries([1, 2, 3], 0)).toEqual([NaN, NaN, NaN])
    expect(emaSeries([1, 2, 3], -2)).toEqual([NaN, NaN, NaN])
  })

  it('is causal', () => {
    expectCausal((v) => emaSeries(v, 20), randomValues(200))
    expectCausal((v) => emaSeries(v, 1), randomValues(200))
  })
})
