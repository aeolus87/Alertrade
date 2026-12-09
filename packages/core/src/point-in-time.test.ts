import { describe, it, expect } from 'vitest'
import { findSwingPoints, type Candle } from './market.js'
import { confirmedSwingCount, confirmedSwingsAt, swingsWithConfirmation } from './point-in-time.js'

function fromHighs(highs: number[], openTime = (i: number) => 1000 * i): Candle[] {
  return highs.map((high, i) => ({
    open: high - 0.5,
    high,
    low: high - 1,
    close: high - 0.5,
    volume: 1,
    openTime: openTime(i),
  }))
}

function randomCandles(n: number, seed = 21): Candle[] {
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
    out.push({
      open,
      high: Math.max(open, close) + rand(),
      low: Math.min(open, close) - rand(),
      close,
      volume: 1,
      openTime: 60_000 * i,
    })
    price = close
  }
  return out
}

// A single swing high at index 7 (high 20); lookback 3 → confirmed at bar 10.
const PEAK = fromHighs([5, 6, 7, 8, 9, 10, 11, 20, 11, 10, 9, 8, 7, 6])

describe('swingsWithConfirmation', () => {
  it('tags each swing with its bar index and confirmedIndex = index + lookback', () => {
    expect(swingsWithConfirmation(PEAK, 3)).toEqual([
      { price: 20, time: 7000, type: 'high', index: 7, confirmedIndex: 10 },
    ])
  })

  it('returns the same swings, in the same order, as findSwingPoints', () => {
    const candles = randomCandles(300)
    const swings = swingsWithConfirmation(candles, 5)
    expect(swings.length).toBeGreaterThan(5)
    expect(swings.map(({ price, time, type }) => ({ price, time, type }))).toEqual(
      findSwingPoints(candles, 5),
    )
    for (const s of swings) {
      expect(candles[s.index].openTime).toBe(s.time)
      expect(s.price).toBe(s.type === 'high' ? candles[s.index].high : candles[s.index].low)
      expect(s.confirmedIndex).toBe(s.index + 5)
    }
  })

  it('finds the right index even when openTimes repeat', () => {
    const swings = swingsWithConfirmation(
      fromHighs([5, 6, 7, 8, 9, 10, 11, 20, 11, 10, 9, 8, 7, 6], () => 0),
      3,
    )
    expect(swings).toEqual([{ price: 20, time: 0, type: 'high', index: 7, confirmedIndex: 10 }])
  })

  it('returns [] for too little data or an invalid lookback', () => {
    expect(swingsWithConfirmation(PEAK.slice(0, 6), 3)).toEqual([])
    expect(swingsWithConfirmation(PEAK, 0)).toEqual([])
  })
})

describe('confirmedSwingsAt', () => {
  const swings = swingsWithConfirmation(PEAK, 3)

  it('hides a swing at i until bar i + lookback, then shows it', () => {
    expect(confirmedSwingsAt(swings, 7)).toEqual([])
    expect(confirmedSwingsAt(swings, 9)).toEqual([]) // i + lookback − 1
    expect(confirmedSwingsAt(swings, 10)).toEqual(swings) // i + lookback
    expect(confirmedSwingsAt(swings, 13)).toEqual(swings)
    expect(confirmedSwingCount(swings, 9)).toBe(0)
    expect(confirmedSwingCount(swings, 10)).toBe(1)
  })

  it('holds for every swing on random data (lookback 5)', () => {
    const all = swingsWithConfirmation(randomCandles(300), 5)
    for (const s of all) {
      expect(confirmedSwingsAt(all, s.index + 4)).not.toContain(s)
      expect(confirmedSwingsAt(all, s.index + 5)).toContain(s)
    }
  })

  it('equals the swings computed from the prefix candles[0..t] (no lookahead)', () => {
    const candles = randomCandles(300)
    for (const lookback of [3, 5, 8]) {
      const all = swingsWithConfirmation(candles, lookback)
      for (const t of [0, 10, 11, 12, 40, 99, 150, 151, 222, 299]) {
        expect(confirmedSwingsAt(all, t)).toEqual(
          swingsWithConfirmation(candles.slice(0, t + 1), lookback),
        )
      }
    }
  })
})
