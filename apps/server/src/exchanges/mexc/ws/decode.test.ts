import { describe, it, expect } from 'vitest'
import { mexcKlineChannel } from '@alertrade/core'
import { decodeMexcWsPayload, encodeMexcKlinePush } from './decode.js'

describe('decodeMexcWsPayload', () => {
  it('decodes protobuf kline pushes', () => {
    const channel = mexcKlineChannel('BTCUSDT', '1h')
    const bytes = encodeMexcKlinePush({
      channel,
      symbol: 'BTCUSDT',
      kline: {
        windowStart: 1_700_000_000,
        openingPrice: '42000',
        closingPrice: '42100',
        highestPrice: '42200',
        lowestPrice: '41900',
        volume: '12.5',
      },
    })

    const update = decodeMexcWsPayload(Buffer.from(bytes))
    expect(update).toEqual({
      symbol: 'BTCUSDT',
      interval: '1h',
      candle: {
        openTime: 1_700_000_000_000,
        open: 42000,
        high: 42200,
        low: 41900,
        close: 42100,
        volume: 12.5,
      },
      sendTime: undefined,
    })
  })

  it('ignores JSON subscription acks', () => {
    expect(decodeMexcWsPayload(Buffer.from('{"code":0}'))).toBeNull()
    expect(decodeMexcWsPayload('{"method":"PONG"}')).toBeNull()
  })
})
