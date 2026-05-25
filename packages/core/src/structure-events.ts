import type { Candle, MarketTrend, SwingPoint } from './market.js'

export type StructureEventType = 'bos' | 'choch'
export type StructureEventTf = '1h' | '4h' | '1d'

export type StructureEvent = {
  type: StructureEventType
  direction: 'bullish' | 'bearish'
  price: number
  time: number
  timeframe: StructureEventTf
  label: string
}

function lastTwo<T>(arr: T[]): [T, T] | null {
  if (arr.length < 2) return null
  return [arr[arr.length - 2], arr[arr.length - 1]]
}

export function detectStructureEvents(
  swings: SwingPoint[],
  trend: MarketTrend,
  timeframe: StructureEventTf,
): StructureEvent[] {
  const highs = swings.filter((s) => s.type === 'high')
  const lows = swings.filter((s) => s.type === 'low')
  const events: StructureEvent[] = []

  const highPair = lastTwo(highs)
  const lowPair = lastTwo(lows)

  if (highPair) {
    const [prev, last] = highPair
    if (last.price > prev.price) {
      events.push({
        type: trend === 'bearish' ? 'choch' : 'bos',
        direction: 'bullish',
        price: last.price,
        time: last.time,
        timeframe,
        label: `${trend === 'bearish' ? 'CHoCH' : 'BOS'} ↑ @ ${last.price.toFixed(2)}`,
      })
    } else if (last.price < prev.price) {
      events.push({
        type: trend === 'bullish' ? 'choch' : 'bos',
        direction: 'bearish',
        price: last.price,
        time: last.time,
        timeframe,
        label: `${trend === 'bullish' ? 'CHoCH' : 'BOS'} ↓ @ ${last.price.toFixed(2)}`,
      })
    }
  }

  if (lowPair) {
    const [prev, last] = lowPair
    if (last.price > prev.price) {
      events.push({
        type: trend === 'bearish' ? 'choch' : 'bos',
        direction: 'bullish',
        price: last.price,
        time: last.time,
        timeframe,
        label: `${trend === 'bearish' ? 'CHoCH' : 'BOS'} ↑ @ ${last.price.toFixed(2)}`,
      })
    } else if (last.price < prev.price) {
      events.push({
        type: trend === 'bullish' ? 'choch' : 'bos',
        direction: 'bearish',
        price: last.price,
        time: last.time,
        timeframe,
        label: `${trend === 'bullish' ? 'CHoCH' : 'BOS'} ↓ @ ${last.price.toFixed(2)}`,
      })
    }
  }

  const seen = new Set<string>()
  return events.filter((e) => {
    const key = `${e.type}-${e.direction}-${e.time}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function detectAllStructureEvents(
  candles1d: Candle[],
  candles4h: Candle[],
  candles1h: Candle[],
  findSwings: (candles: Candle[]) => SwingPoint[],
  detectTrend: (highs: SwingPoint[], lows: SwingPoint[]) => MarketTrend,
): StructureEvent[] {
  const tfData: { tf: StructureEventTf; candles: Candle[] }[] = [
    { tf: '1d', candles: candles1d },
    { tf: '4h', candles: candles4h },
    { tf: '1h', candles: candles1h },
  ]

  const all: StructureEvent[] = []
  for (const { tf, candles } of tfData) {
    const swings = findSwings(candles)
    const trend = detectTrend(
      swings.filter((s) => s.type === 'high'),
      swings.filter((s) => s.type === 'low'),
    )
    all.push(...detectStructureEvents(swings, trend, tf))
  }

  return all.sort((a, b) => b.time - a.time).slice(0, 6)
}
