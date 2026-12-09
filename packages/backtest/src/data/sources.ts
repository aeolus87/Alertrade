import type { Exchange } from '../types.js'
import { createBinanceSource } from './binance.js'
import { createCoinbaseSource } from './coinbase.js'
import { createMexcSource } from './mexc.js'
import type { CandleSource, SourceOptions } from './source.js'

export const EXCHANGES: readonly Exchange[] = ['binance', 'coinbase', 'mexc']

export function parseExchange(value: string): Exchange {
  const trimmed = value.trim().toLowerCase()
  if (!(EXCHANGES as readonly string[]).includes(trimmed)) {
    throw new Error(`Unknown exchange '${value}' (expected one of ${EXCHANGES.join(', ')})`)
  }
  return trimmed as Exchange
}

export function createSource(exchange: Exchange, options: SourceOptions = {}): CandleSource {
  switch (exchange) {
    case 'binance':
      return createBinanceSource(options)
    case 'coinbase':
      return createCoinbaseSource(options)
    case 'mexc':
      return createMexcSource(options)
  }
}
