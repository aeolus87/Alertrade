import { describe, it, expect } from 'vitest'
import type { Candle } from '@alertrade/core'
import { ladderBandTimeWindow } from './ladder-band-window'

function candle(openTime: number): Candle {
  return { openTime, open: 1, high: 1.1, low: 0.9, close: 1, volume: 1 }
}

describe('ladderBandTimeWindow', () => {
  it('starts at confirmation candle, not chart history start', () => {
    const base = 1_700_000_000_000
    const candles = Array.from({ length: 50 }, (_, i) => candle(base + i * 86_400_000))
    const confirmMs = candles[42].openTime

    const window = ladderBandTimeWindow(candles, confirmMs)

    expect(window.timeFrom).toBe(Math.floor(confirmMs / 1000))
    expect(window.timeFrom).toBeGreaterThan(Math.floor(candles[0].openTime / 1000))
  })

  it('uses tight fallback when confirmation is unknown', () => {
    const base = 1_700_000_000_000
    const candles = Array.from({ length: 50 }, (_, i) => candle(base + i * 86_400_000))

    const window = ladderBandTimeWindow(candles, null)

    expect(window.timeFrom).toBe(Math.floor(candles[42].openTime / 1000))
  })
})
