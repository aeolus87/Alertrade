import { describe, expect, it } from 'vitest'
import { fakeFetch, type FakeResponse } from './fake-exchange.js'
import { HttpClient, HttpError, parseRetryAfter } from './http.js'

function fakeClock() {
  let now = 1_000_000
  const sleeps: number[] = []
  return {
    sleeps,
    now: () => now,
    sleep: async (ms: number) => {
      sleeps.push(ms)
      now += ms
    },
  }
}

describe('HttpClient', () => {
  it('retries 429, 5xx and network errors with exponential backoff, then returns the JSON', async () => {
    const clock = fakeClock()
    const script: Array<FakeResponse | Error> = [
      { status: 429, body: { msg: 'slow down' } },
      { status: 503, body: { msg: 'unavailable' } },
      new TypeError('fetch failed'),
      { body: [[1, 2]] },
    ]
    const fake = fakeFetch((_url, call) => {
      const step = script[call - 1]
      if (step instanceof Error) throw step
      return step
    })
    const http = new HttpClient({
      name: 'test',
      fetch: fake.fetch,
      sleep: clock.sleep,
      now: clock.now,
    })

    await expect(http.getJson('https://example.test/klines')).resolves.toEqual([[1, 2]])
    expect(clock.sleeps).toEqual([500, 1000, 2000])
    expect(http.requests).toBe(4)
    expect(http.retries).toBe(3)
    expect(fake.userAgents[0]).toBe('alertrade-backtest')
  })

  it('waits at least as long as Retry-After asks', async () => {
    const clock = fakeClock()
    const fake = fakeFetch((_url, call) =>
      call === 1
        ? { status: 429, body: {}, headers: { 'Retry-After': '3' } }
        : { body: { ok: true } },
    )
    const http = new HttpClient({
      name: 'test',
      fetch: fake.fetch,
      sleep: clock.sleep,
      now: clock.now,
    })
    await expect(http.getJson('https://example.test/x')).resolves.toEqual({ ok: true })
    expect(clock.sleeps).toEqual([3000])
  })

  it('does not retry other 4xx and reports status and body', async () => {
    const clock = fakeClock()
    const fake = fakeFetch(() => ({ status: 400, body: { code: -1121, msg: 'Invalid symbol.' } }))
    const http = new HttpClient({
      name: 'binance',
      fetch: fake.fetch,
      sleep: clock.sleep,
      now: clock.now,
    })
    const err = await http
      .getJson('https://example.test/klines?symbol=NOPE')
      .catch((e: unknown) => e)
    expect(err).toBeInstanceOf(HttpError)
    expect((err as HttpError).status).toBe(400)
    expect((err as HttpError).message).toBe(
      'binance: HTTP 400 for https://example.test/klines?symbol=NOPE: {"code":-1121,"msg":"Invalid symbol."}',
    )
    expect(fake.urls).toHaveLength(1)
    expect(clock.sleeps).toEqual([])
  })

  it('gives up after maxRetries on a persistent 5xx', async () => {
    const clock = fakeClock()
    const fake = fakeFetch(() => ({ status: 502, body: 'bad gateway' }))
    const http = new HttpClient({
      name: 'mexc',
      fetch: fake.fetch,
      sleep: clock.sleep,
      now: clock.now,
      maxRetries: 2,
    })
    await expect(http.getJson('https://example.test/k')).rejects.toThrow(
      'mexc: HTTP 502 after 3 attempts',
    )
    expect(fake.urls).toHaveLength(3)
    expect(clock.sleeps).toEqual([500, 1000])
  })

  it('gives up after maxRetries on persistent network errors, keeping the cause', async () => {
    const clock = fakeClock()
    const fake = fakeFetch(() => {
      throw new TypeError('fetch failed', { cause: new Error('ECONNRESET') })
    })
    const http = new HttpClient({
      name: 'coinbase',
      fetch: fake.fetch,
      sleep: clock.sleep,
      now: clock.now,
      maxRetries: 1,
    })
    await expect(http.getJson('https://example.test/c')).rejects.toThrow(
      'coinbase: network error after 2 attempts for https://example.test/c: fetch failed (ECONNRESET)',
    )
  })

  it('throttles back-to-back requests to minIntervalMs', async () => {
    const clock = fakeClock()
    const fake = fakeFetch(() => ({ body: [] }))
    const http = new HttpClient({
      name: 't',
      fetch: fake.fetch,
      sleep: clock.sleep,
      now: clock.now,
      minIntervalMs: 250,
    })
    await http.getJson('https://example.test/1')
    await http.getJson('https://example.test/2')
    await http.getJson('https://example.test/3')
    expect(clock.sleeps).toEqual([250, 250])
  })

  it('rejects a non-JSON success body', async () => {
    const http = new HttpClient({
      name: 't',
      fetch: (async () => new Response('<html>oops</html>', { status: 200 })) as typeof fetch,
      sleep: async () => {},
    })
    await expect(http.getJson('https://example.test/')).rejects.toThrow(
      't: invalid JSON from https://example.test/: <html>oops</html>',
    )
  })
})

describe('parseRetryAfter', () => {
  it('reads seconds and HTTP dates', () => {
    expect(parseRetryAfter('2', 0)).toBe(2000)
    expect(parseRetryAfter('Thu, 01 Jan 1970 00:00:05 GMT', 1000)).toBe(4000)
    expect(parseRetryAfter(null, 0)).toBeNull()
    expect(parseRetryAfter('soon', 0)).toBeNull()
  })
})
