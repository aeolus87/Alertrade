import { describe, it, expect } from 'vitest'
import { macdSeries, stochasticSeries } from './oscillators.js'
import type { Candle } from './market.js'

function hlc(high: number, low: number, close: number): Candle {
  return { open: close, high, low, close, volume: 1, openTime: 0 }
}

function randomCandles(n: number, seed = 11): Candle[] {
  let s = seed
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
  const out: Candle[] = []
  let price = 100
  for (let i = 0; i < n; i++) {
    const open = price
    const close = open + (rand() - 0.5) * 4
    const high = Math.max(open, close) + rand() * 2
    const low = Math.min(open, close) - rand() * 2
    out.push({ open, high, low, close, volume: 1, openTime: i })
    price = close
  }
  return out
}

const CUTS = [0, 2, 13, 14, 15, 20, 33, 34, 35, 90, 199]

describe('stochasticSeries', () => {
  // kPeriod 3, kSmooth 2, dPeriod 2
  const candles = [
    hlc(10, 8, 9),
    hlc(11, 9, 10),
    hlc(12, 10, 11),
    hlc(12, 9, 10),
    hlc(13, 11, 13),
    hlc(13, 13, 13),
    hlc(13, 13, 13),
    hlc(13, 13, 13),
  ]
  // rawK: i2 HH 12 LL 8 C 11 → 75;  i3 HH 12 LL 9 C 10 → 33.33;  i4 HH 13 LL 9 C 13 → 100
  //       i5 HH 13 LL 9 → 100;  i6 HH 13 LL 11 → 100;  i7 HH = LL = 13 → 50
  // K = SMA2(rawK): i3 (75 + 33.33)/2 = 54.17, i4 66.67, i5 100, i6 100, i7 75
  // D = SMA2(K):    i4 (54.17 + 66.67)/2 = 60.42, i5 83.33, i6 100, i7 87.5
  const { k, d } = stochasticSeries(candles, 3, 2, 2)

  it('computes slow %K from hand-checked values', () => {
    expect(k.slice(0, 3)).toEqual([NaN, NaN, NaN])
    expect(k[3]).toBeCloseTo((75 + 100 / 3) / 2, 10)
    expect(k[4]).toBeCloseTo((100 / 3 + 100) / 2, 10)
    expect(k[5]).toBeCloseTo(100, 10)
    expect(k[6]).toBeCloseTo(100, 10)
    expect(k[7]).toBeCloseTo(75, 10)
  })

  it('computes %D as the SMA of %K, and uses 50 when HH == LL', () => {
    expect(d.slice(0, 4)).toEqual([NaN, NaN, NaN, NaN])
    expect(d[4]).toBeCloseTo(((75 + 100 / 3) / 2 + (100 / 3 + 100) / 2) / 2, 10)
    expect(d[5]).toBeCloseTo((200 / 3 + 100) / 2, 10)
    expect(d[6]).toBeCloseTo(100, 10)
    expect(d[7]).toBeCloseTo(87.5, 10)
  })

  it('kSmooth = 1 gives the raw (fast) %K', () => {
    const fast = stochasticSeries(candles, 3, 1, 1)
    expect(fast.k[2]).toBeCloseTo(75, 10)
    expect(fast.k[3]).toBeCloseTo(100 / 3, 10)
    expect(fast.k[7]).toBe(50)
  })

  it('matches a brute-force window max/min on random data', () => {
    const data = randomCandles(120)
    const fast = stochasticSeries(data, 14, 1, 1)
    for (let i = 13; i < data.length; i++) {
      const win = data.slice(i - 13, i + 1)
      const hh = Math.max(...win.map((c) => c.high))
      const ll = Math.min(...win.map((c) => c.low))
      expect(fast.k[i]).toBeCloseTo((100 * (data[i].close - ll)) / (hh - ll), 10)
    }
  })

  it('returns input-length NaN series for short input or invalid periods', () => {
    expect(stochasticSeries(candles.slice(0, 2), 3, 2, 2).k).toEqual([NaN, NaN])
    expect(stochasticSeries(candles, 0).k.every(Number.isNaN)).toBe(true)
  })

  it('is causal (default 14/3/3)', () => {
    const data = randomCandles(200)
    const full = stochasticSeries(data)
    expect(full.k).toHaveLength(200)
    for (const t of CUTS) {
      const part = stochasticSeries(data.slice(0, t + 1))
      expect(part.k).toEqual(full.k.slice(0, t + 1))
      expect(part.d).toEqual(full.d.slice(0, t + 1))
    }
  })
})

describe('macdSeries', () => {
  // fast 2 (alpha 2/3), slow 3 (alpha 1/2), signal 2 on [1, 2, 4, 8, 6, 5]
  // EMA2: i1 1.5, i2 19/6, i3 115/18, i4 331/54, i5 871/162
  // EMA3: i2 7/3, i3 31/6, i4 67/12, i5 127/24
  // MACD: i2 5/6, i3 11/9, i4 59/108, i5 55/648
  // signal = EMA2(MACD) seeded at i3 with (5/6 + 11/9)/2 = 37/36; i4 229/324; i5 568/1944
  const { macd, signal, histogram } = macdSeries([1, 2, 4, 8, 6, 5], 2, 3, 2)

  it('MACD line is EMA(fast) − EMA(slow)', () => {
    expect(macd.slice(0, 2)).toEqual([NaN, NaN])
    expect(macd[2]).toBeCloseTo(5 / 6, 12)
    expect(macd[3]).toBeCloseTo(11 / 9, 12)
    expect(macd[4]).toBeCloseTo(59 / 108, 12)
    expect(macd[5]).toBeCloseTo(55 / 648, 12)
  })

  it('signal is the SMA-seeded EMA of the MACD line', () => {
    expect(signal.slice(0, 3)).toEqual([NaN, NaN, NaN])
    expect(signal[3]).toBeCloseTo(37 / 36, 12)
    expect(signal[4]).toBeCloseTo(229 / 324, 12)
    expect(signal[5]).toBeCloseTo(568 / 1944, 12)
  })

  it('histogram is MACD − signal', () => {
    expect(histogram[2]).toBeNaN()
    expect(histogram[3]).toBeCloseTo(7 / 36, 12)
    expect(histogram[4]).toBeCloseTo(-52 / 324, 12)
    expect(histogram[5]).toBeCloseTo(-403 / 1944, 12)
  })

  it('starts MACD at slow − 1 and signal at slow + signal − 2 with defaults', () => {
    const values = randomCandles(60).map((c) => c.close)
    const out = macdSeries(values)
    expect(Number.isNaN(out.macd[24])).toBe(true)
    expect(Number.isFinite(out.macd[25])).toBe(true)
    expect(Number.isNaN(out.signal[32])).toBe(true)
    expect(Number.isFinite(out.signal[33])).toBe(true)
  })

  it('is causal (default 12/26/9)', () => {
    const values = randomCandles(200).map((c) => c.close)
    const full = macdSeries(values)
    for (const t of CUTS) {
      const part = macdSeries(values.slice(0, t + 1))
      expect(part.macd).toEqual(full.macd.slice(0, t + 1))
      expect(part.signal).toEqual(full.signal.slice(0, t + 1))
      expect(part.histogram).toEqual(full.histogram.slice(0, t + 1))
    }
  })
})
