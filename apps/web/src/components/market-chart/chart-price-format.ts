import type { Candle } from '@alertrade/core'

export function chartPricePrecision(value: number): number {
  if (!Number.isFinite(value) || value === 0) return 2
  const abs = Math.abs(value)
  if (abs >= 1000) return 0
  if (abs >= 1) return 2
  if (abs >= 0.01) return 4
  if (abs >= 0.0001) return 6
  return 8
}

export function precisionFromCandles(candles: Candle[]): number {
  let precision = 2
  for (const c of candles) {
    precision = Math.max(
      precision,
      chartPricePrecision(c.open),
      chartPricePrecision(c.high),
      chartPricePrecision(c.low),
      chartPricePrecision(c.close),
    )
  }
  return precision
}

export function seriesPriceFormat(precision: number) {
  return {
    type: 'price' as const,
    precision,
    minMove: 10 ** -precision,
  }
}

export function priceFormatFromCandles(candles: Candle[]) {
  return seriesPriceFormat(precisionFromCandles(candles))
}
