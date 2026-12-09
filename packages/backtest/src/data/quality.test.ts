import { describe, expect, it } from 'vitest'
import { INTERVAL_MS, type Candle } from '../types.js'
import { makeCandles } from './fake-exchange.js'
import { checkData } from './quality.js'

const H = INTERVAL_MS['1h']
const D = INTERVAL_MS['1d']
const T0 = Date.UTC(2020, 0, 1)
const KEY_1H = { exchange: 'binance', symbol: 'BTCUSDT', interval: '1h' } as const
const KEY_1D = { exchange: 'binance', symbol: 'BTCUSDT', interval: '1d' } as const

function withoutIndices(candles: Candle[], from: number, count: number): Candle[] {
  return candles.filter((_, i) => i < from || i >= from + count)
}

describe('checkData', () => {
  it('passes a clean series', () => {
    const report = checkData(makeCandles(T0, 1000, H), KEY_1H)
    expect(report).toEqual({
      exchange: 'binance',
      symbol: 'BTCUSDT',
      interval: '1h',
      firstOpenTime: T0,
      lastOpenTime: T0 + 999 * H,
      bars: 1000,
      missingBars: 0,
      gaps: [],
      duplicates: 0,
      outOfOrder: 0,
      zeroVolumeBars: 0,
      ok: true,
      problems: [],
    })
  })

  it('reports a small maintenance gap without failing', () => {
    const report = checkData(withoutIndices(makeCandles(T0, 1000, H), 100, 3), KEY_1H)
    expect(report.ok).toBe(true)
    expect(report.bars).toBe(997)
    expect(report.missingBars).toBe(3)
    expect(report.gaps).toEqual([[T0 + 100 * H, T0 + 102 * H, 3]])
    expect(report.problems).toEqual([
      'gap 2020-01-05 04:00 → 2020-01-05 06:00: 3 bar(s) missing (3h)',
    ])
  })

  it('fails when missing bars exceed 0.5% of the expected count', () => {
    // 6 missing out of 1000 expected = 0.6%, spread over 6 one-bar gaps.
    const bars = makeCandles(T0, 1000, H).filter(
      (_, i) => ![100, 200, 300, 400, 500, 600].includes(i),
    )
    const report = checkData(bars, KEY_1H)
    expect(report.ok).toBe(false)
    expect(report.missingBars).toBe(6)
    expect(report.problems[0]).toBe('missing 6 of 1000 bars (0.60%) exceeds 0.5%')
    // 5 missing (0.5%) is still within policy.
    expect(
      checkData(
        bars.concat(makeCandles(T0 + 600 * H, 1, H)).sort((a, b) => a.openTime - b.openTime),
        KEY_1H,
      ).ok,
    ).toBe(true)
  })

  it('fails on a single gap longer than 3 days even when the missing share is tiny', () => {
    const long = makeCandles(T0, 100_000, H)
    const exactly3d = checkData(withoutIndices(long, 5000, 72), KEY_1H)
    expect(exactly3d.missingBars).toBe(72)
    expect(exactly3d.ok).toBe(true)
    const over3d = checkData(withoutIndices(long, 5000, 73), KEY_1H)
    expect(over3d.ok).toBe(false)
    expect(over3d.problems[0]).toBe('gap of 3d 1h (2020-07-27 08:00 → 2020-07-30 08:00) exceeds 3d')

    const days = makeCandles(T0, 1000, D)
    expect(checkData(withoutIndices(days, 500, 3), KEY_1D).ok).toBe(true)
    expect(checkData(withoutIndices(days, 500, 4), KEY_1D).ok).toBe(false)
  })

  it('fails on duplicates and out-of-order bars and counts them', () => {
    const bars = makeCandles(T0, 10, H)
    const dup = checkData([...bars.slice(0, 5), bars[4], ...bars.slice(5)], KEY_1H)
    expect(dup).toMatchObject({ ok: false, duplicates: 1, outOfOrder: 0, bars: 11, missingBars: 0 })
    expect(dup.problems[0]).toBe('1 duplicate openTime(s)')

    const swapped = [...bars]
    ;[swapped[3], swapped[4]] = [swapped[4], swapped[3]]
    const ooo = checkData(swapped, KEY_1H)
    expect(ooo).toMatchObject({ ok: false, duplicates: 0, outOfOrder: 1, missingBars: 0 })
    expect(ooo.problems[0]).toBe('1 out-of-order bar(s)')
  })

  it('fails on bars off the interval grid', () => {
    const bars = makeCandles(T0 + 30 * 60_000, 10, H) // xx:30 opens
    const report = checkData(bars, KEY_1H)
    expect(report.ok).toBe(false)
    expect(report.problems[0]).toBe('10 bar(s) not aligned to the UTC 1h grid')
  })

  it('counts zero-volume bars without failing', () => {
    const bars = makeCandles(T0, 10, H).map((c, i) => (i >= 3 && i < 6 ? { ...c, volume: 0 } : c))
    const report = checkData(bars, KEY_1H)
    expect(report.ok).toBe(true)
    expect(report.zeroVolumeBars).toBe(3)
    expect(report.problems).toEqual(['3 zero-volume bar(s), longest streak 3'])
  })

  it('fails on an empty or invalid series and notes late history starts', () => {
    expect(checkData([], KEY_1H)).toMatchObject({ ok: false, bars: 0, problems: ['no candles'] })
    const bad = makeCandles(T0, 3, H)
    bad[1] = { ...bad[1], high: 50, low: 60 }
    expect(checkData(bad, KEY_1H).ok).toBe(false)
    const late = checkData(makeCandles(T0, 3, H), KEY_1H, { expectedStart: T0 - 10 * D })
    expect(late.ok).toBe(true)
    expect(late.problems).toEqual([
      'history starts 2020-01-01 00:00, later than the requested 2019-12-22 00:00',
    ])
  })
})
