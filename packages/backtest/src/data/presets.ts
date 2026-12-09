import type { Exchange } from '../types.js'

export interface Basket {
  symbols: readonly string[]
  /** Exchanges the symbols are valid on; the first is the default. */
  exchanges: readonly Exchange[]
  /** Default start when --start is not given. */
  start?: string
}

/** Fixed research baskets of long-lived majors (see BACKTEST-PLAN §2.1 on survivorship bias). */
export const BASKETS: Readonly<Record<string, Basket>> = {
  majors: {
    symbols: [
      'BTCUSDT',
      'ETHUSDT',
      'BNBUSDT',
      'XRPUSDT',
      'ADAUSDT',
      'SOLUSDT',
      'DOGEUSDT',
      'LINKUSDT',
      'LTCUSDT',
      'AVAXUSDT',
    ],
    exchanges: ['binance', 'mexc'],
  },
  'ten-year': {
    symbols: ['BTCUSD', 'ETHUSD'],
    exchanges: ['coinbase'],
    start: '2016-12-01',
  },
}
