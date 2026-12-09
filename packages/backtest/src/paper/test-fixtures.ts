/**
 * Offline fakes for the paper-bot tests: a controllable clock, an in-memory candle source that
 * only serves bars closed by "now" (with hooks to omit, delay or fail), and a loop driver whose
 * sleep advances the fake clock. Not exported from the package barrel.
 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { HttpClient } from '../data/http.js'
import type { CandleSource, FetchRequest } from '../data/source.js'
import { INTERVAL_MS, type Candle, type Interval } from '../types.js'
import { startBot } from './run.js'
import type { BotRunSummary, StartBotOptions } from './types.js'

export class FakeClock {
  constructor(public t: number) {}
  now = (): number => this.t
}

export type SeriesData = Record<string, Partial<Record<Interval, readonly Candle[]>>>

export interface FakeSourceOptions {
  /** Hide a bar from responses (permanently or until some time) — simulates outages / lag. */
  omit?: (symbol: string, interval: Interval, openTime: number, now: number) => boolean
  /** Also return the still-forming bar (openTime <= now < close), like real exchanges do. */
  includeForming?: boolean
  /** Throw a network-style error on these call numbers (1-based). */
  failCalls?: ReadonlySet<number>
}

export interface FakeSource extends CandleSource {
  calls: FetchRequest[]
}

export function fakeSource(
  data: SeriesData,
  now: () => number,
  options: FakeSourceOptions = {},
): FakeSource {
  const calls: FetchRequest[] = []
  return {
    exchange: 'mexc',
    nativeIntervals: ['5m', '15m', '1h', '4h', '1d', '1w'],
    http: new HttpClient({ name: 'fake' }),
    calls,
    async *pages(request: FetchRequest) {
      calls.push(request)
      if (options.failCalls?.has(calls.length)) {
        throw new Error(`fake: network error on call ${calls.length}`)
      }
      const t = now()
      const ms = INTERVAL_MS[request.interval]
      const all = data[request.symbol]?.[request.interval] ?? []
      const candles = all.filter(
        (c) =>
          c.openTime >= request.start &&
          c.openTime < request.end &&
          (options.includeForming ? c.openTime <= t : c.openTime + ms <= t) &&
          !(options.omit?.(request.symbol, request.interval, c.openTime, t) ?? false),
      )
      yield {
        candles: candles.map((c) => ({ ...c })),
        windowStart: request.start,
        windowEnd: request.end,
        received: candles.length,
        outOfWindow: 0,
        unclosed: 0,
      }
    },
  }
}

/**
 * Run the polling loop with a sleep that advances the fake clock; stops once the clock would pass
 * `untilPoll` (the last poll time to process).
 */
export async function runLoopUntil(
  opts: StartBotOptions,
  clock: FakeClock,
  untilPoll: number,
  onSleep?: (ms: number) => void,
): Promise<BotRunSummary> {
  const controller = new AbortController()
  return startBot({
    heartbeatMs: 0,
    ...opts,
    now: clock.now,
    signal: controller.signal,
    sleep: async (ms: number) => {
      onSleep?.(ms)
      if (clock.t + ms > untilPoll) {
        controller.abort()
        return
      }
      clock.t += ms
    },
  })
}

export async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), 'alertrade-paper-'))
  try {
    return await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
