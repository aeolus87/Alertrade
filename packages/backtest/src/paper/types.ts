/**
 * Contracts of the paper-trading bot.
 *
 * PAPER MONEY ONLY: this module simulates fills with the backtest `Simulator`; it has no code that
 * places, routes or signs real exchange orders, and it only ever calls public market-data endpoints.
 */
import type { CandleSource } from '../data/source.js'
import type { SimPendingOrderInfo, SimPositionInfo, SimulatorState } from '../engine/simulator.js'
import type {
  CostModel,
  EngineConfig,
  Exchange,
  Interval,
  Metrics,
  Params,
  RiskConfig,
  Strategy,
} from '../types.js'

/** How paper fills are produced. Stored in config.json and status.json so readers can't miss it. */
export const PAPER_FILL_MODEL =
  'Bar-based, identical to the backtest: orders created at a bar close fill on the NEXT bar ' +
  '(market = next open; stop/limit entries, protective stops and targets from the bar high/low, ' +
  'stop assumed first when both are in range), with fees and slippage from the engine config. ' +
  'Not tick-based: real spreads, order-book depth, partial fills and latency are not modelled.'

export interface EngineConfigOverrides {
  costs?: Partial<CostModel>
  risk?: Partial<RiskConfig>
}

/** data/paper/<botId>/config.json */
export interface BotConfig {
  version: 1
  botId: string
  /** Always true: fills are simulated with paper money; there is no order-placement code. */
  paperOnly: true
  strategyId: string
  strategyName: string
  interval: Interval
  htfIntervals: Interval[]
  warmupBars: number
  /** Resolved parameters (strategy defaults merged with overrides) the bot trades with. */
  params: Params
  /** Canonical symbols, code-unit sorted (each timestamp is fed in the engine's slot order). */
  symbols: string[]
  exchange: Exchange
  /**
   * Engine config the simulator runs with, including risk.slotOrder / slotSeed (new bots:
   * 'random', seed 1; bots created before the field existed are pinned to 'symbol' on resume).
   */
  engine: EngineConfig
  /** Rolling window length kept per series (bars). */
  windowBars: number
  /** Closed bars fetched to seed an empty series (warm-up history). */
  historyBars: number
  createdAt: string
  /** openTime of the first base bar allowed to produce a signal; earlier bars are warm-up only. */
  tradeStart: number
  fillModel: string
}

/** Committed rolling-window range of one series (the window file may hold extra bars around it). */
export interface BotSeriesRange {
  symbol: string
  interval: Interval
  first: number | null
  last: number | null
  bars: number
}

export interface BotCounters {
  cycles: number
  /** Base bars fed to the simulator (all symbols). */
  barsProcessed: number
  /** Of those, bars replayed after downtime. */
  catchUpBars: number
  dataGaps: number
  errors: number
}

/** data/paper/<botId>/state.json */
export interface BotState {
  version: 1
  botId: string
  updatedAt: string
  /** openTime of the last base timestamp fed to the simulator (all symbols), or null before the first. */
  lastProcessedTime: number | null
  /** openTime of the last base bar fed, per symbol. */
  lastBar: Record<string, number>
  /** Committed window range per symbol/interval (base and HTF). */
  series: BotSeriesRange[]
  /** Last event sequence number committed, and the byte length of events.jsonl at that commit. */
  eventSeq: number
  eventsBytes: number
  counters: BotCounters
  lastError: { at: string; message: string } | null
  sim: SimulatorState
}

export type BotEventType =
  | 'start'
  | 'stop'
  | 'warmup'
  | 'catch-up'
  | 'order-placed'
  | 'order-filled'
  | 'position-exited'
  | 'signal-blocked'
  | 'stop-moved'
  | 'exit-requested'
  | 'data-gap'
  | 'config-changed'
  | 'error'

/** One line of data/paper/<botId>/events.jsonl. */
export interface BotEvent {
  seq: number
  /** Wall-clock time the event was recorded (ISO, UTC). */
  at: string
  type: BotEventType
  /** True for events produced while replaying bars missed during downtime. */
  catchUp: boolean
  message: string
  symbol?: string
  /** openTime of the base bar being processed when the event happened. */
  barTime?: number
  data?: Record<string, unknown>
}

export interface BotEquity {
  initial: number
  /** initialEquity + closed-trade net P&L. */
  realized: number
  /** realized + open positions marked at their last close (after entry fees). */
  current: number
  unrealizedPnl: number
  returnPct: number
}

