/**
 * Shared contracts for @alertrade/backtest.
 *
 * Every module (data, engine, strategies, validate, paper bot, UI) builds against these types.
 * Change them only deliberately: parallel modules depend on them.
 *
 * Timing model (the "no lookahead" contract):
 *  - A strategy is called once per CLOSED bar of its base interval.
 *  - `ctx.candles` is the full base-interval array for the symbol, but a strategy may only
 *    read indices `<= ctx.index`. This is enforced by the truncation-parity test that every
 *    strategy must pass (signals computed on data[0..t] must equal signals at t on full data).
 *  - Higher-timeframe views only ever contain HTF bars that had CLOSED by the close of
 *    the current base bar.
 *  - Orders created at the close of bar t can first fill on bar t+1.
 */
import type { Candle } from '@alertrade/core'

export type { Candle }

export type Interval = '5m' | '15m' | '1h' | '4h' | '1d' | '1w'

export const INTERVAL_MS: Record<Interval, number> = {
  '5m': 5 * 60_000,
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
  '4h': 4 * 60 * 60_000,
  '1d': 24 * 60 * 60_000,
  '1w': 7 * 24 * 60 * 60_000,
}

/** Data sources. Symbols are canonical uppercase without separators: BTCUSDT (binance, mexc), BTCUSD (coinbase). */
export type Exchange = 'binance' | 'coinbase' | 'mexc'

export type Side = 'long' | 'short'

export type ParamValue = number | string | boolean
export type Params = Record<string, ParamValue>

// ---------------------------------------------------------------------------
// Strategy interface
// ---------------------------------------------------------------------------

/** A point-in-time view of a candle series: only indices <= `index` may be read. */
export interface SeriesView {
  readonly candles: readonly Candle[]
  /** Index of the last CLOSED bar visible at this moment, or -1 if none yet. */
  readonly index: number
}

export interface OpenPositionView {
  side: Side
  entryTime: number
  entryPrice: number
  qty: number
  initialStop: number
  stop: number
  target?: number
  barsHeld: number
  tag?: string
}

export interface StrategyContext extends SeriesView {
  readonly symbol: string
  readonly interval: Interval
  /** Higher-timeframe view; throws if the interval was not declared in `strategy.htfIntervals`. */
  htf(interval: Interval): SeriesView
  /** This strategy's open position on this symbol, or null when flat. */
  readonly position: OpenPositionView | null
  readonly equity: number
  readonly params: Params
  /**
   * Per-(run, symbol) memo for expensive series (indicators). `compute` must be causal:
   * value at i may depend only on candles[0..i]. The engine may invalidate the memo when the
   * series grows (live/paper mode), so never stash state here that isn't recomputable.
   */
  memo<T>(key: string, compute: () => T): T
  /**
   * Another symbol's base-interval series in the same run (for market-wide filters such as
   * "BTC above its 200-day average"). `index` is that symbol's last bar whose openTime is
   * strictly before the current bar's openTime, so a peer bar of the same timestamp is never
   * visible, whatever the feed order. That keeps batch runs and the paper bot identical.
   * Returns null when the symbol is not in the run (or has not been seen yet) or has no earlier
   * bar. As with `candles`, read only up to `index`.
   */
  peer(symbol: string): SeriesView | null
  /**
   * The symbols a cross-sectional rule (ranking) may compare against, sorted: every symbol of the
   * run seen so far (fed or primed). In a point-in-time universe run, only the universe members at
   * this bar's close, the same time new entries are gated at. Includes `symbol` when it qualifies.
   * Read their data with `peer`.
   */
  members(): readonly string[]
}

export type EntryType = 'market' | 'stop' | 'limit'

export type TrailingRule =
  | { type: 'atr'; multiple: number; period?: number }
  | { type: 'percent'; pct: number }

export interface Signal {
  side: Side
  /** market = next bar open; stop/limit = resting order at `price`. */
  entry: EntryType
  /** Order price for stop/limit entries. Must be > 0, else the signal is blocked 'invalid-stop'. */
  price?: number
  /**
   * Protective stop. Required: every trade has a stop. Must be finite, > 0 and on the losing side
   * of the entry, else the signal is blocked 'invalid-stop'.
   */
  stop: number
  /** Must be finite, > 0 and on the winning side of the entry, else blocked 'invalid-stop'. */
  target?: number
  /** Bars a stop/limit entry order stays live (default 1). */
  expiryBars?: number
  trailing?: TrailingRule
  /** Exit at the close of the bar on which barsHeld reaches this. */
  timeStopBars?: number
  /** Setup / variant label, carried into trades. */
  tag?: string
  meta?: Record<string, number | string>
}

