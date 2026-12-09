// Paper-trading bot: runs strategies on live closed candles with PAPER MONEY ONLY (no real orders).
// Fills are bar-based and identical to the backtest (next bar's open, stop/target on bar ranges).
export {
  startBot,
  runBotOnce,
  readBotStatus,
  readBotEvents,
  readBotConfig,
  listBots,
  resetBot,
  nextPollTime,
} from './run.js'
export {
  PaperBot,
  BotConfigMismatchError,
  abortableSleep,
  resolveBotStrategy,
  type ConfigChange,
  type CycleReport,
} from './bot.js'
export {
  PAPER_DEFAULT_COSTS,
  PAPER_DEFAULT_RISK,
  PAPER_TUNING,
  paperEngineConfig,
  defaultWindowBars,
  defaultHistoryBars,
} from './defaults.js'
export { botPaths, paperRoot, validateBotId, ARCHIVE_DIR, type BotPaths } from './store.js'
export { PAPER_SMOKE_ID } from './smoke-strategy.js'
export {
  PAPER_FILL_MODEL,
  type BotConfig,
  type BotCounters,
  type BotEquity,
  type BotEvent,
  type BotEventType,
  type BotListEntry,
  type BotRunSummary,
  type BotRuntimeOptions,
  type BotSeriesRange,
  type BotSpecOptions,
  type BotState,
  type BotStatus,
  type BotStatusReport,
  type BotTuningOptions,
  type EngineConfigOverrides,
  type StartBotOptions,
} from './types.js'
