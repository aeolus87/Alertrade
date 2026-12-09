import { describe, it, expect } from 'vitest'
import {
  atrMultiple,
  atrSeries,
  latestAtr,
  latestRsi,
  rsiSeries,
  trueRanges,
} from './indicators.js'
import type { Candle } from './market.js'

function candle(open: number, high: number, low: number, close: number): Candle {
  return { open, high, low, close, volume: 1, openTime: 0 }
}

function closeCandle(close: number): Candle {
  return candle(close, close + 1, close - 1, close)
}

function flatCandles(count: number, range = 2): Candle[] {
  return Array.from({ length: count }, () => candle(100, 100 + range / 2, 100 - range / 2, 100))
}

describe('trueRanges', () => {
  it('uses high-low for first bar then accounts for prior close gaps', () => {
    const candles = [candle(10, 12, 9, 11), candle(11, 15, 11, 14)]
    const tr = trueRanges(candles)
    expect(tr[0]).toBe(3)
    expect(tr[1]).toBe(4)
  })
})

describe('atrSeries', () => {
  it('returns NaN until enough candles', () => {
    const series = atrSeries(flatCandles(5), 14)
    expect(series.every((v) => Number.isNaN(v))).toBe(true)
  })

  it('equals the constant range for flat candles', () => {
    const series = atrSeries(flatCandles(40, 2), 14)
    expect(series[series.length - 1]).toBeCloseTo(2, 6)
  })

  it('first ATR is the simple average of the first period true ranges', () => {
    const candles = flatCandles(14, 2)
    const series = atrSeries(candles, 14)
    expect(series[13]).toBeCloseTo(2, 6)
  })
})

describe('latestAtr', () => {
  it('returns 0 when there is not enough data', () => {
    expect(latestAtr(flatCandles(3), 14)).toBe(0)
  })

  it('returns the last finite ATR value', () => {
    expect(latestAtr(flatCandles(30, 4), 14)).toBeCloseTo(4, 6)
  })
})

describe('atrMultiple', () => {
  it('expresses a distance in ATR multiples', () => {
    expect(atrMultiple(6, 2)).toBe(3)
    expect(atrMultiple(-6, 2)).toBe(3)
  })

  it('returns 0 for non-positive ATR', () => {
    expect(atrMultiple(6, 0)).toBe(0)
    expect(atrMultiple(6, NaN)).toBe(0)
  })
})

describe('rsiSeries', () => {
  it('returns NaN until enough candles', () => {
    const candles = Array.from({ length: 10 }, (_, i) => closeCandle(100 + i))
    expect(rsiSeries(candles, 14).every((v) => Number.isNaN(v))).toBe(true)
  })

  it('reads 100 on an unbroken advance', () => {
    const candles = Array.from({ length: 30 }, (_, i) => closeCandle(100 + i))
    expect(latestRsi(candles, 14)).toBe(100)
  })

  it('reads 0 on an unbroken decline', () => {
    const candles = Array.from({ length: 30 }, (_, i) => closeCandle(200 - i))
    expect(latestRsi(candles, 14)).toBe(0)
  })
})
