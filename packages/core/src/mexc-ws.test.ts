import { describe, it, expect } from 'vitest'
import { mexcKlineChannel, toMexcWsKlineInterval } from './mexc-ws.js'

describe('mexc ws intervals', () => {
  it('maps chart intervals to MEXC WS tokens', () => {
    expect(toMexcWsKlineInterval('1h')).toBe('Min60')
    expect(toMexcWsKlineInterval('4h')).toBe('Hour4')
    expect(toMexcWsKlineInterval('1d')).toBe('Day1')
  })

  it('builds kline channel names', () => {
    expect(mexcKlineChannel('btcusdt', '1h')).toBe(
      'spot@public.kline.v3.api.pb@BTCUSDT@Min60',
    )
  })
})
