/**
 * Response shapes of the read-only /api/backtests and /api/bots routes (apps/server
 * backtest-routes.ts / bot-routes.ts). They mirror the contracts in @alertrade/backtest
 * (packages/backtest/src/types.ts and src/paper/types.ts), restated here so the web bundle
 * doesn't depend on the Node-only backtest package.
 */

export type Side = 'long' | 'short'

/** The strategy's latest `pnpm backtest validate` verdict, as listed next to each run. */
export interface RunValidationBrief {
  /** e.g. 'FAIL', 'PASS-IS (next: OOS)'. */
  verdict: string
  stage: string | null
  folder: string
  startedAt: string | null
  /** Whether the validation used this run's parameters (null: not recorded). */
  paramsMatch: boolean | null
}

export interface ValidationGate {
  id: string
  name: string
  /** 'pass' | 'fail' | 'not-testable' | 'info' */
  status: string
  threshold: string
  notes: string[]
  measured: Record<string, unknown>
}

export interface ValidationMatch {
  params: boolean | null
  exchange: boolean | null
  interval: boolean | null
  symbols: boolean | null
  window: boolean | null
}

/** Strategy-level validation (it runs its own backtests): compare `matchesRun` before trusting it. */
export interface StrategyValidation {
  folder: string
  stage: string | null
  verdict: string
  verdictReasons: string[]
  gates: ValidationGate[]
  startedAt: string | null
  forced: boolean
  unsealed: boolean
  spec: {
    exchange: string | null
    symbols: string[]
    interval: string | null
    window: { start: string; end: string } | null
    params: Record<string, unknown> | null
  }
  matchesRun: ValidationMatch
}

export interface RunSummary {
  strategyId: string
  runId: string
  exchange: string
  symbols: string[]
  interval: string
  start: string
  end: string
  trades: number
  expectancyR: number
  expectancyCI95: [number, number]
  totalR: number
  maxDrawdownPct: number
  maxDrawdownR: number
  profitFactorR: number
  winRate: number
  startedAt: string
  /** null: the strategy has never been validated. */
  validation: RunValidationBrief | null
}

export interface RunListResponse {
  runs: RunSummary[]
  unreadable: Array<{ strategyId: string; runId: string; error: string }>
}

export interface Trade {
  id: string
  strategyId: string
  symbol: string
  side: Side
  tag?: string
  signalTime: number
  entryTime: number
  entryPrice: number
  qty: number
  initialStop: number
  target?: number
  exitTime: number
  exitPrice: number
  exitReason: string
  riskPerUnit: number
  grossPnl: number
  fees: number
  netPnl: number
  rMultiple: number
  barsHeld: number
  maeR: number
  mfeR: number
}

export interface BlockedSignal {
  time: number
  symbol: string
  side: Side
  reason: string
  tag?: string
}

export interface EquityPoint {
  time: number
  equity: number
}

export interface BreakdownRow {
  trades: number
  totalR: number
  expectancyR: number
  winRate: number
}

export interface Metrics {
  trades: number
  wins: number
  losses: number
  winRate: number
  avgWinR: number
  avgLossR: number
  payoffRatio: number
  expectancyR: number
  expectancyCI95: [number, number]
  profitFactorR: number
  totalR: number
  netPnl: number
  returnPct: number
  maxDrawdownPct: number
  maxDrawdownR: number
  longestLosingStreak: number
  worst20TradeR: number
  sharpe: number
  sortino: number
  exposure: number
  avgBarsHeld: number
  byYear: Array<BreakdownRow & { year: number }>
  bySymbol: Array<BreakdownRow & { symbol: string }>
  bySide: Array<BreakdownRow & { side: Side }>
}

export interface DataQualityReport {
  exchange: string
  symbol: string
  interval: string
  firstOpenTime: number
  lastOpenTime: number
  bars: number
  missingBars: number
  gaps: Array<[number, number, number]>
  duplicates: number
  outOfOrder: number
  zeroVolumeBars: number
  ok: boolean
  problems: string[]
}

export interface CostModel {
  takerFeePct: number
  makerFeePct: number
  slippageBps: number
  stopSlippageBps: number
}

