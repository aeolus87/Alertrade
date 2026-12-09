/**
 * The paper bot must reproduce `runBacktest` exactly when it is fed the same bars as if live:
 * fake clock advancing bar by bar, fake source serving only bars closed by "now".
 */
import { readFile, writeFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { runBacktest } from '../engine/run.js'
import { Simulator } from '../engine/simulator.js'
import { busyStrategy, H, randomWalk, T0, to4h } from '../engine/test-helpers.js'
import type { Candle, EngineConfig, RunResult, Strategy, StrategyContext } from '../types.js'
import { paperEngineConfig } from './defaults.js'
import { runBotOnce } from './run.js'
import { botPaths, readEventsFile, readWindowFile, windowFile } from './store.js'
import {
  FakeClock,
  fakeSource,
  runLoopUntil,
  withTempDir,
  type FakeSourceOptions,
  type SeriesData,
} from './test-fixtures.js'
import type {
  BotConfig,
  BotEvent,
  BotState,
  BotStatus,
  EngineConfigOverrides,
  StartBotOptions,
} from './types.js'

const N = 320
const START_BAR = 60
const POLL = 15_000
/** The poll right after bar k-1 closed. */
const pollAt = (k: number): number => T0 + k * H + POLL
const TRADE_START = T0 + START_BAR * H
const SYMBOLS = ['CCC', 'AAA', 'BBB'] // unsorted on purpose: the feed order is code-unit sorted
const TIMEOUT = 60_000

interface Market {
  base: Record<string, Candle[]>
  htf: Record<string, { '4h': Candle[] }>
  data: SeriesData
}

function market(drop: Record<string, number[]> = {}): Market {
  const full: Record<string, Candle[]> = {
    AAA: randomWalk(N, 1, T0, H, 100),
    // Listed after the bot starts: no warm-up history at all.
    BBB: randomWalk(N - 100, 2, T0 + 100 * H, H, 50),
    CCC: randomWalk(N, 3, T0, H, 20),
  }
  const base: Record<string, Candle[]> = {}
  const htf: Record<string, { '4h': Candle[] }> = {}
  const data: SeriesData = {}
  for (const [symbol, candles] of Object.entries(full)) {
    const gone = new Set((drop[symbol] ?? []).map((k) => T0 + k * H))
    base[symbol] = candles.filter((c) => !gone.has(c.openTime))
    htf[symbol] = { '4h': to4h(candles) }
    data[symbol] = { '1h': candles, '4h': htf[symbol]['4h'] }
  }
  return { base, htf, data }
}

function reference(
  strategy: Strategy,
  overrides: EngineConfigOverrides,
  m: Market,
  botId: string,
): RunResult {
  return runBacktest({
    strategy,
    config: paperEngineConfig(overrides),
    data: m.base,
    htfData: m.htf,
    start: TRADE_START,
    runId: botId,
  })
}

async function readState(dir: string, botId: string): Promise<BotState> {
  return JSON.parse(await readFile(botPaths(botId, dir).state, 'utf8')) as BotState
}

/** The bot's committed simulator, finished like runBacktest finishes (open trades closed 'end'). */
async function botResult(dir: string, botId: string, strategy: Strategy) {
  const state = await readState(dir, botId)
  const sim = Simulator.restore(state.sim, strategy)
  sim.finish()
  return { trades: sim.trades, blocked: sim.blocked, equity: sim.equity, state }
}

function expectIdentical(bot: Awaited<ReturnType<typeof botResult>>, ref: RunResult): void {
  expect(bot.trades.length).toBeGreaterThan(20)
  expect(bot.trades).toEqual(ref.trades)
  expect(bot.blocked).toEqual(ref.blocked)
  expect(bot.equity).toEqual(ref.equity)
}

function baseOpts(
  dir: string,
  botId: string,
  strategy: Strategy,
  m: Market,
  clock: FakeClock,
  overrides: EngineConfigOverrides,
  source?: FakeSourceOptions,
): StartBotOptions {
  return {
    botId,
    dataDir: dir,
    strategy,
    symbols: SYMBOLS,
    config: overrides,
    source: fakeSource(m.data, clock.now, source),
    now: clock.now,
    sleep: async () => undefined,
  }
}

const CONFIGS: Array<[string, EngineConfigOverrides]> = [
  [
    'paper defaults (spot: shorts blocked, 3 losses/day, cooldown 3), max 2 positions',
    { risk: { maxConcurrentPositions: 2 } },
  ],
  [
    'shorts allowed, compounding, no daily limit',
    { risk: { allowShorts: true, compounding: true, maxLossesPerDay: 0 } },
  ],
  [
    'random slot order seed 7, one slot (every step contended)',
    { risk: { allowShorts: true, maxConcurrentPositions: 1, slotOrder: 'random', slotSeed: 7 } },
  ],
]

describe('paper bot: parity with runBacktest', () => {
  it.each(CONFIGS)(
    'live replay is identical to the backtest: %s',
    async (_label, overrides) => {
      await withTempDir(async (dir) => {
        const strategy = busyStrategy()
        const m = market()
        const clock = new FakeClock(pollAt(START_BAR))
        const opts = baseOpts(dir, 'parity', strategy, m, clock, overrides)
        const summary = await runLoopUntil(opts, clock, pollAt(N))
        expect(summary.created).toBe(true)
        expect(summary.stoppedBy).toBe('abort')
        expect(summary.errors).toBe(0)

        const ref = reference(strategy, overrides, m, 'parity')
        const bot = await botResult(dir, 'parity', strategy)
        expectIdentical(bot, ref)
        expect(bot.state.lastProcessedTime).toBe(T0 + (N - 1) * H)
        // Fewer slots than symbols: contended. The slot rule is persisted (new bots: random, seed 1).
        if ((overrides.risk?.maxConcurrentPositions ?? 5) < SYMBOLS.length) {
          expect(ref.blocked.some((b) => b.reason === 'max-concurrent')).toBe(true)
        }
        const config = JSON.parse(
          await readFile(botPaths('parity', dir).config, 'utf8'),
        ) as BotConfig
        expect(config.engine.risk).toMatchObject({
          slotOrder: 'random',
          slotSeed: overrides.risk?.slotSeed ?? 1,
        })
        expect(bot.state.sim.config.risk).toMatchObject(config.engine.risk)
        if (overrides.risk?.allowShorts !== true) {
          expect(ref.blocked.some((b) => b.reason === 'shorts-disabled')).toBe(true)
        }

        // Events mirror the simulator: one fill per trade, one exit per closed trade, one per block.
        const events = await readEventsFile(botPaths('parity', dir).events)
        const count = (type: string): number => events.filter((e) => e.type === type).length
        expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1))
        expect(count('order-filled')).toBe(ref.trades.length)
        expect(count('position-exited')).toBe(bot.state.sim.trades.length)
        expect(count('signal-blocked')).toBe(bot.state.sim.blocked.length)
        expect(count('order-placed')).toBeGreaterThan(0)
        expect(count('stop-moved')).toBeGreaterThan(0)
        expect(events.some((e) => e.catchUp)).toBe(false)
        expect(events[0].type).toBe('warmup')
        expect(events.at(-1)?.type).toBe('stop')

        const status = JSON.parse(
          await readFile(botPaths('parity', dir).status, 'utf8'),
        ) as BotStatus
        expect(status.running).toBe(false)
        expect(status.paperOnly).toBe(true)
        expect(status.counts.trades).toBe(bot.state.sim.trades.length)
        expect(status.metrics.trades).toBe(bot.state.sim.trades.length)
        expect(status.lastBars.map((b) => b.symbol)).toEqual(['AAA', 'BBB', 'CCC'])
        expect(status.lastBars.every((b) => b.openTime === T0 + (N - 1) * H)).toBe(true)
      })
    },
    TIMEOUT,
  )
})

