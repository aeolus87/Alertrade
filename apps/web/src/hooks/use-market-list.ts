import { useCallback, useEffect, useRef, useState } from 'react'
import axios from 'axios'
import type { MarketListMeta, MarketListQuery, MarketListItem, SetupMatchMode, SetupType } from '@alertrade/core'
import { CONFIDENCE_CACHE_TTL_MS } from '@alertrade/core'
import { axiosInstance } from '@/utils/axios.instance'
import { MARKET_LIST } from '@/utils/api.routes'
import { usePageVisible } from '@/hooks/use-page-visible'

const POLL_MS = CONFIDENCE_CACHE_TTL_MS
const ERROR_POLL_MS = POLL_MS * 2

type ListPayload = { markets: MarketListItem[]; meta: MarketListMeta }

const listCache = new Map<string, { at: number; payload: ListPayload }>()
const inflight = new Map<string, Promise<ListPayload>>()

function queryKey(query: Omit<MarketListQuery, 'exchange'>, setupKey: string, setupMode: SetupMatchMode): string {
  return JSON.stringify({
    page: query.page,
    limit: query.limit,
    search: query.search ?? '',
    filter: query.filter ?? 'all',
    confidence: query.confidence ?? 'all',
    sort: query.sort ?? 'volume',
    setup: setupKey,
    setupMode,
  })
}

function getMarketListErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const apiError =
      err.response?.data &&
      typeof err.response.data === 'object' &&
      'error' in err.response.data &&
      typeof (err.response.data as { error: unknown }).error === 'string'
        ? (err.response.data as { error: string }).error
        : null

    if (apiError) {
      if (apiError.includes('403')) {
        return `MEXC blocked: ${apiError} — try VPN or set MEXC_DEV_FALLBACK=1 on the server`
      }
      return apiError
    }

    if (!err.response) {
      return 'Cannot reach API — is the server running on port 4000?'
    }
  }

  return 'Failed to load markets'
}

export function useMarketList(query: Omit<MarketListQuery, 'exchange'>) {
  const [markets, setMarkets] = useState<MarketListItem[]>([])
  const [meta, setMeta] = useState<MarketListMeta | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const visible = usePageVisible()
  const wasHidden = useRef(false)

  const setupKey = query.setup?.join(',') ?? ''
  const setupMode: SetupMatchMode = query.setupMode ?? 'or'
  const key = queryKey(query, setupKey, setupMode)

  const fetchMarkets = useCallback(
    async (options?: { force?: boolean; background?: boolean }) => {
      const force = options?.force ?? false
      const background = options?.background ?? false

      const cached = listCache.get(key)
      if (!force && cached && Date.now() - cached.at < POLL_MS) {
        setMarkets(cached.payload.markets)
        setMeta(cached.payload.meta)
        setLoading(false)
        return
      }

      let request = inflight.get(key)
      if (!request) {
        request = axiosInstance
          .get<ListPayload>(MARKET_LIST(), {
            params: {
              ...query,
              setup: setupKey || undefined,
              setupMode: setupKey ? setupMode : undefined,
            },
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
        listCache.set(key, { at: Date.now(), payload })
        setMarkets(payload.markets)
        setMeta(payload.meta)
      } catch (err) {
        setError(getMarketListErrorMessage(err))
      } finally {
        setLoading(false)
      }
    },
    [key, query, setupKey, setupMode],
  )

  useEffect(() => {
    void fetchMarkets()
  }, [fetchMarkets])

  useEffect(() => {
    if (!visible) {
      wasHidden.current = true
      return
    }
    if (wasHidden.current) {
      wasHidden.current = false
      void fetchMarkets({ background: true })
    }
  }, [visible, fetchMarkets])

  useEffect(() => {
    if (!visible || error) return
    const id = setInterval(() => void fetchMarkets({ background: true }), POLL_MS)
    return () => clearInterval(id)
  }, [fetchMarkets, error, visible])

  useEffect(() => {
    if (!visible || !error) return
    const id = setInterval(() => void fetchMarkets({ background: true }), ERROR_POLL_MS)
    return () => clearInterval(id)
  }, [fetchMarkets, error, visible])

  const refresh = useCallback(() => fetchMarkets({ force: true }), [fetchMarkets])

  return { markets, meta, loading, error, refresh }
}

export type { SetupType, SetupMatchMode }
