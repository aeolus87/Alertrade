// Historical-data layer: exchange sources, candle store, resampling, quality checks, data hash.
export { HttpClient, HttpError, type HttpClientOptions } from './http.js'
export {
  canonicalSymbol,
  filterClosed,
  type CandlePage,
  type CandleSource,
  type FetchRequest,
  type SourceOptions,
} from './source.js'
export {
  createBinanceSource,
  parseBinanceRow,
  BINANCE_KLINES_URL,
  BINANCE_LIMIT,
} from './binance.js'
export {
  createCoinbaseSource,
  parseCoinbaseRow,
  toCoinbaseProduct,
  COINBASE_GRANULARITY,
  COINBASE_MAX_CANDLES,
  COINBASE_PRODUCTS_URL,
} from './coinbase.js'
export {
  createMexcSource,
  parseMexcRow,
  MEXC_INTERVAL,
  MEXC_KLINES_URL,
  MEXC_LIMIT,
} from './mexc.js'
export { createSource, parseExchange, EXCHANGES } from './sources.js'
export {
  canResample,
  resample,
  resampleDetailed,
  resampleSources,
  type IncompleteBucket,
  type ResampleResult,
} from './resample.js'
export { checkData, QUALITY_POLICY, type CheckDataOptions, type QualityKey } from './quality.js'
export { dataHash } from './hash.js'
export {
  findRepoRoot,
  listSeries,
  loadCandles,
  mergeCandles,
  normalizeCandles,
  readManifest,
  readStoredRows,
  resolveDataDir,
  seriesDir,
  seriesLabel,
  type LoadCandlesOptions,
  type MergeMeta,
  type SeriesKey,
  type SeriesManifest,
  type StoredSeries,
} from './store.js'
export {
  downloadSeries,
  SOURCE_LABEL,
  type DownloadEvent,
  type DownloadSeriesOptions,
  type DownloadSeriesResult,
} from './download.js'
export { BASKETS, type Basket } from './presets.js'
/** Time / interval / UTC-alignment helpers (parseTime, bucketStart, alignUp, parseInterval, …). */
export * as dataTime from './time.js'