export type ExitInstruction =
  | { action: 'close'; reason: string }
  /** Move the stop. The engine only applies it if it TIGHTENS risk (never widens). */
  | { action: 'moveStop'; stop: number; reason?: string }

export interface Strategy {
  /** Catalog id, e.g. 'TEAM-01', 'PA-14', 'BASE-3'. */
  id: string
  name: string
  /** Catalog family, e.g. 'F2'. */
  family?: string
  /** Path of the spec this implements, relative to docs/research/, e.g. 'sources/price-action-secrets.md#pa-14'. */
  source?: string
  interval: Interval
  htfIntervals?: Interval[]
  /** Bars needed before the first signal is allowed. */
  warmupBars: number
  defaultParams: Params
  /** Sides this strategy can produce. */
  sides: Side[]
  /** Called at each closed bar while flat with no pending order. */
  onBar(ctx: StrategyContext): Signal | null
  /** Called at each closed bar while in a position. */
  manage?(ctx: StrategyContext): ExitInstruction | null
}

// ---------------------------------------------------------------------------
// Engine configuration
// ---------------------------------------------------------------------------

export interface CostModel {
  /** Percent per side, e.g. 0.1 = 0.1%. Market and stop orders pay taker. */
  takerFeePct: number
  /** Percent per side for limit orders. */
  makerFeePct: number
  /** Adverse slippage on market fills and stop ENTRIES, in basis points. */
  slippageBps: number
  /** Adverse slippage on protective stop EXITS, in basis points (usually higher). */
  stopSlippageBps: number
}

export interface RiskConfig {
  initialEquity: number
  /** Percent of equity risked per trade (1 = 1%). */
  riskPct: number
  /** false (default) = size from initialEquity, so results aren't compounding artifacts. */
  compounding: boolean
  /** Across all symbols in the run. */
  maxConcurrentPositions: number
  /** Losing trades per UTC day before new entries are blocked until the next UTC day. 0 = off. Team rule: 3. */
  maxLossesPerDay: number
  /** After a loss on a symbol, ignore new signals on that symbol for this many bars ("no revenge"). */
  cooldownBarsAfterLoss: number
  /** false = short signals are recorded as blocked (signal-only), never filled. MEXC spot = false. */
  allowShorts: boolean
  /**
   * Max TOTAL notional across all open positions (plus the new fill) as % of equity
   * (initial, or realized when compounding). 100 = no leverage (spot). A fill is shrunk to the
   * remaining headroom, or blocked as 'zero-size' when none is left.
   */
  maxNotionalPct: number
  /**
   * Order in which the symbols' bars of one time step are processed. When several symbols
   * compete in the same step for the last position slots (maxConcurrentPositions) or the
   * remaining notional headroom (maxNotionalPct), the symbol processed first wins
   * (src/engine/slot-order.ts).
   *  - 'random': a deterministic pseudo-random order per step, by hash(slotSeed, bar openTime,
   *    symbol). Every symbol is equally likely to go first. Default for new configs.
   *  - 'symbol': code-unit symbol order, the engine's rule before 2026-12-08 (the alphabetically
   *    first symbol always wins).
   * Missing = 'symbol': configs, results and paper-bot snapshots written before this field existed
   * were produced by that rule and must reproduce exactly. New configs get 'random' explicitly
   * from DEFAULT_RISK. See docs/research/ENGINE-REVISIONS.md.
   */
  slotOrder?: SlotOrder
  /** Seed of the 'random' slot order: an integer in [0, 2^32 − 1]. Missing = 1. Unused by 'symbol'. */
  slotSeed?: number
}

/** Slot allocation order within one time step (RiskConfig.slotOrder). */
export type SlotOrder = 'random' | 'symbol'

export interface EngineConfig {
  costs: CostModel
  risk: RiskConfig
}

export const DEFAULT_COSTS: CostModel = {
  takerFeePct: 0.1,
  makerFeePct: 0.1,
  slippageBps: 5,
  stopSlippageBps: 10,
}

export const DEFAULT_RISK: RiskConfig = {
  initialEquity: 10_000,
  riskPct: 1,
  compounding: false,
  maxConcurrentPositions: 5,
  maxLossesPerDay: 3,
  cooldownBarsAfterLoss: 3,
  allowShorts: true,
  maxNotionalPct: 100,
  slotOrder: 'random',
  slotSeed: 1,
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

export type ExitReason = 'stop' | 'target' | 'trail' | 'time' | 'signal' | 'end'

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
  exitReason: ExitReason
  /** |entryPrice − initialStop| per unit. */
  riskPerUnit: number
  grossPnl: number
  fees: number
  netPnl: number
  /** netPnl / (riskPerUnit × qty). */
  rMultiple: number
  barsHeld: number
  /** Max adverse / favourable excursion, in R. */
  maeR: number
  mfeR: number
}

