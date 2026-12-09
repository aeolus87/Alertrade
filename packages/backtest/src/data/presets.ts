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
  /**
   * binance-top30-pit members for 2026-Q4 (rebalanced 2026-10-01), frozen for the ARENA-01 forward
   * test (docs/research/FORWARD-ARENA.md). Picked before any forward bar, so it carries no
   * survivorship bias forward; it is not used for backtests (those use the point-in-time universe).
   */
  'top30-2026q4': {
    symbols: [
      'BTCUSDT',
      'ETHUSDT',
      'SOLUSDT',
      'ZECUSDT',
      'XRPUSDT',
      'BNBUSDT',
      'NEARUSDT',
      'DOGEUSDT',
      'SUIUSDT',
      'UNIUSDT',
      'REUSDT',
      'ENAUSDT',
      'ADAUSDT',
      'TRXUSDT',
      'PEPEUSDT',
      'LINKUSDT',
      'WLDUSDT',
      'PUMPUSDT',
      'AVAXUSDT',
      'TAOUSDT',
      'TRUMPUSDT',
      'XPLUSDT',
      'XLMUSDT',
      'LTCUSDT',
      'BANKUSDT',
      'ARBUSDT',
      'AAVEUSDT',
      'ONDOUSDT',
      'TUTUSDT',
      'DEXEUSDT',
    ],
    exchanges: ['binance', 'mexc'],
  },
}
