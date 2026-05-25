import type { ChartInterval } from './chart-intervals.js'

/** MEXC WebSocket kline interval tokens (spot@public.kline.v3.api.pb). */
const MEXC_WS_KLINE_INTERVAL: Record<ChartInterval, string> = {
  '1m': 'Min1',
  '5m': 'Min5',
  '15m': 'Min15',
  '1h': 'Min60',
  '4h': 'Hour4',
  '1d': 'Day1',
}

export function toMexcWsKlineInterval(interval: ChartInterval): string {
  return MEXC_WS_KLINE_INTERVAL[interval]
}

export function mexcKlineChannel(symbol: string, interval: ChartInterval): string {
  return `spot@public.kline.v3.api.pb@${symbol.toUpperCase()}@${toMexcWsKlineInterval(interval)}`
}