export type BlockReason =
  | 'shorts-disabled'
  | 'daily-loss-limit'
  | 'cooldown'
  | 'max-concurrent'
  | 'invalid-stop'
  | 'zero-size'
  | 'order-expired'

export interface BlockedSignal {
  time: number
  symbol: string
  side: Side
  reason: BlockReason
  tag?: string
}

export interface EquityPoint {
  time: number
  equity: number
}

export interface Metrics {
  trades: number
  wins: number
  losses: number
  winRate: number
  avgWinR: number
  avgLossR: number
  payoffRatio: number
  /** Mean R per trade, net of costs. */
  expectancyR: number
  /** 95% bootstrap confidence interval of expectancyR. */
  expectancyCI95: [number, number]
  /** Sum of winning R / |sum of losing R|. */
  profitFactorR: number
  totalR: number
  netPnl: number
  returnPct: number
  maxDrawdownPct: number
  maxDrawdownR: number
  longestLosingStreak: number
  /** Worst sum of R over any 20 consecutive trades. */
  worst20TradeR: number
  /** Annualised, from daily equity returns. */
  sharpe: number
  sortino: number
  /** Share of time with at least one open position, 0..1. */
  exposure: number
  avgBarsHeld: number
  byYear: Array<{
    year: number
    trades: number
    totalR: number
    expectancyR: number
    winRate: number
  }>
  bySymbol: Array<{
    symbol: string
    trades: number
    totalR: number
    expectancyR: number
    winRate: number
  }>
  bySide: Array<{
    side: Side
    trades: number
    totalR: number
    expectancyR: number
    winRate: number
  }>
}

export interface DataQualityReport {
  exchange: Exchange
  symbol: string
  interval: Interval
  firstOpenTime: number
  lastOpenTime: number
  bars: number
  missingBars: number
  /** Gaps longer than one bar: [fromOpenTime, toOpenTime, missingBars]. */
  gaps: Array<[number, number, number]>
  duplicates: number
  outOfOrder: number
  zeroVolumeBars: number
  ok: boolean
  problems: string[]
}

export interface RunSpec {
  strategyId: string
  params: Params
  exchange: Exchange
  symbols: string[]
  interval: Interval
  /** Inclusive ISO date, e.g. '2019-01-01'. */
  start: string
  /** Exclusive ISO date. */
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
  /** Hash of the candle data actually used, so a run can be reproduced. */
  dataHash: string
  startedAt: string
  durationMs: number
}

// ---------------------------------------------------------------------------
// Validation (src/validate): the gate report written as validation.json
// ---------------------------------------------------------------------------

/** Fixed data split of BACKTEST-PLAN §3: in-sample, out-of-sample, sealed holdout. */
export type ValidationStage = 'is' | 'oos' | 'sealed'

/** 'info' gates are reported but never decide the verdict. */
export type GateStatus = 'pass' | 'fail' | 'not-testable' | 'info'

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

export interface GateResult {
  /** Stable id, e.g. '1-is', '2a-neighbourhood', '3-placebo'. */
  id: string
  name: string
  status: GateStatus
  /** What was measured (JSON-safe). */
  measured: Record<string, JsonValue>
  /** The pass bar, in words, e.g. '>= 200 trades; expectancy >= +0.10R'. */
  threshold: string
  notes: string[]
}

/** First point where the fixed-size (non-compounding) account reached zero equity. */
export interface RuinInfo {
  wipedOut: boolean
  /** Time (ms) of the first equity point <= 0, or null. */
  time: number | null
  /** 'YYYY-MM-DD' of `time`, or null. */
  date: string | null
  /** Lowest equity on the curve, absolute and as % of initial equity. */
  minEquity: number
  minEquityPct: number
  riskPct: number
}

export interface DistributionSummary {
  n: number
  mean: number
  sd: number
  min: number
  p5: number
  p50: number
  p95: number
  max: number
}

export interface PlaceboMatchReport {
  /** Strategy trades the placebo is calibrated to. */
  targetTrades: number
  /** Calibrated per-bar entry probability. */
  probability: number
  /** Share of placebo entries that are long (the strategy's long share). */
  longShare: number
  timeStopBars: number
  atrStop: number
  atrPeriod: number
  /** Target in R, or null when the placebo has no target (like the strategy). */
  rr: number | null
  /** Every matching choice, in words. */
  choices: string[]
}

