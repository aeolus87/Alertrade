import { describe, it, expect } from 'vitest'
import { formatBaseAssetDisplay, marketMatchesSearch } from './commodity-aliases.js'

describe('marketMatchesSearch', () => {
  it('finds KAG when searching xag or silver', () => {
    expect(marketMatchesSearch('KAGUSDT', 'KAG', 'xag')).toBe(true)
    expect(marketMatchesSearch('KAGUSDT', 'KAG', 'silver')).toBe(true)
  })

  it('finds gold xaut by xaut alias', () => {
    expect(marketMatchesSearch('GOLD(XAUT)USDT', 'GOLD(XAUT)', 'xaut')).toBe(true)
  })

  it('still matches direct symbol search', () => {
    expect(marketMatchesSearch('BTCUSDT', 'BTC', 'btc')).toBe(true)
  })
})

describe('formatBaseAssetDisplay', () => {
  it('labels commodity tokens clearly', () => {
    expect(formatBaseAssetDisplay('KAG')).toBe('Silver (KAG)')
    expect(formatBaseAssetDisplay('GOLD(XAUT)')).toBe('Gold (XAUT)')
    expect(formatBaseAssetDisplay('BTC')).toBe('BTC')
  })
})
