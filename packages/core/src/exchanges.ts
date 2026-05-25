import type { ChartInterval } from './chart-intervals.js'

export const EXCHANGE_IDS = ['mexc'] as const
export type ExchangeId = (typeof EXCHANGE_IDS)[number]

export const DEFAULT_EXCHANGE: ExchangeId = 'mexc'

export const EXCHANGE_LABELS: Record<ExchangeId, string> = {
  mexc: 'MEXC',
}

export function normalizeExchange(_value?: string): ExchangeId {
  return DEFAULT_EXCHANGE
}

/** MEXC spot klines use `60m` instead of `1h`. */
export function toExchangeKlineInterval(_exchange: ExchangeId, interval: ChartInterval | string): string {
  if (interval === '1h') return '60m'
  return interval
}
