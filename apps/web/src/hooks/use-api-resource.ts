import { useCallback, useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { axiosInstance } from '@/utils/axios.instance'
import { usePageVisible } from '@/hooks/use-page-visible'

export interface ApiResource<T> {
  data: T | null
  /** Last request's error; `data` keeps the previous successful payload. */
  error: string | null
  notFound: boolean
  loading: boolean
  /** Time of the last successful load (ms epoch). */
  updatedAt: number | null
  refresh: () => void
}

export function apiErrorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { error?: unknown } | undefined
    if (data && typeof data.error === 'string') return data.error
    if (!err.response) return 'Cannot reach API — is the server running on port 4000?'
    return `${fallback} (HTTP ${err.response.status})`
  }
  return fallback
}

/**
 * GET `path` (relative to the API base URL) on mount and whenever it changes; with `pollMs`, also
 * re-fetch on that interval while the tab is visible (and once when it becomes visible again).
 * A null path disables the request.
 */
export function useApiResource<T>(
  path: string | null,
  options: { pollMs?: number; errorFallback?: string } = {},
): ApiResource<T> {
  const { pollMs, errorFallback = 'Request failed' } = options
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notFound, setNotFound] = useState(false)
  const [loading, setLoading] = useState(path !== null)
  const [updatedAt, setUpdatedAt] = useState<number | null>(null)
  const [tick, setTick] = useState(0)
  const visible = usePageVisible()
  const [prevPath, setPrevPath] = useState(path)

  // A new resource: drop the previous one's payload (state adjusted during render).
  if (prevPath !== path) {
    setPrevPath(path)
    setData(null)
    setError(null)
    setNotFound(false)
    setUpdatedAt(null)
    setLoading(path !== null)
  }

  useEffect(() => {
    if (path === null) return
    const controller = new AbortController()
    setLoading(true)
    axiosInstance
      .get<T>(path, { signal: controller.signal })
      .then((res) => {
        setData(res.data)
        setError(null)
        setNotFound(false)
        setUpdatedAt(Date.now())
      })
      .catch((err: unknown) => {
        if (axios.isCancel(err)) return
        setNotFound(axios.isAxiosError(err) && err.response?.status === 404)
        setError(apiErrorMessage(err, errorFallback))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [path, tick, errorFallback])

  useEffect(() => {
    if (path === null || !pollMs || !visible) return
    const id = window.setInterval(() => setTick((t) => t + 1), pollMs)
    return () => window.clearInterval(id)
  }, [path, pollMs, visible])

  // Catch up immediately when a polled tab becomes visible again.
  const wasVisible = useRef(visible)
  useEffect(() => {
    if (pollMs && visible && !wasVisible.current) setTick((t) => t + 1)
    wasVisible.current = visible
  }, [visible, pollMs])

  const refresh = useCallback(() => setTick((t) => t + 1), [])

  return { data, error, notFound, loading, updatedAt, refresh }
}
