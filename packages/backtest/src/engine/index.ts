// Engine: incremental order/fill simulator, multi-symbol bar feed, batch runner, metrics.
export { Simulator } from './simulator.js'
export type {
  HtfProvider,
  SimPendingOrder,
  SimPendingOrderInfo,
  SimPosition,
  SimPositionInfo,
  SimStopSource,
  SimSymbolState,
  SimulatorOptions,
  SimulatorState,
} from './simulator.js'
export {
  compareSlots,
  describeSlotRule,
  LEGACY_SLOT_ORDER,
  orderBySlot,
  resolveSlotRule,
  slotKey,
  validateSlotFields,
} from './slot-order.js'
export type { SlotRule } from './slot-order.js'
export { BarFeed } from './feed.js'
export type { BarFeedOptions } from './feed.js'
export { runBacktest, hashRunData } from './run.js'
export type { RunBacktestOptions } from './run.js'
export { computeMetrics } from './metrics.js'
export type { MetricsOptions } from './metrics.js'
export { mulberry32 } from './prng.js'
