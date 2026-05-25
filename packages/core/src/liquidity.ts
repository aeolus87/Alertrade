import type { Candle, SwingPoint } from './market.js'

export type LiquidityType = 'equal_highs' | 'equal_lows'

export type LiquidityLevel = {
  price: number
  type: LiquidityType
  touchCount: number
  swept: boolean
  time: number
  label: string
}

const EQUAL_PCT = 0.15

function pctDiff(a: number, b: number): number {
  return (Math.abs(a - b) / Math.min(a, b)) * 100
}

function clusterSwings(swings: SwingPoint[], type: 'high' | 'low'): { price: number; time: number; count: number }[] {
  const filtered = swings.filter((s) => s.type === type)
  if (filtered.length < 2) return []

  const sorted = [...filtered].sort((a, b) => a.price - b.price)
  const clusters: SwingPoint[][] = [[sorted[0]]]

  for (let i = 1; i < sorted.length; i++) {
    const prev = clusters[clusters.length - 1][clusters[clusters.length - 1].length - 1]
    if (pctDiff(sorted[i].price, prev.price) <= EQUAL_PCT) {
      clusters[clusters.length - 1].push(sorted[i])
    } else {
      clusters.push([sorted[i]])
    }
  }

  return clusters
    .filter((c) => c.length >= 2)
    .map((c) => ({
      price: c.reduce((sum, s) => sum + s.price, 0) / c.length,
      time: Math.max(...c.map((s) => s.time)),
      count: c.length,
    }))
}

function wasSwept(candles: Candle[], level: number, type: LiquidityType, afterTime: number): boolean {
  const after = candles.filter((c) => c.openTime >= afterTime)
  if (type === 'equal_highs') {
    return after.some((c) => c.high > level * 1.001)
  }
  return after.some((c) => c.low < level * 0.999)
}

export function findLiquidityLevels(candles: Candle[], swings: SwingPoint[]): LiquidityLevel[] {
  const levels: LiquidityLevel[] = []

  for (const cluster of clusterSwings(swings, 'high')) {
    levels.push({
      price: cluster.price,
      type: 'equal_highs',
      touchCount: cluster.count,
      swept: wasSwept(candles, cluster.price, 'equal_highs', cluster.time),
      time: cluster.time,
      label: `Equal highs (${cluster.count}) @ ${cluster.price.toFixed(2)}`,
    })
  }

  for (const cluster of clusterSwings(swings, 'low')) {
    levels.push({
      price: cluster.price,
      type: 'equal_lows',
      touchCount: cluster.count,
      swept: wasSwept(candles, cluster.price, 'equal_lows', cluster.time),
      time: cluster.time,
      label: `Equal lows (${cluster.count}) @ ${cluster.price.toFixed(2)}`,
    })
  }

  return levels.sort((a, b) => b.time - a.time).slice(0, 6)
}