/** `config` as a bot created before RiskConfig.slotOrder existed stored it (no slot fields). */
function legacyEngine(config: EngineConfig): EngineConfig {
  const { slotOrder: _o, slotSeed: _s, ...risk } = config.risk
  return { costs: { ...config.costs }, risk }
}

describe('paper bot: slot order', () => {
  const contended: EngineConfigOverrides = {
    risk: { allowShorts: true, maxConcurrentPositions: 1 },
  }

  it(
    'the slot order decides this market: random and symbol order give different trades',
    async () => {
      const strategy = busyStrategy()
      const m = market()
      const random = reference(strategy, contended, m, 'x')
      const symbol = reference(
        strategy,
        { risk: { ...contended.risk, slotOrder: 'symbol' } },
        m,
        'x',
      )
      expect(random.trades.length).toBeGreaterThan(20)
      expect(random.trades.map((t) => t.symbol)).not.toEqual(symbol.trades.map((t) => t.symbol))
    },
    TIMEOUT,
  )

  it(
    'a pre-change bot (config.json and state.json without slot fields) restores, is pinned to symbol order and stays identical to a legacy backtest',
    async () => {
      await withTempDir(async (dir) => {
        const strategy = busyStrategy()
        const m = market()
        const clock = new FakeClock(pollAt(START_BAR))
        // Phase 1 runs under the old rule, then the files are rewritten exactly as the old code
        // wrote them: no slotOrder / slotSeed anywhere (like the live bots' files).
        const legacyRun = { risk: { ...contended.risk, slotOrder: 'symbol' as const } }
        await runLoopUntil(baseOpts(dir, 'old', strategy, m, clock, legacyRun), clock, pollAt(150))
        const paths = botPaths('old', dir)
        const config = JSON.parse(await readFile(paths.config, 'utf8')) as BotConfig
        config.engine = legacyEngine(config.engine)
        await writeFile(paths.config, JSON.stringify(config, null, 2))
        const state = await readState(dir, 'old')
        state.sim.config = legacyEngine(state.sim.config)
        expect(state.sim.symbols.some((s) => s.position !== null || s.pending !== null)).toBe(true)
        await writeFile(paths.state, JSON.stringify(state, null, 2))
        expect(JSON.stringify(state)).not.toMatch(/slotOrder|slotSeed/)

        // Phase 2: the new code resumes it with the same flags the old bot was started with.
        const resumed = await runLoopUntil(
          baseOpts(dir, 'old', strategy, m, clock, contended),
          clock,
          pollAt(N),
        )
        expect(resumed.created).toBe(false)
        expect(resumed.errors).toBe(0)
        const after = JSON.parse(await readFile(paths.config, 'utf8')) as BotConfig
        expect(after.engine.risk).toMatchObject({ slotOrder: 'symbol', slotSeed: 1 })
        const final = await botResult(dir, 'old', strategy)
        expect(final.state.sim.config.risk).toMatchObject({ slotOrder: 'symbol', slotSeed: 1 })
        const pinned = (await readEventsFile(paths.events)).filter(
          (e) => e.type === 'config-changed' && e.data?.reason === 'legacy-slot-order',
        )
        expect(pinned).toHaveLength(1)

        // Identical to a backtest with the legacy config (missing slotOrder = symbol order) ...
        const legacyRef = runBacktest({
          strategy,
          config: legacyEngine(paperEngineConfig(contended)),
          data: m.base,
          htfData: m.htf,
          start: TRADE_START,
          runId: 'old',
        })
        expectIdentical(final, legacyRef)
        // ... and not to the new default rule.
        expect(final.trades).not.toEqual(reference(strategy, contended, m, 'old').trades)

        // A later restart does not pin again.
        clock.t = pollAt(N + 1)
        await runBotOnce(baseOpts(dir, 'old', strategy, m, clock, contended))
        const again = (await readEventsFile(paths.events)).filter(
          (e) => e.type === 'config-changed',
        )
        expect(again).toHaveLength(1)
      })
    },
    TIMEOUT,
  )
})

