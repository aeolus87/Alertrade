import { describe, it, expect } from 'vitest'
import { heikinAshi } from './heikin-ashi.js'
import type { Candle } from './market.js'

function c(open: number, high: number, low: number, close: number, i: number): Candle {
  return { open, high, low, close, volume: 10 + i, openTime: 1000 * i }
}

describe('heikinAshi', () => {
  const candles = [
    c(10, 12, 9, 11, 0),
    c(11, 14, 10, 13, 1),
    c(13, 13.5, 11, 12, 2),
    c(20, 21, 19.5, 20.5, 3),
  ]
  const ha = heikinAshi(candles)

  it('seeds the first bar with (O0 + C0)/2', () => {
    // haClose = (10 + 12 + 9 + 11)/4 = 10.5; haOpen = (10 + 11)/2 = 10.5
    expect(ha[0]).toEqual({ open: 10.5, high: 12, low: 9, close: 10.5, volume: 10, openTime: 0 })
  })

  it('uses (prevHaOpen + prevHaClose)/2 for later opens', () => {
    // bar 1: haClose = (11 + 14 + 10 + 13)/4 = 12; haOpen = (10.5 + 10.5)/2 = 10.5
    expect(ha[1]).toEqual({ open: 10.5, high: 14, low: 10, close: 12, volume: 11, openTime: 1000 })
    // bar 2: haClose = (13 + 13.5 + 11 + 12)/4 = 12.375; haOpen = (10.5 + 12)/2 = 11.25
    expect(ha[2]).toEqual({
      open: 11.25,
      high: 13.5,
      low: 11,
      close: 12.375,
      volume: 12,
      openTime: 2000,
    })
  })

  it('extends high/low to cover haOpen and haClose', () => {
    // bar 3 gaps up: haClose = (20 + 21 + 19.5 + 20.5)/4 = 20.25; haOpen = (11.25 + 12.375)/2
    // = 11.8125, below the real low of 19.5, so haLow = 11.8125
    expect(ha[3]).toEqual({
      open: 11.8125,
      high: 21,
      low: 11.8125,
      close: 20.25,
      volume: 13,
      openTime: 3000,
    })
  })

  it('returns an empty array for no candles and does not mutate the input', () => {
    expect(heikinAshi([])).toEqual([])
    expect(candles[0]).toEqual(c(10, 12, 9, 11, 0))
  })

  it('is causal', () => {
    let s = 5
    let price = 100
    const data: Candle[] = []
    for (let i = 0; i < 150; i++) {
      s = (s * 1664525 + 1013904223) % 4294967296
      const close = price + (s / 4294967296 - 0.5) * 4
      data.push(c(price, Math.max(price, close) + 1, Math.min(price, close) - 1, close, i))
      price = close
    }
    const full = heikinAshi(data)
    for (const t of [0, 1, 2, 10, 75, 149]) {
      expect(heikinAshi(data.slice(0, t + 1))).toEqual(full.slice(0, t + 1))
    }
  })
})
