import { describe, expect, it } from 'vitest'
import { INTERVAL_MS } from '../types.js'
import { makeCandles } from './fake-exchange.js'
import { canResample, resample, resampleDetailed, resampleSources } from './resample.js'

const H = INTERVAL_MS['1h']
const D = INTERVAL_MS['1d']

describe('resample', () => {
  it('aggregates 1h into UTC-aligned 4h buckets', () => {
    const t0 = Date.UTC(2024, 2, 1) // 00:00 UTC
    const hours = makeCandles(t0, 8, H)
    hours[1] = { ...hours[1], high: 500 }
    hours[6] = { ...hours[6], low: 1 }
    expect(resample(hours, '1h', '4h')).toEqual([
      { openTime: t0, open: 100, high: 500, low: 99, close: 104, volume: 10 + 11 + 12 + 13 },
      { openTime: t0 + 4 * H, open: 104, high: 109, low: 1, close: 108, volume: 14 + 15 + 16 + 17 },
    ])
  })

  it('drops partial buckets at both ends and reports them as edge buckets', () => {
    const start = Date.UTC(2024, 2, 1, 2) // 02:00: the 00:00 bucket only has 2 of 4 hours
    const hours = makeCandles(start, 12, H) // 02:00 … 13:00
    const { candles, incomplete } = resampleDetailed(hours, '1h', '4h')
    expect(candles.map((c) => new Date(c.openTime).toISOString())).toEqual([
      '2024-03-01T04:00:00.000Z',
      '2024-03-01T08:00:00.000Z',
    ])
    expect(candles[0]).toEqual({
      openTime: start + 2 * H,
      open: 102,
      high: 107,
      low: 101,
      close: 106,
      volume: 12 + 13 + 14 + 15,
    })
    expect(incomplete).toEqual([
      { openTime: Date.UTC(2024, 2, 1, 0), subBars: 2, expected: 4, edge: true },
      { openTime: Date.UTC(2024, 2, 1, 12), subBars: 2, expected: 4, edge: true },
    ])
  })

  it('drops a bucket with a missing sub-bar instead of inventing data', () => {
    const t0 = Date.UTC(2024, 2, 1)
    const hours = makeCandles(t0, 12, H).filter((_, i) => i !== 5) // 05:00 missing
    const { candles, incomplete } = resampleDetailed(hours, '1h', '4h')
    expect(candles.map((c) => c.openTime)).toEqual([t0, t0 + 8 * H])
    expect(incomplete).toEqual([{ openTime: t0 + 4 * H, subBars: 3, expected: 4, edge: false }])
  })

  it('aligns 1w buckets to Monday 00:00 UTC (Binance convention) and drops the partial listing week', () => {
    const listing = Date.UTC(2017, 7, 17) // Thursday
    const days = makeCandles(listing, 4 + 14 + 3, D) // Thu–Sun, two full weeks, Mon–Wed
    const { candles, incomplete } = resampleDetailed(days, '1d', '1w')
    expect(candles.map((c) => new Date(c.openTime).toISOString().slice(0, 10))).toEqual([
      '2017-08-21',
      '2017-08-28',
    ])
    expect(candles.every((c) => new Date(c.openTime).getUTCDay() === 1)).toBe(true)
    expect(candles[0]).toEqual({
      openTime: Date.UTC(2017, 7, 21),
      open: 104,
      high: 112,
      low: 103,
      close: 111,
      volume: [14, 15, 16, 17, 18, 19, 20].reduce((a, b) => a + b, 0),
    })
    expect(incomplete).toEqual([
      { openTime: Date.UTC(2017, 7, 14), subBars: 4, expected: 7, edge: true },
      { openTime: Date.UTC(2017, 8, 4), subBars: 3, expected: 7, edge: true },
    ])
  })

  it('builds daily bars from 24 hourly bars aligned to 00:00 UTC', () => {
    const t0 = Date.UTC(2023, 5, 10, 0)
    const daily = resample(makeCandles(t0, 48, H), '1h', '1d')
    expect(daily.map((c) => c.openTime)).toEqual([t0, t0 + D])
    expect(daily[1]).toMatchObject({ open: 124, close: 148, high: 149, low: 123 })
  })

  it('rejects unsorted or duplicated input and impossible conversions', () => {
    const bars = makeCandles(Date.UTC(2024, 0, 1), 4, H)
    expect(() => resample([bars[1], bars[0]], '1h', '4h')).toThrow(/sorted, unique/)
    expect(() => resample([bars[0], bars[0]], '1h', '4h')).toThrow(/sorted, unique/)
    expect(() => resample(bars, '4h', '1h')).toThrow('Cannot resample 4h into 1h')
  })

  it('knows which intervals can feed which', () => {
    expect(canResample('1h', '4h')).toBe(true)
    expect(canResample('4h', '1d')).toBe(true)
    expect(canResample('1d', '1w')).toBe(true)
    expect(canResample('1h', '1h')).toBe(false)
    expect(resampleSources('1w')).toEqual(['1d', '4h', '1h', '15m', '5m'])
    expect(resampleSources('4h')).toEqual(['1h', '15m', '5m'])
    expect(resampleSources('5m')).toEqual([])
  })
})