describe('paper bot: restarts, downtime, failures', () => {
  const overrides: EngineConfigOverrides = { risk: { maxConcurrentPositions: 2 } }

  it(
    'restarting from disk at arbitrary points (pending order, mid-position, once mode) stays identical',
    async () => {
      await withTempDir(async (dir) => {
        const strategy = busyStrategy()
        const m = market()
        const ref = reference(strategy, overrides, m, 'restart')
        // Crash right after the bar that created a resting stop order, and in the middle of a trade.
        const pendingTrade = ref.trades.find(
          (t) => t.tag === 's' && t.signalTime > TRADE_START + 20 * H,
        )
        const longTrade = ref.trades.find(
          (t) => t.entryTime > TRADE_START + 60 * H && t.exitTime - t.entryTime >= 3 * H,
        )
        expect(pendingTrade).toBeDefined()
        expect(longTrade).toBeDefined()
        const crashPending = (pendingTrade as { signalTime: number }).signalTime + POLL
        const crashInTrade = (longTrade as { entryTime: number }).entryTime + H + POLL

        const clock = new FakeClock(pollAt(START_BAR))
        const opts = (): StartBotOptions => baseOpts(dir, 'restart', strategy, m, clock, overrides)
        const points = [crashPending, crashInTrade, pollAt(200), pollAt(201)].sort((a, b) => a - b)
        let sawPending = false
        let sawPosition = false
        for (const point of points) {
          await runLoopUntil(opts(), clock, point)
          const state = await readState(dir, 'restart')
          if (point === crashPending) sawPending = state.sim.symbols.some((s) => s.pending !== null)
          if (point === crashInTrade)
            sawPosition = state.sim.symbols.some((s) => s.position !== null)
        }
        expect(sawPending).toBe(true)
        expect(sawPosition).toBe(true)
        // A few polls in `once` mode (a fresh load from disk each time), then back to the loop.
        for (let k = 202; k <= 206; k++) {
          clock.t = pollAt(k)
          const r = await runBotOnce(opts())
          expect(r.barsProcessed).toBe(3)
        }
        await runLoopUntil(opts(), clock, pollAt(N))
        expectIdentical(await botResult(dir, 'restart', strategy), ref)
      })
    },
    TIMEOUT,
  )

  it(
    'catches up after 50 bars of downtime (flagged catchUp), surviving network errors',
    async () => {
      await withTempDir(async (dir) => {
        const strategy = busyStrategy()
        const m = market()
        const clock = new FakeClock(pollAt(START_BAR))
        const opts = baseOpts(dir, 'downtime', strategy, m, clock, overrides)
        await runLoopUntil({ ...opts, catchUpPersistEvery: 7 }, clock, pollAt(150))
        const before = (await readEventsFile(botPaths('downtime', dir).events)).length

        clock.t = pollAt(200) // bars 150..199 closed while the bot was down
        const flaky = {
          ...opts,
          catchUpPersistEvery: 7,
          source: fakeSource(m.data, clock.now, { failCalls: new Set([1, 2]) }),
        }
        const sleeps: number[] = []
        const summary = await runLoopUntil(flaky, clock, pollAt(N), (ms) => sleeps.push(ms))
        expect(summary.errors).toBe(2)
        expect(sleeps.slice(0, 2)).toEqual([5_000, 10_000]) // exponential backoff

        const events = (await readEventsFile(botPaths('downtime', dir).events)).slice(before)
        const errors = events.filter((e) => e.type === 'error')
        expect(errors).toHaveLength(2)
        expect(errors[0].message).toContain('network error')
        const catchUp = events.find((e) => e.type === 'catch-up') as BotEvent
        expect(catchUp.catchUp).toBe(true)
        expect(catchUp.data).toMatchObject({ timestamps: 49, from: T0 + 150 * H, to: T0 + 198 * H })
        const barEvents = events.filter((e) => e.barTime !== undefined)
        for (const e of barEvents) expect(e.catchUp).toBe(e.barTime! <= T0 + 198 * H)
        expect(barEvents.some((e) => e.catchUp)).toBe(true)

        const bot = await botResult(dir, 'downtime', strategy)
        expect(bot.state.counters.catchUpBars).toBe(49 * 3)
        expectIdentical(bot, reference(strategy, overrides, m, 'downtime'))
      })
    },
    TIMEOUT,
  )

  it(
    'a failure mid-cycle reloads the last committed state and replays without duplicate events',
    async () => {
      await withTempDir(async (dir) => {
        const busy = busyStrategy()
        let thrown = false
        const crashAt = T0 + 175 * H
        const flaky: Strategy = {
          ...busy,
          onBar(ctx: StrategyContext) {
            // onBar only runs while flat: fail on CCC's first call at or after crashAt.
            if (!thrown && ctx.symbol === 'CCC' && ctx.candles[ctx.index].openTime >= crashAt) {
              thrown = true
              throw new Error('strategy blew up')
            }
            return busy.onBar(ctx)
          },
        }
        const m = market()
        const clock = new FakeClock(pollAt(START_BAR))
        const opts = {
          ...baseOpts(dir, 'failure', flaky, m, clock, overrides),
          catchUpPersistEvery: 10,
        }
        await runLoopUntil(opts, clock, pollAt(150))
        clock.t = pollAt(200)
        const summary = await runLoopUntil(opts, clock, pollAt(N))
        expect(thrown).toBe(true)
        expect(summary.errors).toBe(1)

        const events = await readEventsFile(botPaths('failure', dir).events)
        expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1))
        expect(events.filter((e) => e.type === 'error').map((e) => e.message)).toEqual([
          'cycle failed: strategy blew up',
        ])
        const keys = events
          .filter((e) =>
            ['order-placed', 'order-filled', 'position-exited', 'signal-blocked'].includes(e.type),
          )
          .map((e) => `${e.type}|${e.symbol}|${e.barTime}|${e.message}`)
        expect(new Set(keys).size).toBe(keys.length)
        expectIdentical(
          await botResult(dir, 'failure', busy),
          reference(busy, overrides, m, 'failure'),
        )
      })
    },
    TIMEOUT,
  )
})

