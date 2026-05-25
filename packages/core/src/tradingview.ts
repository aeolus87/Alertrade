import type { ChartInterval } from './chart-intervals.js'
import type { ExchangeId } from './exchanges.js'

/** TradingView advanced-chart symbol, e.g. `MEXC:GRASSUSDT`. */
export function toTradingViewSymbol(_exchange: ExchangeId, symbol: string): string {
  return `MEXC:${symbol.toUpperCase()}`
}

/** Map app chart interval → TradingView widget interval string. */
export function toTradingViewInterval(interval: ChartInterval): string {
  switch (interval) {
    case '1m':
      return '1'
    case '5m':
      return '5'
    case '15m':
      return '15'
    case '1h':
      return '60'
    case '4h':
      return '240'
    case '1d':
      return 'D'
    default:
      return '60'
  }
}
