import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CONFIDENCE_CACHE_TTL_MS,
  type Candle,
  type ConfidenceBreakdown,
  type ExchangeId,
  type FvgAnalysis,
  type LiquidityLevel,
  type MarketAlert,
  type MarketStructure,
  type OrderBlock,
  type SetupTag,
  type StructureEvent,
} from '@alertrade/core'
import { CHART_LIMITS, type ChartInterval } from '@/components/market-chart/chart-intervals'
import { axiosInstance } from '@/utils/axios.instance'
import { MARKET_STRUCTURE } from '@/utils/api.routes'
import { usePageVisible } from '@/hooks/use-page-visible'

export type Ticker24h = {
  symbol: string
  lastPrice: number
  priceChangePercent: number
  highPrice: number
  lowPrice: number
}

export type NewsRisk = {
  level: 'none' | 'elevated' | 'high'
  available: boolean
  nextHighImpact: { title: string; country: string; time: number } | null
}

export type MarketStructureResponse = {
  exchange: ExchangeId
  symbol: string
  interval: string
  lastPrice: number
  confidence: number
  confidenceLevel: 'high' | 'medium' | 'low'
  confidenceBreakdown: ConfidenceBreakdown
  confidenceUpdatedAt: string
  ticker: Ticker24h
  structure: MarketStructure
  fvgs: FvgAnalysis
  structureEvents: StructureEvent[]
  liquidityLevels: LiquidityLevel[]
  orderBlocks: OrderBlock[]
  alerts: MarketAlert[]
  setups: SetupTag[]
  newsRisk?: NewsRisk
  entryScore?: number
  candles: Candle[]
}

const POLL_MS = CONFIDENCE_CACHE_TTL_MS

const structureCache = new Map<string, { at: number; data: MarketStructureResponse }>()
const inflight = new Map<string, Promise<MarketStructureResponse>>()

function structureKey(symbol: string, interval: ChartInterval): string {
  return `${symbol}:${interval}`
}

export function useMarketStructure(symbol: string, interval: ChartInterval = '1h') {
  const [data, setData] = useState<MarketStructureResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const visible = usePageVisible()
  const wasHidden = useRef(false)
  const key = structureKey(symbol, interval)

  const fetchStructure = useCallback(
    async (options?: { force?: boolean; background?: boolean }) => {
      const force = options?.force ?? false
      const background = options?.background ?? false

      const cached = structureCache.get(key)
      if (!force && cached && Date.now() - cached.at < POLL_MS) {
        setData(cached.data)
        setLoading(false)
        return
      }

      let request = inflight.get(key)
      if (!request) {
        request = axiosInstance
          .get<MarketStructureResponse>(MARKET_STRUCTURE(symbol), {
            params: { interval, limit: CHART_LIMITS[interval] },
          })
          .then((res) => res.data)
          .finally(() => {
            if (inflight.get(key) === request) inflight.delete(key)
          })
        inflight.set(key, request)
      }

      if (!background) setLoading(true)

      try {
        setError(null)
        const payload = await request
        structureCache.set(key, { at: Date.now(), data: payload })
        setData(payload)
      } catch {
        setError('Failed to load market data. Check that the API server is running.')
      } finally {
        setLoading(false)
      }
    },
    [key, symbol, interval],
  )

  useEffect(() => {
    setLoading(true)
    setData(null)
    void fetchStructure()
  }, [fetchStructure])

  useEffect(() => {
    if (!visible) {
      wasHidden.current = true
      return
    }
    if (wasHidden.current) {
      wasHidden.current = false
      void fetchStructure({ background: true })
    }
  }, [visible, fetchStructure])

  useEffect(() => {
    if (!visible) return
    const id = setInterval(() => void fetchStructure({ background: true }), POLL_MS)
    return () => clearInterval(id)
  }, [fetchStructure, visible])

  const refresh = useCallback(() => fetchStructure({ force: true }), [fetchStructure])

  return { data, loading, error, refresh }
}
