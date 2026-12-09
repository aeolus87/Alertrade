import { describe, expect, it } from 'vitest'
import { chartPricePrecision, precisionFromCandles, seriesPriceFormat } from './chart-price-format'
import type { Candle } from '@alertrade/core'

function candle(close: number): Candle {
  return { openTime: 0, open: close, high: close, low: close, close, volume: 0 }
}

describe('chartPricePrecision', () => {
  it('uses more decimals for sub-dollar prices', () => {
    expect(chartPricePrecision(42000)).toBe(0)
    expect(chartPricePrecision(12.34)).toBe(2)
    expect(chartPricePrecision(0.5432)).toBe(4)
    expect(chartPricePrecision(0.00001234)).toBe(8)
  })
})

describe('precisionFromCandles', () => {
  it('picks the widest precision needed across the series', () => {
    expect(precisionFromCandles([candle(1.23), candle(0.000045)])).toBe(8)
  })
})

describe('seriesPriceFormat', () => {
  it('sets minMove from precision', () => {
    expect(seriesPriceFormat(6)).toEqual({ type: 'price', precision: 6, minMove: 0.000001 })
  })
})
