import {
  mexcCircuitIsOpen,
  mexcCircuitRecordError,
  mexcCircuitRecordSuccess,
  MexcCircuitOpenError,
} from './circuit-breaker.js'

type CacheEntry = { data: unknown; expiresAt: number }

const cache = new Map<string, CacheEntry>()
const inflight = new Map<string, Promise<unknown>>()

export const MEXC_CACHE_TTL_MS = 600_000
export const EXCHANGE_INFO_TTL_MS = 600_000

export function getMexcCacheEntry(key: string): CacheEntry | undefined {
  return cache.get(key)
}

export function setMexcCacheEntry(key: string, data: unknown, ttl = MEXC_CACHE_TTL_MS): void {
  cache.set(key, { data, expiresAt: Date.now() + ttl })
}

export function clearMexcCache(): void {
  cache.clear()
  inflight.clear()
}

export type MexcCachedResult<T> = { data: T; stale: boolean }

export async function mexcCachedFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttl = MEXC_CACHE_TTL_MS,
): Promise<T> {
  const hit = cache.get(key)
  if (hit && hit.expiresAt > Date.now()) {
    return hit.data as T
  }

  const pending = inflight.get(key)
  if (pending) {
    return pending as Promise<T>
  }

  const task = (async (): Promise<T> => {
    if (mexcCircuitIsOpen()) {
      if (hit) return hit.data as T
      throw new MexcCircuitOpenError()
    }

    try {
      const data = await fetcher()
      cache.set(key, { data, expiresAt: Date.now() + ttl })
      mexcCircuitRecordSuccess()
      return data
    } catch (err) {
      mexcCircuitRecordError(err)
      if (hit) return hit.data as T
      throw err
    } finally {
      inflight.delete(key)
    }
  })()

  inflight.set(key, task)
  return task
}
