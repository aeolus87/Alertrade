import { existsSync } from 'node:fs'
import { appendFile, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { fakeFetch, mexcResponse } from '../data/fake-exchange.js'
import { createMexcSource } from '../data/mexc.js'
import { H, randomWalk, T0 } from '../engine/test-helpers.js'
import { INTERVAL_MS, type Candle, type Strategy } from '../types.js'
import { BotConfigMismatchError } from './bot.js'
import { listBots, readBotEvents, readBotStatus, resetBot, runBotOnce } from './run.js'
import { botPaths, readEventsFile } from './store.js'
import { FakeClock, fakeSource, withTempDir, type SeriesData } from './test-fixtures.js'
import type { BotConfig, BotState, StartBotOptions } from './types.js'

const POLL = 15_000
const pollAt = (k: number): number => T0 + k * H + POLL

function strategyOf(id: string, onBar: Strategy['onBar'], warmupBars = 0): Strategy {
  return {
    id,
    name: id,
    interval: '1h',
    warmupBars,
    defaultParams: { k: 1 },
    sides: ['long', 'short'],
    onBar,
  }
}

const alwaysShort = strategyOf('SHORTY', (ctx) => {
  const c = ctx.candles[ctx.index]
  return { side: 'short', entry: 'market', stop: c.close * 1.02, tag: 'always' }
})

/** Goes long only on a bar whose close is a huge spike. */
const spikeBuyer = strategyOf('SPIKE', (ctx) => {
  const c = ctx.candles[ctx.index]
  return c.close > 1_000 ? { side: 'long', entry: 'market', stop: c.close * 0.9 } : null
})

function twoSymbols(): SeriesData {
  return { AAA: { '1h': randomWalk(200, 11) }, BBB: { '1h': randomWalk(200, 12, T0, H, 30) } }
}

function opts(
  dir: string,
  clock: FakeClock,
  data: SeriesData,
  extra: Partial<StartBotOptions> = {},
): StartBotOptions {
  return {
    botId: 'g',
    dataDir: dir,
    strategy: alwaysShort,
    symbols: ['AAA', 'BBB'],
    source: fakeSource(data, clock.now),
    now: clock.now,
    sleep: async () => undefined,
    ...extra,
  }
}

describe('paper bot guards', () => {
  it('records short signals as blocked (shorts-disabled) with the MEXC spot defaults', async () => {
    await withTempDir(async (dir) => {
      const clock = new FakeClock(pollAt(50))
      const data = twoSymbols()
      const created = await runBotOnce(opts(dir, clock, data))
      expect(created.created).toBe(true)
      expect(created.barsProcessed).toBe(0) // warm-up only: history bars never trade
      for (let k = 51; k <= 55; k++) {
        clock.t = pollAt(k)
        await runBotOnce(opts(dir, clock, data))
      }
      const config = JSON.parse(await readFile(botPaths('g', dir).config, 'utf8')) as BotConfig
      expect(config.engine.risk).toMatchObject({
        allowShorts: false,
        riskPct: 1,
        initialEquity: 10_000,
        maxLossesPerDay: 3,
        cooldownBarsAfterLoss: 3,
      })
      expect(config.engine.costs).toEqual({
        takerFeePct: 0.1,
        makerFeePct: 0.1,
        slippageBps: 5,
        stopSlippageBps: 10,
      })
      expect(config.tradeStart).toBe(T0 + 50 * H)

      const events = await readBotEvents('g', { dataDir: dir, limit: 1000 })
      const blocked = events.filter((e) => e.type === 'signal-blocked')
      expect(blocked).toHaveLength(10) // 5 bars x 2 symbols
      expect(blocked.every((e) => e.data?.reason === 'shorts-disabled')).toBe(true)
      expect(events.some((e) => e.type === 'order-placed' || e.type === 'order-filled')).toBe(false)
      const status = await readBotStatus('g', { dataDir: dir })
      expect(status?.counts.trades).toBe(0)
      expect(status?.counts.blockedByReason).toEqual({ 'shorts-disabled': 10 })
      expect(status?.processAlive).toBe(false)
      expect(status?.running).toBe(false)
      expect(status?.equity.current).toBe(10_000)
    })
  })

  it('never processes a bar that has not closed, even if the source returns it', async () => {
    await withTempDir(async (dir) => {
      const candles = randomWalk(80, 5)
      // The bar opening at 61h is still forming at 61h30 and shows a spike that would trigger a buy.
      candles[61] = { ...candles[61], high: 5_000, close: 5_000 }
      const data: SeriesData = { AAA: { '1h': candles } }
      const clock = new FakeClock(pollAt(60))
      const leaky = fakeSource(data, clock.now, { includeForming: true })
      const o = { ...opts(dir, clock, data), strategy: spikeBuyer, symbols: ['AAA'], source: leaky }
      await runBotOnce(o)
      clock.t = T0 + 61 * H + 30 * 60_000
      const mid = await runBotOnce(o)
      expect(mid.barsProcessed).toBe(1) // only bar 60
      const state = JSON.parse(await readFile(botPaths('g', dir).state, 'utf8')) as BotState
      expect(state.lastProcessedTime).toBe(T0 + 60 * H)
      expect(state.series.find((s) => s.symbol === 'AAA')?.last).toBe(T0 + 60 * H)
      expect(
        (await readBotEvents('g', { dataDir: dir })).some((e) => e.type === 'order-placed'),
      ).toBe(false)

      clock.t = pollAt(62) // now it has closed
      await runBotOnce(o)
      const placed = (await readBotEvents('g', { dataDir: dir })).filter(
        (e) => e.type === 'order-placed',
      )
      expect(placed.map((e) => e.barTime)).toEqual([T0 + 61 * H])
    })
  })

  it('works through the real MEXC source path (offline fake fetch), which also drops the forming bar', async () => {
    await withTempDir(async (dir) => {
      const candles = randomWalk(80, 6)
      candles[61] = { ...candles[61], high: 5_000, close: 5_000 }
      const clock = new FakeClock(pollAt(60))
      const byInterval: Record<string, Candle[]> = { '60m': candles }
      const fake = fakeFetch((url) => {
        const visible = (byInterval[url.searchParams.get('interval') ?? ''] ?? []).filter(
          (c) => c.openTime <= clock.t,
        )
        return mexcResponse(visible, url, INTERVAL_MS['1h'])
      })
      const source = createMexcSource({
        fetch: fake.fetch,
        sleep: async () => undefined,
        now: clock.now,
      })
      const o = {
        ...opts(dir, clock, {}),
        strategy: spikeBuyer,
        symbols: ['AAA'],
        source,
        historyBars: 40,
      }
      await runBotOnce(o)
      clock.t = T0 + 61 * H + 30 * 60_000
      expect((await runBotOnce(o)).barsProcessed).toBe(1)
      clock.t = pollAt(62)
      expect((await runBotOnce(o)).barsProcessed).toBe(1)
      const placed = (await readBotEvents('g', { dataDir: dir })).filter(
        (e) => e.type === 'order-placed',
      )
      expect(placed.map((e) => e.barTime)).toEqual([T0 + 61 * H])
      expect(
        fake.urls.every((u) => u.hostname === 'api.mexc.com' && u.pathname === '/api/v3/klines'),
      ).toBe(true)
    })
  })

  it('refuses to resume with a different config unless forced; never switches strategy', async () => {
    await withTempDir(async (dir) => {
      const clock = new FakeClock(pollAt(50))
      const data = twoSymbols()
      await runBotOnce(opts(dir, clock, data, { params: { k: 2 } }))
      // Same spec, or only --id: resumes.
      await runBotOnce(opts(dir, clock, data, { params: { k: 2 } }))
      await runBotOnce({ ...opts(dir, clock, data), symbols: undefined })

      await expect(runBotOnce(opts(dir, clock, data, { symbols: ['AAA'] }))).rejects.toThrow(
        BotConfigMismatchError,
      )
      await expect(runBotOnce(opts(dir, clock, data, { params: { k: 3 } }))).rejects.toThrow(
        /params: \{"k":2\} -> \{"k":3\}/,
      )
      await expect(
        runBotOnce(opts(dir, clock, data, { config: { risk: { riskPct: 2 } } })),
      ).rejects.toThrow(/engine/)
      await expect(
        runBotOnce(opts(dir, clock, data, { strategy: spikeBuyer, forceConfig: true })),
      ).rejects.toThrow(/cannot switch strategies/)
      // The refusals left no lock behind and changed nothing.
      expect(existsSync(botPaths('g', dir).lock)).toBe(false)

      await runBotOnce(
        opts(dir, clock, data, {
          params: { k: 3 },
          config: { risk: { riskPct: 2 } },
          forceConfig: true,
        }),
      )
      const config = JSON.parse(await readFile(botPaths('g', dir).config, 'utf8')) as BotConfig
      expect(config.params).toEqual({ k: 3 })
      expect(config.engine.risk.riskPct).toBe(2)
      const state = JSON.parse(await readFile(botPaths('g', dir).state, 'utf8')) as BotState
      expect(state.sim.params).toEqual({ k: 3 })
      expect(state.sim.config.risk.riskPct).toBe(2)
      const changed = (await readBotEvents('g', { dataDir: dir })).filter(
        (e) => e.type === 'config-changed',
      )
      expect(changed).toHaveLength(1)
    })
  })

  it('reset archives the bot folder instead of deleting it, and refuses while the bot runs', async () => {
    await withTempDir(async (dir) => {
      const clock = new FakeClock(pollAt(50))
      await runBotOnce(opts(dir, clock, twoSymbols()))
      expect((await listBots({ dataDir: dir })).map((b) => b.botId)).toEqual(['g'])

      const paths = botPaths('g', dir)
      await writeFile(paths.lock, JSON.stringify({ pid: process.pid, startedAt: 'now' }))
      await expect(resetBot('g', { dataDir: dir })).rejects.toThrow(/running/)
      await expect(runBotOnce(opts(dir, clock, twoSymbols()))).rejects.toThrow(/already running/)
      await writeFile(paths.lock, JSON.stringify({ pid: 2 ** 22 + 12345, startedAt: 'stale' })) // dead pid

      const target = await resetBot('g', {
        dataDir: dir,
        now: () => Date.UTC(2026, 11, 8, 10, 15, 0),
      })
      expect(target).toBe(path.join(paths.root, '_archive', 'g-20261208T101500Z'))
      expect(existsSync(paths.dir)).toBe(false)
      expect((await readdir(target)).sort()).toEqual(
        expect.arrayContaining([
          'candles',
          'config.json',
          'events.jsonl',
          'state.json',
          'status.json',
        ]),
      )
      expect(await listBots({ dataDir: dir })).toEqual([])
      // The id is free again; a second reset of the new bot gets a distinct archive name.
      await runBotOnce(opts(dir, clock, twoSymbols()))
      const second = await resetBot('g', {
        dataDir: dir,
        now: () => Date.UTC(2026, 11, 8, 10, 15, 0),
      })
      expect(second).toBe(`${target}-2`)
    })
  })

  it('drops event lines written after the last state commit (crash between writes)', async () => {
    await withTempDir(async (dir) => {
      const clock = new FakeClock(pollAt(50))
      const data = twoSymbols()
      await runBotOnce(opts(dir, clock, data))
      const file = botPaths('g', dir).events
      const committed = (await readEventsFile(file)).length
      await appendFile(
        file,
        `${JSON.stringify({ seq: 999, type: 'order-filled', message: 'ghost' })}\n{"seq":1000,"ty`,
      )
      clock.t = pollAt(51)
      await runBotOnce(opts(dir, clock, data))
      const events = await readEventsFile(file)
      expect(events.some((e) => e.seq >= 999)).toBe(false)
      expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1))
      expect(events.length).toBeGreaterThan(committed)
    })
  })

  it('validates creation input and leaves nothing behind on failure', async () => {
    await withTempDir(async (dir) => {
      const clock = new FakeClock(pollAt(50))
      await expect(runBotOnce({ ...opts(dir, clock, twoSymbols()), symbols: [] })).rejects.toThrow(
        /symbols are required/,
      )
      await expect(
        runBotOnce({ ...opts(dir, clock, twoSymbols()), strategy: undefined }),
      ).rejects.toThrow(/strategy is required/)
      await expect(
        runBotOnce({ ...opts(dir, clock, twoSymbols()), botId: '../evil' }),
      ).rejects.toThrow(/Invalid bot id/)
      expect(existsSync(botPaths('g', dir).dir)).toBe(false)
      expect(await listBots({ dataDir: dir })).toEqual([])
    })
  })
})