describe('paper bot: data gaps', () => {
  it(
    'logs data-gap events, never fabricates bars, discards late bars, and matches a backtest on the bars it saw',
    async () => {
      await withTempDir(async (dir) => {
        const strategy = busyStrategy()
        const overrides: EngineConfigOverrides = { risk: { allowShorts: true } }
        // AAA 130-131 never published; CCC 140 published two hours late (after later bars).
        const m = market({ AAA: [130, 131], CCC: [140] })
        const omit = (symbol: string, interval: string, openTime: number, now: number): boolean =>
          interval === '1h' &&
          ((symbol === 'AAA' && (openTime === T0 + 130 * H || openTime === T0 + 131 * H)) ||
            (symbol === 'CCC' && openTime === T0 + 140 * H && now < T0 + 142 * H))
        const clock = new FakeClock(pollAt(START_BAR))
        const opts = baseOpts(dir, 'gaps', strategy, m, clock, overrides, { omit })
        const sleeps: number[] = []
        await runLoopUntil(opts, clock, pollAt(N), (ms) => sleeps.push(ms))
        expect(sleeps.filter((ms) => ms === 5_000).length).toBeGreaterThanOrEqual(3) // lag retries

        const events = await readEventsFile(botPaths('gaps', dir).events)
        const gaps = events.filter((e) => e.type === 'data-gap')
        expect(
          gaps.map((e) => [
            e.symbol,
            e.data?.kind,
            e.data?.missingBars ?? (e.data?.bars as number[] | undefined)?.length,
          ]),
        ).toEqual([
          ['AAA', 'missing', 2],
          ['CCC', 'late', 1],
          ['CCC', 'missing', 1],
        ])
        expect(gaps[0].data).toMatchObject({ from: T0 + 130 * H, to: T0 + 131 * H })

        const aaa = (await readWindowFile(
          windowFile(botPaths('gaps', dir), 'AAA', '1h'),
        )) as Candle[]
        const times = new Set(aaa.map((c) => c.openTime))
        expect(times.has(T0 + 129 * H) && times.has(T0 + 132 * H)).toBe(true)
        expect(times.has(T0 + 130 * H) || times.has(T0 + 131 * H)).toBe(false)
        const ccc = (await readWindowFile(
          windowFile(botPaths('gaps', dir), 'CCC', '1h'),
        )) as Candle[]
        expect(ccc.some((c) => c.openTime === T0 + 140 * H)).toBe(false)

        const bot = await botResult(dir, 'gaps', strategy)
        expect(bot.state.counters.dataGaps).toBe(3)
        expectIdentical(bot, reference(strategy, overrides, m, 'gaps'))
      })
    },
    TIMEOUT,
  )
})