export interface RiskConfig {
  initialEquity: number
  riskPct: number
  compounding: boolean
  maxConcurrentPositions: number
  maxLossesPerDay: number
  cooldownBarsAfterLoss: number
  allowShorts: boolean
  maxNotionalPct: number
}

export interface EngineConfig {
  costs: CostModel
  risk: RiskConfig
}

export type Params = Record<string, number | string | boolean>

export interface RunSpec {
  strategyId: string
  params: Params
  exchange: string
  symbols: string[]
  interval: string
  start: string
  end: string
  config: EngineConfig
}

export interface RunResult {
  spec: RunSpec
  trades: Trade[]
  blocked: BlockedSignal[]
  equity: EquityPoint[]
  metrics: Metrics
  dataQuality: DataQualityReport[]
  dataHash: string
  startedAt: string
  durationMs: number
}

export interface RunDetailResponse {
  strategyId: string
  runId: string
  /** `equity` may be downsampled and `blocked` cut: see the sampling fields. */
  result: RunResult
  report: string | null
  reportTruncated: boolean
  equitySampling: {
    downsampled: boolean
    method: string
    originalPoints: number
    returnedPoints: number
    note: string | null
  }
  blockedSampling: {
    truncated: boolean
    total: number
    returned: number
    byReason: Record<string, number>
  }
  /** The strategy's latest validation, or null when it has never been validated. */
  validation: StrategyValidation | null
}

// ---------------------------------------------------------------------------
// Paper bots (PAPER trading: simulated fills, no real orders)
// ---------------------------------------------------------------------------

export interface BotEquity {
  initial: number
  realized: number
  current: number
  unrealizedPnl: number
  returnPct: number
}

export interface OpenPosition {
  symbol: string
  side: Side
  entryTime: number
  entryPrice: number
  qty: number
  initialStop: number
  stop: number
  target?: number
  barsHeld: number
  tag?: string
  riskPerUnit: number
  lastClose: number
  unrealizedPnl: number
  stopSource: string
  closeAtNextOpen: boolean
}

export interface PendingOrder {
  symbol: string
  side: Side
  type: string
  price?: number
  stop: number
  target?: number
  signalTime: number
  barsLeft: number
  tag?: string
}

export interface BotCounts {
  cycles: number
  barsProcessed: number
  catchUpBars: number
  dataGaps: number
  errors: number
  trades: number
  wins: number
  losses: number
  blocked: number
  blockedByReason: Record<string, number>
  events: number
}

export interface BotStatus {
  botId: string
  paperOnly: true
  fillModel: string
  strategyId: string
  strategyName: string
  params: Params
  exchange: string
  interval: string
  symbols: string[]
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
  openPositions: OpenPosition[]
  pendingOrders: PendingOrder[]
  counts: BotCounts
  metrics: Metrics
  lastError: { at: string; message: string } | null
  /** running, and the recorded pid is alive on the API server's host. */
  processAlive: boolean
}

export interface BotConfig {
  version: number
  botId: string
  paperOnly: true
  strategyId: string
  strategyName: string
  interval: string
  htfIntervals: string[]
  warmupBars: number
  params: Params
  symbols: string[]
  exchange: string
  engine: EngineConfig
  windowBars: number
  historyBars: number
  createdAt: string
  tradeStart: number
  fillModel: string
}

export interface PaperBotSummary {
  botId: string
  strategyId: string | null
  strategyName: string | null
  exchange: string | null
  interval: string | null
  symbols: string[]
  createdAt: string | null
  processAlive: boolean
  status: BotStatus | null
  error: string | null
}

export interface BotEvent {
  seq: number
  at: string
  type: string
  catchUp: boolean
  message: string
  symbol?: string
  barTime?: number
  data?: Record<string, unknown>
}

interface PaperEnvelope {
  paperOnly: true
  notice: string
}

export interface BotListResponse extends PaperEnvelope {
  bots: PaperBotSummary[]
}

export interface BotDetailResponse extends PaperEnvelope {
  botId: string
  config: BotConfig
  status: BotStatus | null
  statusError: string | null
  closedTrades: Trade[]
  closedTradesTotal: number
  closedTradesError: string | null
}

export interface BotEventsResponse extends PaperEnvelope {
  botId: string
  limit: number
  events: BotEvent[]
}
