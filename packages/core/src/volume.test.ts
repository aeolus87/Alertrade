import { describe, it, expect } from 'vitest'
import {
  analyzeVolume,
  trailingAvgVolume,
  volumeConfirmsEntry,
  volumeStrengthBonus,
} from './volume.js'
import type { Candle } from './market.js'

function candle(volume: number): Candle {
  return { open: 100, high: 101, low: 99, close: 100, volume, openTime: 0 }
}

function withLastVolume(baseVolume: number, count: number, lastVolume: number): Candle[] {
  const base = Array.from({ length: count }, () => candle(baseVolume))
  return [...base, candle(lastVolume)]
}

describe('trailingAvgVolume', () => {
  it('averages prior bars excluding the last', () => {
    const candles = withLastVolume(100, 20, 999)
    expect(trailingAvgVolume(candles, 20)).toBe(100)
  })
})

describe('analyzeVolume', () => {
  it('flags a climax spike', () => {
    const result = analyzeVolume(withLastVolume(100, 20, 250))
    expect(result.level).toBe('climax')
    expect(result.isClimax).toBe(true)
    expect(result.relativeVolume).toBeCloseTo(2.5, 6)
  })

  it('flags high but not climax volume', () => {
    const result = analyzeVolume(withLastVolume(100, 20, 160))
    expect(result.level).toBe('high')
    expect(result.isClimax).toBe(false)
  })

  it('flags dead volume', () => {
    const result = analyzeVolume(withLastVolume(100, 20, 40))
    expect(result.level).toBe('dead')
    expect(result.isDeadVolume).toBe(true)
  })

  it('is neutral without enough history', () => {
    const result = analyzeVolume([candle(100)])
    expect(result.level).toBe('normal')
    expect(result.relativeVolume).toBe(1)
  })
})

describe('volumeStrengthBonus', () => {
  it('rewards climax and high volume only', () => {
    expect(volumeStrengthBonus(analyzeVolume(withLastVolume(100, 20, 250)))).toBe(15)
    expect(volumeStrengthBonus(analyzeVolume(withLastVolume(100, 20, 160)))).toBe(8)
    expect(volumeStrengthBonus(analyzeVolume(withLastVolume(100, 20, 100)))).toBe(0)
    expect(volumeStrengthBonus(analyzeVolume(withLastVolume(100, 20, 40)))).toBe(0)
  })
})

describe('volumeConfirmsEntry', () => {
  it('confirms on high or climax volume', () => {
    expect(volumeConfirmsEntry(analyzeVolume(withLastVolume(100, 20, 250)))).toBe(true)
    expect(volumeConfirmsEntry(analyzeVolume(withLastVolume(100, 20, 100)))).toBe(false)
  })
})