export interface PlaceboSummary {
  runs: number
  /** First and last seed. */
  seeds: [number, number]
  workers: number
  match: PlaceboMatchReport
  calibration: Array<{ probability: number; meanTrades: number }>
  expectancyR: DistributionSummary
  trades: DistributionSummary
  medianBarsHeld: DistributionSummary
  longShare: DistributionSummary
  /** Share of runs whose trade count is within the tolerance of the strategy's. */
  withinTradeTolerance: number
  strategyExpectancyR: number
  /** % of placebo runs with lower expectancy (ties count half). */
  percentileRank: number
  durationMs: number
  msPerRun: number
}

export interface MonteCarloQuantiles {
  observed: number
  p50: number
  p95: number
  p99: number
  max: number
}

export interface MonteCarloSummary {
  runs: number
  seed: number
  trades: number
  maxDrawdownPct: MonteCarloQuantiles
  maxDrawdownR: MonteCarloQuantiles
  longestLosingStreak: MonteCarloQuantiles
  /** Share of reshuffles in which equity reached zero. */
  ruinShare: number
  thresholdPct: number
}

export interface DeflatedSharpeSummary {
  /** Return series the Sharpe ratio is measured on. */
  basis: 'per-trade R'
  /** Non-annualised Sharpe of the series. */
  sharpe: number
  observations: number
  skewness: number
  /** Pearson kurtosis (normal = 3). */
  kurtosis: number
  trials: number
  sharpeVariance: number
  sharpeVarianceSource: string
  /** SR*: expected maximum Sharpe of `trials` unskilled trials. */
  benchmarkSharpe: number
  /** P(true Sharpe > SR*), or null when not computable. */
  dsr: number | null
}

export interface TrialCount {
  /** REGISTER.md run rows for this strategy id before this run. */
  registerRows: number
  /** Robustness neighbours run by this validation. */
  neighbours: number
  current: number
  total: number
}

/** The point-in-time universe of a validation (src/universe), as recorded in validation.json. */
export interface ValidationUniverse {
  id: string
  /** Universe file (relative to the repo root when inside it) and the sha256 of its bytes. */
  file: string
  fileSha256: string
  builtAt: string
  /** dataHash over every candidate series the membership was computed from. */
  inputsDataHash: string
  rule: Record<string, JsonValue>
  exclusions: Record<string, string[]>
  /** Quarters overlapping the window. */
  quarters: Array<{ label: string; eligible: number; members: number }>
  /** Listings (segment keys) that were members in the window, and how many tickers they are. */
  listings: number
  distinctSymbols: number
  /** Loaded listings whose data ends inside the window (delisted, or halted more than 3 days). */
  endedInWindow: Array<{ key: string; lastBar: string }>
  /** How membership is applied to the backtests. */
  gate: string
}

export interface ValidationSpec {
  strategyId: string
  strategyName: string
  family: string | null
  source: string | null
  /** Resolved parameters (defaults + overrides). */
  params: Params
  overrides: Params
  paramHash: string
  configHash: string
  exchange: Exchange
  basket: string | null
  symbols: string[]
  interval: Interval
  htfIntervals: Interval[]
  /** Inclusive start, exclusive end. */
  window: { start: string; end: string }
  config: EngineConfig
  preRegistration: {
    specPath: string | null
    found: boolean
    matches: boolean
    differences: string[]
  }
  /** Set when the symbols are a point-in-time universe's members (entries gated by membership). */
  universe?: ValidationUniverse | null
}

export interface ValidationReport {
  schemaVersion: 1
  kind: 'validation'
  spec: ValidationSpec
  stage: ValidationStage
  /** 'FAIL', 'PASS-IS (next: OOS)', 'PASS-OOS (next: cross-feed/sealed)' or 'PASS-SEALED (next: portfolio)'. */
  verdict: string
  verdictReasons: string[]
  gates: GateResult[]
  /** Metrics of the stage's main backtest. */
  metrics: Metrics
  ruin: RuinInfo
  placebo: PlaceboSummary | null
  monteCarlo: MonteCarloSummary | null
  dsr: DeflatedSharpeSummary | null
  trialCount: TrialCount
  /** Data hash per run, keyed e.g. 'binance:is', 'binance:is:BTCUSDT,ETHUSDT', 'coinbase:is'. */
  dataHashes: Record<string, string>
  skipped: Array<{ exchange: Exchange; symbol: string; reason: string }>
  /** Wall-clock milliseconds per phase, plus 'total'. */
  timings: Record<string, number>
  /** True when a precondition (IS / OOS pass) was overridden with --force. */
  forced: boolean
  /** True for a sealed-holdout run (--unseal). */
  unsealed: boolean
  notes: string[]
  command: string | null
  startedAt: string
  outputDir: string | null
  registerRunId: string | null
}
