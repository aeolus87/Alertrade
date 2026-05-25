import { DEFAULT_EXCHANGE, type Candle, type MarketTickerItem } from '@alertrade/core'

type DevFallbackPair = {
  baseAsset: string
  lastPrice: number
  priceChangePercent: number
  quoteVolume: number
}

const DEV_FALLBACK_PAIRS: DevFallbackPair[] = [
  { baseAsset: 'BTC', lastPrice: 97_850, priceChangePercent: 2.14, quoteVolume: 2_680_000_000 },
  { baseAsset: 'ETH', lastPrice: 3_720, priceChangePercent: -0.82, quoteVolume: 1_420_000_000 },
  { baseAsset: 'SOL', lastPrice: 168.4, priceChangePercent: 3.55, quoteVolume: 890_000_000 },
  { baseAsset: 'BNB', lastPrice: 612.5, priceChangePercent: 1.08, quoteVolume: 520_000_000 },
  { baseAsset: 'XRP', lastPrice: 2.34, priceChangePercent: -1.42, quoteVolume: 780_000_000 },
  { baseAsset: 'DOGE', lastPrice: 0.182, priceChangePercent: 4.21, quoteVolume: 640_000_000 },
  { baseAsset: 'ADA', lastPrice: 0.78, priceChangePercent: -0.65, quoteVolume: 310_000_000 },
  { baseAsset: 'AVAX', lastPrice: 38.6, priceChangePercent: 2.88, quoteVolume: 285_000_000 },
  { baseAsset: 'LINK', lastPrice: 18.9, priceChangePercent: 1.74, quoteVolume: 260_000_000 },
  { baseAsset: 'DOT', lastPrice: 7.42, priceChangePercent: -2.15, quoteVolume: 195_000_000 },
  { baseAsset: 'KAG', lastPrice: 32.15, priceChangePercent: 0.92, quoteVolume: 42_000_000 },
  { baseAsset: 'XAUT', lastPrice: 3_285, priceChangePercent: 0.38, quoteVolume: 88_000_000 },
  { baseAsset: 'TRX', lastPrice: 0.248, priceChangePercent: 1.12, quoteVolume: 410_000_000 },
  { baseAsset: 'TON', lastPrice: 5.86, priceChangePercent: -1.05, quoteVolume: 175_000_000 },
  { baseAsset: 'SHIB', lastPrice: 0.0000182, priceChangePercent: 3.44, quoteVolume: 220_000_000 },
  { baseAsset: 'PEPE', lastPrice: 0.0000124, priceChangePercent: 5.67, quoteVolume: 380_000_000 },
  { baseAsset: 'LTC', lastPrice: 98.4, priceChangePercent: -0.48, quoteVolume: 240_000_000 },
  { baseAsset: 'UNI', lastPrice: 9.82, priceChangePercent: 2.31, quoteVolume: 165_000_000 },
  { baseAsset: 'ATOM', lastPrice: 8.14, priceChangePercent: -1.88, quoteVolume: 118_000_000 },
  { baseAsset: 'NEAR', lastPrice: 5.92, priceChangePercent: 4.05, quoteVolume: 152_000_000 },
  { baseAsset: 'ARB', lastPrice: 0.94, priceChangePercent: -3.12, quoteVolume: 198_000_000 },
  { baseAsset: 'OP', lastPrice: 1.86, priceChangePercent: 1.95, quoteVolume: 132_000_000 },
  { baseAsset: 'SUI', lastPrice: 3.48, priceChangePercent: 6.22, quoteVolume: 355_000_000 },
  { baseAsset: 'INJ', lastPrice: 22.4, priceChangePercent: -2.44, quoteVolume: 98_000_000 },
  { baseAsset: 'FIL', lastPrice: 5.68, priceChangePercent: 0.76, quoteVolume: 86_000_000 },
  { baseAsset: 'AAVE', lastPrice: 312.5, priceChangePercent: 1.58, quoteVolume: 112_000_000 },
  { baseAsset: 'RENDER', lastPrice: 7.28, priceChangePercent: -4.18, quoteVolume: 74_000_000 },
  { baseAsset: 'FET', lastPrice: 1.42, priceChangePercent: 7.85, quoteVolume: 168_000_000 },
  { baseAsset: 'APT', lastPrice: 9.64, priceChangePercent: -1.32, quoteVolume: 105_000_000 },
  { baseAsset: 'TIA', lastPrice: 6.18, priceChangePercent: 2.67, quoteVolume: 92_000_000 },
  { baseAsset: 'SEI', lastPrice: 0.412, priceChangePercent: -5.44, quoteVolume: 128_000_000 },
  { baseAsset: 'WLD', lastPrice: 2.08, priceChangePercent: 3.91, quoteVolume: 145_000_000 },
  { baseAsset: 'STX', lastPrice: 1.74, priceChangePercent: -0.92, quoteVolume: 68_000_000 },
  { baseAsset: 'HBAR', lastPrice: 0.186, priceChangePercent: 1.44, quoteVolume: 156_000_000 },
  { baseAsset: 'ICP', lastPrice: 10.82, priceChangePercent: -2.76, quoteVolume: 58_000_000 },
  { baseAsset: 'RUNE', lastPrice: 4.96, priceChangePercent: 4.38, quoteVolume: 52_000_000 },
]

