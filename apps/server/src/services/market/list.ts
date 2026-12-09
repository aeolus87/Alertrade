import {
  DEFAULT_EXCHANGE,
  marketMatchesSearch,
  matchesSetupFilter,
  computeEntryScore,
  type MarketListItem,
  type MarketListQuery,
  type MarketListResponse,
  type MarketTickerItem,
} from '@alertrade/core'
import { fetchMarketTickers } from '../../exchanges/mexc/client.js'
import { fetchListMarketScore, fetchMtfMarketScore } from './scoring.js'

const SCORE_BATCH_SIZE = 3
const SCORE_BATCH_DELAY_MS = 250
const MAX_SCORE_SCAN = 100

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function enrichListItem(
  item: Omit<MarketListItem, 'entryScore'> & Partial<Pick<MarketListItem, 'entryScore'>>,
): MarketListItem {
  return {
    ...item,
    entryScore: item.entryScore ?? computeEntryScore(item.confidence, item.setups, item.trend),
  }
}

async function scoreTickerFresh(
  ticker: MarketTickerItem,
  fullScoring: boolean,
): Promise<MarketListItem> {
  const { symbol } = ticker
  try {
    if (fullScoring) {
      const score = await fetchMtfMarketScore(symbol)
      return enrichListItem({
        ...ticker,
        confidence: score.confidence,
        confidenceLevel: score.confidenceLevel,
        confidenceUpdatedAt: score.confidenceUpdatedAt,
        trend: score.structure.trend['1d'],
        setups: score.setups,
        entryScore: score.entryScore,
      })
    }
    const score = await fetchListMarketScore(symbol)
    return enrichListItem({
      ...ticker,
      confidence: score.confidence,
      confidenceLevel: score.confidenceLevel,
      confidenceUpdatedAt: score.confidenceUpdatedAt,
      trend: score.trend,
      setups: score.setups,
    })
  } catch {
    return enrichListItem({
      ...ticker,
      confidence: 0,
      confidenceLevel: 'low',
      confidenceUpdatedAt: new Date().toISOString(),
      trend: 'ranging',
      setups: [],
    })
  }
}

async function scoreBatch(
  tickers: MarketTickerItem[],
  fullScoring: boolean,
): Promise<MarketListItem[]> {
  const results: MarketListItem[] = []
  for (let i = 0; i < tickers.length; i += SCORE_BATCH_SIZE) {
    if (i > 0) {
      await sleep(SCORE_BATCH_DELAY_MS)
    }
    const batch = tickers.slice(i, i + SCORE_BATCH_SIZE)
    const batchScored = await Promise.all(batch.map((t) => scoreTickerFresh(t, fullScoring)))
    results.push(...batchScored)
  }
  return results
}

function filterTickers(tickers: MarketTickerItem[], query: MarketListQuery): MarketTickerItem[] {
  const q = query.search?.trim().toLowerCase() ?? ''
  let list = tickers

  if (q) {
    list = list.filter((t) => marketMatchesSearch(t.symbol, t.baseAsset, q))
  }

  if (query.filter === 'gainers') {
    list = list.filter((t) => t.priceChangePercent > 0)
  } else if (query.filter === 'losers') {
    list = list.filter((t) => t.priceChangePercent < 0)
  }

  return list
}

function sortTickers(
  tickers: MarketTickerItem[],
  sort: MarketListQuery['sort'],
): MarketTickerItem[] {
  const sorted = [...tickers]
  if (sort === 'name') {
    sorted.sort((a, b) => a.baseAsset.localeCompare(b.baseAsset))
  } else if (sort === 'change') {
    sorted.sort((a, b) => b.priceChangePercent - a.priceChangePercent)
  } else {
    sorted.sort((a, b) => b.quoteVolume - a.quoteVolume)
  }
  return sorted
}

