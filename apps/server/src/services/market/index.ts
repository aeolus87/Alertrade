export { fetchMarketListPage, marketsToCsv } from './list.js'
export { fetchMarketStructure, type StructureResult } from './structure.js'
export { fetchMtfMarketScore, type MtfMarketScore } from './scoring.js'
export {
  clearMarketCache,
  fetchKlines,
  fetchTicker,
  isValidSymbol,
  MEXC_BASE,
  type MexcCachedResult,
  type Ticker24h,
} from '../../exchanges/mexc/client.js'
export { clearScoringCache } from './scoring.js'

import { clearMarketCache } from '../../exchanges/mexc/client.js'
import { clearScoringCache } from './scoring.js'
import { clearNewsCache } from '../news/index.js'

/** Clears REST + scoring caches (tests). */
export function resetMarketCachesForTests(): void {
  clearMarketCache()
  clearScoringCache()
  clearNewsCache()
}