export const DEV_FALLBACK_PAIR_COUNT = DEV_FALLBACK_PAIRS.length

const pairBySymbol = new Map<string, DevFallbackPair>(
  DEV_FALLBACK_PAIRS.map((pair) => [`${pair.baseAsset}USDT`, pair]),
)

export function getDevFallbackSymbols(): Set<string> {
  return new Set(pairBySymbol.keys())
}

export function getDevFallbackPair(symbol: string): DevFallbackPair | undefined {
  return pairBySymbol.get(symbol.toUpperCase())
}

export function buildDevFallbackTickers(): MarketTickerItem[] {
  return DEV_FALLBACK_PAIRS.map((pair) => ({
    symbol: `${pair.baseAsset}USDT`,
    baseAsset: pair.baseAsset,
    lastPrice: pair.lastPrice,
    priceChangePercent: pair.priceChangePercent,
    quoteVolume: pair.quoteVolume,
    exchange: DEFAULT_EXCHANGE,
  })).sort((a, b) => b.quoteVolume - a.quoteVolume)
}

function intervalMs(interval: string): number {
  const units: Record<string, number> = {
    '1m': 60_000,
    '5m': 300_000,
    '15m': 900_000,
    '30m': 1_800_000,
    '60m': 3_600_000,
    '1h': 3_600_000,
    '4h': 14_400_000,
    '1d': 86_400_000,
  }
  return units[interval] ?? 3_600_000
}

function seededNoise(seed: number): number {
  const x = Math.sin(seed * 12.9898 + seed * 78.233) * 43_758.5453
  return x - Math.floor(x)
}

export function buildDevFallbackKlines(
  symbol: string,
  interval: string,
  limit: number,
): Candle[] | null {
  const pair = getDevFallbackPair(symbol)
  if (!pair) return null

  const step = intervalMs(interval)
  const count = Math.min(Math.max(limit, 10), 1000)
  const now = Date.now()
  const startTime = now - step * count
  const candles: Candle[] = []
  let price = pair.lastPrice * (1 - 0.015 * (seededNoise(pair.lastPrice) - 0.5))

  for (let i = 0; i < count; i++) {
    const drift = (seededNoise(i + pair.lastPrice) - 0.48) * 0.012
    const open = price
    const close = open * (1 + drift)
    const high = Math.max(open, close) * (1 + seededNoise(i * 7 + pair.lastPrice) * 0.004)
    const low = Math.min(open, close) * (1 - seededNoise(i * 13 + pair.lastPrice) * 0.004)
    const volume = pair.quoteVolume * (0.00001 + seededNoise(i * 3) * 0.00002)
    candles.push({
      openTime: startTime + i * step,
      open,
      high,
      low,
      close,
      volume,
    })
    price = close
  }

  const last = candles[candles.length - 1]
  if (last) {
    last.close = pair.lastPrice
    last.high = Math.max(last.high, pair.lastPrice)
    last.low = Math.min(last.low, pair.lastPrice)
  }

  return candles
}