describe('paper bot: rolling window', () => {
  it(
    'caps every window and stays identical for a strategy that only reads recent bars',
    async () => {
      await withTempDir(async (dir) => {
        const avg = (c: readonly Candle[], end: number, k: number): number => {
          let s = 0
          for (let i = end - k + 1; i <= end; i++) s += c[i].close
          return s / k
        }
        const strategy: Strategy = {
          id: 'RECENT',
          name: 'reads the last 11 bars only',
          interval: '1h',
          htfIntervals: ['4h'],
          warmupBars: 12,
          defaultParams: {},
          sides: ['long', 'short'],
          onBar(ctx) {
            const i = ctx.index
            const c = ctx.candles
            const up = avg(c, i, 5) - avg(c, i, 10)
            const prev = avg(c, i - 1, 5) - avg(c, i - 1, 10)
            const h = ctx.htf('4h')
            const htfUp = h.index >= 0 && h.candles[h.index].close >= h.candles[h.index].open
            if (prev <= 0 && up > 0 && htfUp) {
              return {
                side: 'long',
                entry: 'market',
                stop: c[i].close * 0.99,
                target: c[i].close * 1.02,
              }
            }
            if (prev >= 0 && up < 0) {
              return {
                side: 'short',
                entry: 'market',
                stop: c[i].close * 1.01,
                target: c[i].close * 0.98,
                timeStopBars: 8,
              }
            }
            return null
          },
        }
        const overrides: EngineConfigOverrides = {
          risk: { allowShorts: true, cooldownBarsAfterLoss: 0 },
        }
        const m = market()
        const clock = new FakeClock(pollAt(START_BAR))
        const opts = {
          ...baseOpts(dir, 'window', strategy, m, clock, overrides),
          windowBars: 40,
          historyBars: 30,
        }
        await runLoopUntil(opts, clock, pollAt(N))
        const state = await readState(dir, 'window')
        expect(state.series.length).toBe(6)
        for (const s of state.series) expect(s.bars).toBeLessThanOrEqual(40)
        expect(state.series.find((s) => s.symbol === 'AAA' && s.interval === '1h')?.bars).toBe(40)
        const file = (await readWindowFile(
          windowFile(botPaths('window', dir), 'AAA', '1h'),
        )) as Candle[]
        expect(file.length).toBeLessThanOrEqual(41)
        expectIdentical(
          await botResult(dir, 'window', strategy),
          reference(strategy, overrides, m, 'window'),
        )
      })
    },
    TIMEOUT,
  )
})
