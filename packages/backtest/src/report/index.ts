// Run outputs: report.md, stdout summary, CSV exports and the results directory writer.
export { equityCsv, tradesCsv } from './csv.js'
export {
  buyAndHoldRows,
  costProfile,
  fmtCi,
  fmtNum,
  fmtPct,
  fmtR,
  fmtSignedPct,
  renderReport,
  renderSummary,
  type BuyAndHoldRow,
  type RunReportInput,
} from './markdown.js'
export {
  resolveResultsDir,
  runDirName,
  runHash,
  runTimestamp,
  writeRunOutputs,
  type WrittenRun,
} from './write.js'
export { detectRuin, ruinSentence } from './ruin.js'