/** data/paper/<botId>/status.json */
export interface BotStatus {
  botId: string
  paperOnly: true
  fillModel: string
  strategyId: string
  strategyName: string
  params: Params
  exchange: Exchange
  interval: Interval
  symbols: string[]
  /** A process is driving the bot (set false on a graceful stop). */
  running: boolean
  mode: 'loop' | 'once' | null
  pid: number | null
  heartbeatAt: string
  startedAt: string | null
  createdAt: string
  tradeStart: number
  lastProcessedTime: number | null
  lastBars: Array<{ symbol: string; openTime: number; close: number }>
  equity: BotEquity
  openPositions: SimPositionInfo[]
  pendingOrders: SimPendingOrderInfo[]
  counts: BotCounters & {
    trades: number
    wins: number
    losses: number
    blocked: number
    blockedByReason: Record<string, number>
    events: number
  }
  /** computeMetrics over the closed trades so far (open positions excluded). */
  metrics: Metrics
  lastError: { at: string; message: string } | null
}

/** readBotStatus result: status.json plus a liveness check of the recorded pid. */
export interface BotStatusReport extends BotStatus {
  /** running, and the recorded pid is alive on this host. */
  processAlive: boolean
}

export interface BotListEntry {
  botId: string
  strategyId: string
  exchange: Exchange
  interval: Interval
  symbols: string[]
  createdAt: string
  processAlive: boolean
  heartbeatAt: string | null
  lastProcessedTime: number | null
  equity: number | null
  trades: number
  openPositions: number
}

export interface BotRunSummary {
  botId: string
  mode: 'loop' | 'once'
  /** The bot was created by this run (config.json did not exist). */
  created: boolean
  cycles: number
  barsProcessed: number
  catchUpBars: number
  errors: number
  stoppedBy: 'signal' | 'abort' | 'once-complete'
}

/** Injected dependencies (all optional; tests pass fakes to run fast and offline). */
export interface BotRuntimeOptions {
  /** Root data dir (resolveDataDir); bots live in <dataDir>/paper/<botId>. */
  dataDir?: string
  /** Candle source; default createSource(config.exchange). */
  source?: CandleSource
  /** Clock (ms since epoch); default Date.now. */
  now?: () => number
  /** Abortable sleep; resolves early (never rejects) when the signal aborts. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  /** Strategy lookup by id; default: the registry (getStrategy). */
  resolveStrategy?: (id: string) => Strategy
  /** Human-readable progress lines (CLI); default: silent. */
  log?: (line: string) => void
}

/**
 * What the bot trades. Required when creating a bot; when the bot already exists every field given
 * is compared against config.json and a difference is refused unless `forceConfig` is set.
 */
export interface BotSpecOptions {
  strategyId?: string
  /** A strategy object instead of a registry id (tests, custom strategies). */
  strategy?: Strategy
  params?: Params
  symbols?: string[]
  exchange?: Exchange
  /** Merged over the paper defaults (MEXC spot) at creation. */
  config?: EngineConfigOverrides
  windowBars?: number
  historyBars?: number
  /** Apply a changed spec to an existing bot instead of refusing. */
  forceConfig?: boolean
  /**
   * Creation only: start trading this many bars in the past, so the first poll replays them as
   * catch-up (flagged `catchUp`). Meant for smoke tests on live data.
   */
  backdateBars?: number
}

export interface BotTuningOptions {
  /** Poll this long after each base-bar close (default 15 s). */
  pollDelayMs?: number
  /** Re-fetches when a series is missing its newest closed bar (default 3, every 5 s). */
  lagRetries?: number
  lagRetryMs?: number
  /** Loop error backoff: base delay, doubled per consecutive error, capped (5 s .. 5 min). */
  errorBackoffMs?: number
  maxErrorBackoffMs?: number
  /** status.json heartbeat period while sleeping (default 60 s). */
  heartbeatMs?: number
  /** While catching up, commit state every this many timestamps (default 100). */
  catchUpPersistEvery?: number
}

export interface StartBotOptions extends BotRuntimeOptions, BotSpecOptions, BotTuningOptions {
  botId: string
  /** Stops the loop (graceful: state persisted, 'stop' logged). */
  signal?: AbortSignal
  /** Install SIGINT/SIGTERM handlers that stop the loop gracefully (CLI). Default false. */
  handleSignals?: boolean
}
