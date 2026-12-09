// Validation suite (BACKTEST-PLAN §3): gates, placebo, Monte Carlo, deflated Sharpe, register, sealed guard.
export * as validationConstants from './constants.js'
export {
  runValidation,
  stageWindow,
  findStagePass,
  ValidationRefusedError,
  type ValidateOptions,
} from './run-validation.js'
export {
  computeVerdict,
  crossFeedGate,
  neighbourhoodGate,
  oosGate,
  placeboGate,
  slotOrderGate,
  stage1Gate,
  type CrossFeedRow,
  type NeighbourRow,
  type SlotOrderGateInput,
} from './gates.js'
export {
  runSlotSeeds,
  sensitivitySeeds,
  slotContention,
  slotSkipReason,
  summarizeSlotRun,
  withSlotRule,
  type SlotContention,
  type SlotRunSummary,
  type SlotSeedRun,
} from './slot-sensitivity.js'
export {
  deflatedSharpe,
  deflatedSharpeOfTrades,
  expectedMaxSharpe,
  probabilisticSharpe,
  sharpeOf,
} from './dsr.js'
export {
  monteCarloReshuffle,
  pathStats,
  type McTrade,
  type MonteCarloOptions,
} from './monte-carlo.js'
export {
  floatNeighbours,
  integerNeighbours,
  perturbationPlan,
  runNeighbours,
  type Neighbour,
  type PerturbationPlan,
} from './perturb.js'
export { calibrateProbability, derivePlaceboMatch, type PlaceboMatch } from './placebo.js'
export { placeboStrategy, placeboParams, type PlaceboShape } from './placebo-strategy.js'
export {
  createPlaceboRunner,
  defaultWorkerCount,
  type PlaceboJob,
  type PlaceboRun,
  type PlaceboRunner,
} from './placebo-pool.js'
export { runCrossFeed, mapSymbol } from './cross-feed.js'
export {
  appendRows as appendRegisterRows,
  appendToRegister,
  parseRegister,
  readRegister,
  resolveRegisterPath,
  runRowsFor as registerRunRowsFor,
  type RegisterDoc,
} from './register.js'
export { UNSEALED_MARKER, VIEWED_SEALED_MARKER } from './register-rows.js'
export {
  assertUnsealAllowed,
  checkRunWindow,
  findPriorSealedLooks,
  overlapsSealed,
  recordUnsealedRun,
  SealedWindowError,
} from './sealed.js'
export { configHash, paramHash } from './hashes.js'
export {
  buildSpecDocument,
  checkPreRegistration,
  pointInTimeSpec,
  readSpecDocument,
  resolveSpecsDir,
  SPEC_UNIVERSE_WINDOW,
  specFileName,
  specMembership,
  type PointInTimeUniverseSpec,
  type SpecDocument,
} from './specs.js'
export { renderValidationMarkdown } from './markdown.js'
export { recordValidation, validationDir, writeValidationOutputs } from './output.js'
export { onlySide, scaleCosts } from './wrappers.js'
export { percentileRank as placeboPercentileRank, normCdf, normInv } from './stats.js'
