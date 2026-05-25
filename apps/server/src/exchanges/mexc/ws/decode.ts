import path from 'node:path'
import { fileURLToPath } from 'node:url'
import protobuf from 'protobufjs'
import type { Candle, ChartInterval } from '@alertrade/core'
import { normalizeChartInterval } from '@alertrade/core'

const protoDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'proto')

const root = protobuf.loadSync([
  path.join(protoDir, 'PublicSpotKlineV3Api.proto'),
  path.join(protoDir, 'PushDataV3ApiWrapper.proto'),
])

const Wrapper = root.lookupType('PushDataV3ApiWrapper')

export type MexcKlineUpdate = {
  symbol: string
  interval: ChartInterval
  candle: Candle
  sendTime?: number
}

function parseIntervalFromChannel(channel: string): ChartInterval | null {
  const token = channel.split('@').pop()
  if (!token) return null
  const map: Record<string, ChartInterval> = {
    Min1: '1m',
    Min5: '5m',
    Min15: '15m',
    Min60: '1h',
    Hour4: '4h',
    Day1: '1d',
  }
  return map[token] ?? null
}

function klineToCandle(kline: protobuf.Message): Candle {
  const k = kline as unknown as {
    windowStart: number
    openingPrice: string
    highestPrice: string
    lowestPrice: string
    closingPrice: string
    volume: string
  }
  return {
    openTime: Number(k.windowStart) * 1000,
    open: Number(k.openingPrice),
    high: Number(k.highestPrice),
    low: Number(k.lowestPrice),
    close: Number(k.closingPrice),
    volume: Number(k.volume),
  }
}

export function decodeMexcWsPayload(data: unknown): MexcKlineUpdate | null {
  if (typeof data === 'string') return null
  if (data instanceof ArrayBuffer) {
    return decodeMexcWsPayload(Buffer.from(data))
  }
  if (!Buffer.isBuffer(data)) return null
  if (data.length === 0 || data[0] === 0x7b) return null

  let message: protobuf.Message
  try {
    message = Wrapper.decode(data)
  } catch {
    return null
  }

  const obj = Wrapper.toObject(message, {
    longs: Number,
    enums: String,
    defaults: false,
    oneofs: true,
  }) as {
    channel?: string
    symbol?: string
    sendTime?: number
    publicSpotKline?: {
      windowStart: number
      openingPrice: string
      highestPrice: string
      lowestPrice: string
      closingPrice: string
      volume: string
    }
  }

  const kline = obj.publicSpotKline
  if (!kline || !obj.channel) return null

  const interval = parseIntervalFromChannel(obj.channel)
  if (!interval) return null

  const symbol = (obj.symbol ?? obj.channel.split('@')[3] ?? '').toUpperCase()
  if (!symbol) return null

  return {
    symbol,
    interval: normalizeChartInterval(interval),
    candle: klineToCandle(kline as unknown as protobuf.Message),
    sendTime: obj.sendTime,
  }
}

/** Encode a kline push for tests. */
export function encodeMexcKlinePush(input: {
  channel: string
  symbol: string
  kline: {
    windowStart: number
    openingPrice: string
    closingPrice: string
    highestPrice: string
    lowestPrice: string
    volume: string
  }
}): Uint8Array {
  const err = Wrapper.verify({
    channel: input.channel,
    symbol: input.symbol,
    publicSpotKline: input.kline,
  })
  if (err) throw new Error(err)
  const message = Wrapper.create({
    channel: input.channel,
    symbol: input.symbol,
    publicSpotKline: input.kline,
  })
  return Wrapper.encode(message).finish()
}
