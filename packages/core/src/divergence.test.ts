import { describe, it, expect } from 'vitest'
import { detectRsiDivergence, divergenceSetupTags } from './divergence.js'
import type { Candle } from './market.js'

function fromCloses(closes: number[]): Candle[] {
  return closes.map((close) => ({
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 1,
    openTime: 0,
  }))
}

const BULLISH = fromCloses([130, 122, 114, 108, 103, 100, 106, 111, 108, 104, 99, 103, 107])
const BEARISH = fromCloses([70, 78, 86, 92, 97, 100, 94, 89, 92, 96, 101, 97, 93])
const TRENDING_UP = fromCloses(Array.from({ length: 20 }, (_, i) => 100 + i * 2))

describe('detectRsiDivergence', () => {
  it('detects bullish divergence on a lower price low with a higher RSI low', () => {
    const result = detectRsiDivergence(BULLISH, 5, 2)
    expect(result.bullish).toBe(true)
    expect(result.bearish).toBe(false)
  })

  it('detects bearish divergence on a higher price high with a lower RSI high', () => {
    const result = detectRsiDivergence(BEARISH, 5, 2)
    expect(result.bearish).toBe(true)
    expect(result.bullish).toBe(false)
  })

  it('does not flag divergence on a clean trend', () => {
    const result = detectRsiDivergence(TRENDING_UP, 5, 2)
    expect(result.bullish).toBe(false)
    expect(result.bearish).toBe(false)
  })

  it('is neutral without enough data', () => {
    const result = detectRsiDivergence(fromCloses([100, 99, 98]), 5, 2)
    expect(result).toEqual({ bullish: false, bearish: false })
  })
})

describe('divergenceSetupTags', () => {
  it('maps results to setup tags', () => {
    expect(divergenceSetupTags({ bullish: true, bearish: false })[0].type).toBe('rsi_bull_div')
    expect(divergenceSetupTags({ bullish: false, bearish: true })[0].type).toBe('rsi_bear_div')
    expect(divergenceSetupTags({ bullish: false, bearish: false })).toEqual([])
  })
})
