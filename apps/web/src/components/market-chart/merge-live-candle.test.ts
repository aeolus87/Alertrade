import { describe, it, expect } from 'vitest'
import type { Candle } from '@alertrade/core'
import { mergeLiveCandle } from './merge-live-candle'

const bar = (openTime: number, close: number): Candle => ({
  openTime,
  open: close - 1,
  high: close + 1,
  low: close - 2,
  close,
  volume: 1,
})

describe('mergeLiveCandle', () => {
  it('updates the forming bar in place', () => {
    const history = [bar(1000, 10), bar(2000, 11)]
    const live = bar(2000, 12)
    expect(mergeLiveCandle(history, live)).toEqual([bar(1000, 10), bar(2000, 12)])
  })

  it('appends a new bar when the window rolls', () => {
    const history = [bar(1000, 10)]
    const live = bar(2000, 11)
    expect(mergeLiveCandle(history, live)).toHaveLength(2)
    expect(mergeLiveCandle(history, live)[1].openTime).toBe(2000)
  })

  it('ignores stale live candles', () => {
    const history = [bar(2000, 11)]
    const live = bar(1000, 9)
    expect(mergeLiveCandle(history, live)).toEqual(history)
  })
})
