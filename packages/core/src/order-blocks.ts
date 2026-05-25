import type { Candle } from './market.js'

export type OrderBlockDirection = 'bullish' | 'bearish'
export type OrderBlockStatus = 'unmitigated' | 'mitigated'

export type OrderBlock = {
  low: number
  high: number
  mid: number
  direction: OrderBlockDirection
  formedAt: number
  status: OrderBlockStatus
  label: string
}

const DISPLACEMENT_MULT = 1.5

function bodySize(c: Candle): number {
  return Math.abs(c.close - c.open)
}

function avgBody(candles: Candle[], endIdx: number, lookback = 20): number {
  const start = Math.max(0, endIdx - lookback)
  const slice = candles.slice(start, endIdx)
  if (!slice.length) return 0
  return slice.reduce((sum, c) => sum + bodySize(c), 0) / slice.length
}

function touchesZone(c: Candle, low: number, high: number): boolean {
  return c.low <= high && c.high >= low
}

export function findOrderBlocks(candles: Candle[], max = 4): OrderBlock[] {
  if (candles.length < 5) return []

  const blocks: OrderBlock[] = []

  for (let i = 2; i < candles.length - 1; i++) {
    const prev = candles[i - 1]
    const ob = candles[i]
    const next = candles[i + 1]
    const avg = avgBody(candles, i)
    if (avg <= 0) continue

    const nextBody = bodySize(next)
    const bullishMove = next.close > next.open && nextBody >= avg * DISPLACEMENT_MULT && next.close > ob.high
    const bearishMove = next.close < next.open && nextBody >= avg * DISPLACEMENT_MULT && next.close < ob.low

    if (bullishMove && prev.close < prev.open) {
      const low = Math.min(ob.open, ob.close, ob.low)
      const high = Math.max(ob.open, ob.close, ob.high)
      let status: OrderBlockStatus = 'unmitigated'
      for (let j = i + 2; j < candles.length; j++) {
        if (touchesZone(candles[j], low, high)) {
          status = 'mitigated'
          break
        }
      }
      blocks.push({
        low,
        high,
        mid: (low + high) / 2,
        direction: 'bullish',
        formedAt: ob.openTime,
        status,
        label: `Bull OB ${status === 'unmitigated' ? '(open)' : '(mitigated)'}`,
      })
    }

    if (bearishMove && prev.close > prev.open) {
      const low = Math.min(ob.open, ob.close, ob.low)
      const high = Math.max(ob.open, ob.close, ob.high)
      let status: OrderBlockStatus = 'unmitigated'
      for (let j = i + 2; j < candles.length; j++) {
        if (touchesZone(candles[j], low, high)) {
          status = 'mitigated'
          break
        }
      }
      blocks.push({
        low,
        high,
        mid: (low + high) / 2,
        direction: 'bearish',
        formedAt: ob.openTime,
        status,
        label: `Bear OB ${status === 'unmitigated' ? '(open)' : '(mitigated)'}`,
      })
    }
  }

  const seen = new Set<number>()
  return blocks
    .filter((b) => {
      if (seen.has(b.formedAt)) return false
      seen.add(b.formedAt)
      return true
    })
    .sort((a, b) => b.formedAt - a.formedAt)
    .slice(0, max)
}
