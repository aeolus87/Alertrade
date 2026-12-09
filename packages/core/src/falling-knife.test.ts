import { describe, it, expect } from 'vitest'
import { detectFallingKnife, fallingKnifeSetupTag } from './falling-knife.js'
import type { Candle } from './market.js'

let t = 0
function candle(open: number, high: number, low: number, close: number): Candle {
  t += 3_600_000
  return { open, high, low, close, volume: 1, openTime: t }
}

function baseline(count: number): Candle[] {
  return Array.from({ length: count }, () => candle(100, 100.5, 99.5, 100))
}

const KNIFE_BARS: Candle[] = [
  candle(100, 100, 98.8, 99),
  candle(99, 99, 97.8, 98),
  candle(98, 98, 96, 96.5),
  candle(96.5, 96.6, 93.8, 94),
]

describe('detectFallingKnife', () => {
  it('flags an expanding-range down move as a knife', () => {
    const candles = [...baseline(20), ...KNIFE_BARS]
    const result = detectFallingKnife(candles)
    expect(result.isFallingKnife).toBe(true)
    expect(result.severity).toBe('mild')
    expect(result.reversalConfirmed).toBe(false)
    expect(result.consecutiveDownCloses).toBe(4)
    expect(result.rangeAtrMultiple).toBeGreaterThanOrEqual(1.8)
  })

  it('escalates to severe when extended below support', () => {
    const candles = [...baseline(20), ...KNIFE_BARS]
    const result = detectFallingKnife(candles, 98)
    expect(result.severity).toBe('severe')
    expect(result.atrBelowSupport).toBeGreaterThanOrEqual(1)
  })

  it('marks reversal confirmed when a bullish engulfing prints after the climax', () => {
    const reversal = candle(93.5, 97.2, 93.4, 97)
    const candles = [...baseline(20), ...KNIFE_BARS, reversal]
    const result = detectFallingKnife(candles)
    expect(result.isFallingKnife).toBe(true)
    expect(result.reversalConfirmed).toBe(true)
  })

  it('does not flag a gentle decline without range expansion', () => {
    const gentle = [
      candle(100, 100.4, 99.5, 99.6),
      candle(99.6, 99.9, 99.1, 99.2),
      candle(99.2, 99.5, 98.7, 98.8),
      candle(98.8, 99.1, 98.3, 98.4),
    ]
    const candles = [...baseline(20), ...gentle]
    const result = detectFallingKnife(candles)
    expect(result.isFallingKnife).toBe(false)
  })

  it('returns neutral when there is not enough data', () => {
    const result = detectFallingKnife(baseline(5))
    expect(result.isFallingKnife).toBe(false)
    expect(result.severity).toBe('none')
  })
})

describe('fallingKnifeSetupTag', () => {
  it('returns a tag only when a knife is present', () => {
    const candles = [...baseline(20), ...KNIFE_BARS]
    const result = detectFallingKnife(candles)
    expect(fallingKnifeSetupTag(result)?.type).toBe('falling_knife')
    expect(fallingKnifeSetupTag({ ...result, isFallingKnife: false })).toBeNull()
  })
})
