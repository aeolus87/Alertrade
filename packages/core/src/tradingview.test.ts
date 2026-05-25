import { describe, it, expect } from 'vitest'
import { toTradingViewInterval, toTradingViewSymbol } from './tradingview.js'

describe('toTradingViewSymbol', () => {
  it('builds MEXC symbol', () => {
    expect(toTradingViewSymbol('mexc', 'grassusdt')).toBe('MEXC:GRASSUSDT')
  })
})

describe('toTradingViewInterval', () => {
  it('maps 1h to 60', () => {
    expect(toTradingViewInterval('1h')).toBe('60')
  })

  it('maps 1d to D', () => {
    expect(toTradingViewInterval('1d')).toBe('D')
  })
})
