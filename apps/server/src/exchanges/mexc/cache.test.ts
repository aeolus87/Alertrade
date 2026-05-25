import { describe, it, expect, beforeEach } from 'vitest'
import {
  mexcCircuitIsOpen,
  mexcCircuitRecordHttpFailure,
  mexcCircuitRecordSuccess,
  resetMexcCircuitBreaker,
} from './circuit-breaker.js'
import { clearMexcCache, mexcCachedFetch } from './cache.js'

describe('mexc circuit breaker', () => {
  beforeEach(() => {
    resetMexcCircuitBreaker()
    clearMexcCache()
  })

  it('opens after repeated 403 responses', () => {
    expect(mexcCircuitIsOpen()).toBe(false)
    mexcCircuitRecordHttpFailure(403)
    mexcCircuitRecordHttpFailure(403)
    expect(mexcCircuitIsOpen()).toBe(false)
    mexcCircuitRecordHttpFailure(403)
    expect(mexcCircuitIsOpen()).toBe(true)
  })

  it('resets on success', () => {
    mexcCircuitRecordHttpFailure(429)
    mexcCircuitRecordHttpFailure(429)
    mexcCircuitRecordHttpFailure(429)
    expect(mexcCircuitIsOpen()).toBe(true)
    mexcCircuitRecordSuccess()
    expect(mexcCircuitIsOpen()).toBe(false)
  })
})

describe('mexc cache coalescing', () => {
  beforeEach(() => {
    clearMexcCache()
    resetMexcCircuitBreaker()
  })

  it('deduplicates in-flight requests for the same key', async () => {
    let calls = 0
    const fetcher = async () => {
      calls++
      await new Promise((r) => setTimeout(r, 20))
      return { ok: true }
    }

    const [a, b] = await Promise.all([
      mexcCachedFetch('test:key', fetcher),
      mexcCachedFetch('test:key', fetcher),
    ])

    expect(a).toEqual({ ok: true })
    expect(b).toEqual({ ok: true })
    expect(calls).toBe(1)
  })
})
