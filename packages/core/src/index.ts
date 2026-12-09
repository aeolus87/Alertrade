export type AppMeta = {
  name: string
  version: string
}

export const appMeta: AppMeta = {
  name: 'Alertrade',
  version: '0.1.0',
}

export type HealthResponse = {
  status: 'ok'
  timestamp: string
}

export * from './market.js'
export * from './indicators.js'
export * from './moving-averages.js'
export * from './oscillators.js'
export * from './bands.js'
export * from './heikin-ashi.js'
export * from './candle-patterns.js'
export * from './point-in-time.js'
export * from './volume.js'
export * from './falling-knife.js'
export * from './divergence.js'
export * from './fvg.js'
export * from './chart-intervals.js'
export * from './setups.js'
export * from './structure-events.js'
export * from './liquidity.js'
export * from './order-blocks.js'
export * from './ladder-sim.js'
export * from './ladder-bridge.js'
export * from './exchanges.js'
export * from './commodity-aliases.js'
export * from './mexc-ws.js'
export * from './tradingview.js'
export * from './user.js'
export * from './paper-trade.js'