function sortScored(markets: MarketListItem[], sort: MarketListQuery['sort']): MarketListItem[] {
  const sorted = [...markets]
  if (sort === 'name') {
    sorted.sort((a, b) => a.baseAsset.localeCompare(b.baseAsset))
  } else if (sort === 'change') {
    sorted.sort((a, b) => b.priceChangePercent - a.priceChangePercent)
  } else if (sort === 'volume') {
    sorted.sort((a, b) => b.quoteVolume - a.quoteVolume)
  } else if (sort === 'entry') {
    sorted.sort((a, b) => {
      const diff = b.entryScore - a.entryScore
      if (diff !== 0) return diff
      return b.confidence - a.confidence
    })
  } else {
    sorted.sort((a, b) => b.confidence - a.confidence)
  }
  return sorted
}

function applyConfidenceFilter(
  markets: MarketListItem[],
  confidence: MarketListQuery['confidence'],
): MarketListItem[] {
  if (!confidence || confidence === 'all') return markets
  return markets.filter((m) => m.confidenceLevel === confidence)
}

function applySetupFilter(markets: MarketListItem[], query: MarketListQuery): MarketListItem[] {
  if (!query.setup?.length) return markets
  const mode = query.setupMode ?? 'or'
  return markets.filter((m) =>
    matchesSetupFilter(
      m.setups.map((s) => s.type),
      query.setup!,
      mode,
    ),
  )
}

function paginate<T>(
  items: T[],
  page: number,
  limit: number,
): { items: T[]; total: number; totalPages: number } {
  const total = items.length
  const totalPages = Math.max(1, Math.ceil(total / limit))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const start = (safePage - 1) * limit
  return {
    items: items.slice(start, start + limit),
    total,
    totalPages,
  }
}

function needsFullScoring(query: MarketListQuery): boolean {
  return (
    query.sort === 'confidence' ||
    query.sort === 'entry' ||
    (query.confidence !== undefined && query.confidence !== 'all') ||
    (query.setup !== undefined && query.setup.length > 0)
  )
}

export async function fetchMarketListPage(query: MarketListQuery): Promise<MarketListResponse> {
  const page = Math.max(1, query.page)
  const limit = Math.min(100, Math.max(1, query.limit))
  const sort = query.sort ?? 'volume'
  const fullScoring = needsFullScoring(query)

  const tickersResult = await fetchMarketTickers()
  const tickers = tickersResult.data
  const filtered = filterTickers(tickers, query)

  let markets: MarketListItem[]

  if (fullScoring) {
    const toScore = filtered.slice(0, MAX_SCORE_SCAN)
    markets = await scoreBatch(toScore, true)
    markets = applyConfidenceFilter(markets, query.confidence)
    markets = applySetupFilter(markets, query)
    markets = sortScored(markets, sort)
  } else {
    const sorted = sortTickers(filtered, sort)
    const { items: pageTickers, total, totalPages } = paginate(sorted, page, limit)
    markets = await scoreBatch(pageTickers, false)

    return {
      markets,
      meta: {
        page: Math.min(page, totalPages),
        limit,
        total,
        totalPages,
        exchange: DEFAULT_EXCHANGE,
        updatedAt: new Date().toISOString(),
        stale: tickersResult.stale || undefined,
      },
    }
  }

  const { items, total, totalPages } = paginate(markets, page, limit)

  return {
    markets: items,
    meta: {
      page: Math.min(page, totalPages),
      limit,
      total,
      totalPages,
      exchange: DEFAULT_EXCHANGE,
      updatedAt: new Date().toISOString(),
      stale: tickersResult.stale || undefined,
    },
  }
}

export function marketsToCsv(markets: MarketListItem[]): string {
  const header =
    'exchange,symbol,baseAsset,lastPrice,priceChangePercent,quoteVolume,confidence,confidenceLevel,entryScore,trend,setups'
  const rows = markets.map((m) =>
    [
      m.exchange,
      m.symbol,
      m.baseAsset,
      m.lastPrice,
      m.priceChangePercent,
      m.quoteVolume,
      m.confidence,
      m.confidenceLevel,
      m.entryScore,
      m.trend,
      m.setups.map((s) => s.type).join('|'),
    ].join(','),
  )
  return [header, ...rows].join('\n')
}
