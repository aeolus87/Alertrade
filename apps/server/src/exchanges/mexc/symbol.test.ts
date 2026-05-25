import { describe, it, expect } from 'vitest'
import { isMarketSymbolFormat, normalizeMarketSymbol } from './symbol.js'

describe('market symbol format', () => {
  it('accepts single-letter base assets', () => {
    expect(normalizeMarketSymbol('HUSDT')).toBe('HUSDT')
    expect(isMarketSymbolFormat('HUSDT')).toBe(true)
  })

  it('accepts standard pairs', () => {
    expect(normalizeMarketSymbol('btcusdt')).toBe('BTCUSDT')
    expect(isMarketSymbolFormat('BTCUSDT')).toBe(true)
  })

  it('rejects invalid formats', () => {
    expect(normalizeMarketSymbol('HU')).toBeNull()
    expect(normalizeMarketSymbol('not-a-symbol')).toBeNull()
  })
})
