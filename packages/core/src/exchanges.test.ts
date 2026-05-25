import { describe, it, expect } from 'vitest'
import { normalizeExchange, toExchangeKlineInterval } from './exchanges.js'

describe('exchanges', () => {
  it('always normalizes to MEXC', () => {
    expect(normalizeExchange()).toBe('mexc')
    expect(normalizeExchange('binance')).toBe('mexc')
  })

  it('maps 1h to 60m on MEXC', () => {
    expect(toExchangeKlineInterval('mexc', '1h')).toBe('60m')
    expect(toExchangeKlineInterval('mexc', '4h')).toBe('4h')
  })
})
