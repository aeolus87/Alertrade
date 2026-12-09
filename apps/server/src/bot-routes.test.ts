import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import Fastify from 'fastify'
import { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import { apiRoutes } from './api-routes.js'
import type { PaperBotDetail, PaperBotSummary } from './services/backtests/index.js'
import {
  HOUR,
  T0,
  makeBotConfig,
  makeBotStatus,
  makeEvent,
  makeTrade,
  writeBot,
} from './services/backtests/test-fixtures.js'
import type { BotEvent } from '@alertrade/backtest'

type ListBody = { paperOnly: true; notice: string; bots: PaperBotSummary[] }
type DetailBody = PaperBotDetail & { paperOnly: true; notice: string }
type EventsBody = { paperOnly: true; botId: string; limit: number; events: BotEvent[] }

describe('bot routes (paper, read-only)', () => {
  let tmp: string
  let dataDir: string
  const savedEnv = process.env.ALERTRADE_DATA_DIR

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(tmpdir(), 'alertrade-bots-'))
    dataDir = path.join(tmp, 'data')
    await mkdir(dataDir)
    process.env.ALERTRADE_DATA_DIR = dataDir
  })

  afterEach(async () => {
    if (savedEnv === undefined) delete process.env.ALERTRADE_DATA_DIR
    else process.env.ALERTRADE_DATA_DIR = savedEnv
    await rm(tmp, { recursive: true, force: true })
  })

  async function createApp() {
    const app = Fastify().withTypeProvider<TypeBoxTypeProvider>()
    await app.register(apiRoutes, { prefix: '/api', jwtSecret: 'test-jwt-secret-min-16-chars' })
    return app
  }

  async function get(url: string) {
    const app = await createApp()
    const res = await app.inject({ method: 'GET', url })
    await app.close()
    return res
  }

  it('GET /api/bots returns an empty list when the data dir is missing', async () => {
    process.env.ALERTRADE_DATA_DIR = path.join(tmp, 'does-not-exist')
    const res = await get('/api/bots')
    expect(res.statusCode).toBe(200)
    const body = JSON.parse(res.body) as ListBody
    expect(body.bots).toEqual([])
    expect(body.paperOnly).toBe(true)
    expect(body.notice).toMatch(/no real orders/i)
  })

  it('GET /api/bots returns an empty list when data/paper is missing', async () => {
    const res = await get('/api/bots')
    expect(res.statusCode).toBe(200)
    expect((JSON.parse(res.body) as ListBody).bots).toEqual([])
  })

  it('GET /api/bots lists bots with status and ignores the archive', async () => {
    await writeBot(dataDir, 'alpha', {
      config: makeBotConfig('alpha'),
      status: makeBotStatus('alpha'),
    })
    // A bot that has never written status.json yet.
    await writeBot(dataDir, 'beta', { config: makeBotConfig('beta', { strategyId: 'PA-14' }) })
    await writeBot(dataDir, '_archive', { config: makeBotConfig('alpha') })
    await mkdir(path.join(dataDir, 'paper', '_archive', 'alpha-20261201T000000Z'), {
      recursive: true,
    })
    // A folder without config.json is not a bot.
    await mkdir(path.join(dataDir, 'paper', 'empty'), { recursive: true })

    const res = await get('/api/bots')
    expect(res.statusCode).toBe(200)
    const body = JSON.parse(res.body) as ListBody
    expect(body.bots.map((b) => b.botId)).toEqual(['alpha', 'beta'])
    const alpha = body.bots[0]
    expect(alpha.strategyId).toBe('TEAM-01')
    expect(alpha.symbols).toEqual(['BTCUSDT', 'ETHUSDT'])
    expect(alpha.processAlive).toBe(false)
    expect(alpha.error).toBeNull()
    expect(alpha.status?.equity).toEqual({
      initial: 10_000,
      realized: 10_050,
      current: 10_040,
      unrealizedPnl: -10,
      returnPct: 0.4,
    })
    expect(alpha.status?.counts.blockedByReason).toEqual({ 'shorts-disabled': 2, cooldown: 1 })
    expect(alpha.status?.lastProcessedTime).toBe(T0 + 10 * HOUR)
    expect(alpha.status?.metrics.expectancyCI95).toEqual([0, 0])
    expect(body.bots[1]).toMatchObject({ botId: 'beta', strategyId: 'PA-14', status: null })
  })

  it('reports a live bot as running from the pid liveness check', async () => {
    await writeBot(dataDir, 'live', {
      config: makeBotConfig('live'),
      status: makeBotStatus('live', { running: true, mode: 'loop', pid: process.pid }),
      lockPid: process.pid,
    })
    // Claims to be running, but its pid is gone: stopped.
    await writeBot(dataDir, 'stale', {
      config: makeBotConfig('stale'),
      status: makeBotStatus('stale', { running: true, mode: 'loop', pid: 999_999_999 }),
      lockPid: 999_999_999,
    })
    const body = JSON.parse((await get('/api/bots')).body) as ListBody
    const byId = Object.fromEntries(body.bots.map((b) => [b.botId, b]))
    expect(byId.live.processAlive).toBe(true)
    expect(byId.live.status?.processAlive).toBe(true)
    expect(byId.stale.processAlive).toBe(false)
    expect(byId.stale.status?.running).toBe(true)
  })

  it('keeps listing other bots when one bot has a corrupt file', async () => {
    await writeBot(dataDir, 'good', {
      config: makeBotConfig('good'),
      status: makeBotStatus('good'),
    })
    await writeBot(dataDir, 'bad-config', { config: '{ nope' })
    await writeBot(dataDir, 'bad-status', {
      config: makeBotConfig('bad-status'),
      status: '{ nope',
    })
    const res = await get('/api/bots')
    expect(res.statusCode).toBe(200)
    const body = JSON.parse(res.body) as ListBody
    const byId = Object.fromEntries(body.bots.map((b) => [b.botId, b]))
    expect(Object.keys(byId).sort()).toEqual(['bad-config', 'bad-status', 'good'])
    expect(byId.good.error).toBeNull()
    expect(byId['bad-config'].error).toMatch(/Corrupt JSON/)
    expect(byId['bad-status'].error).toMatch(/Corrupt JSON/)
    expect(res.body).not.toContain(tmp)
  })

  it('GET /api/bots/:id returns config, status and closed trades newest first', async () => {
    const trades = [makeTrade('t1', T0 + 5 * HOUR, -1), makeTrade('t2', T0 + 9 * HOUR, 1.5)]
    await writeBot(dataDir, 'alpha', {
      config: makeBotConfig('alpha'),
      status: makeBotStatus('alpha'),
      state: { sim: { trades } },
    })
    const res = await get('/api/bots/alpha')
    expect(res.statusCode).toBe(200)
    const body = JSON.parse(res.body) as DetailBody
    expect(body.paperOnly).toBe(true)
    expect(body.botId).toBe('alpha')
    expect(body.config).toEqual(makeBotConfig('alpha'))
    expect(body.status).toMatchObject({ botId: 'alpha', processAlive: false })
    expect(body.statusError).toBeNull()
    expect(body.closedTrades.map((t) => t.id)).toEqual(['t2', 't1'])
    expect(body.closedTrades[0]).toEqual(trades[1])
    expect(body.closedTradesTotal).toBe(2)
    expect(body.closedTradesError).toBeNull()
  })

  it('GET /api/bots/:id works before the first status/state write', async () => {
    await writeBot(dataDir, 'fresh', { config: makeBotConfig('fresh') })
    const body = JSON.parse((await get('/api/bots/fresh')).body) as DetailBody
    expect(body.status).toBeNull()
    expect(body.closedTrades).toEqual([])
    expect(body.closedTradesTotal).toBe(0)
  })

  it('GET /api/bots/:id returns 404 for an unknown bot or a missing data dir', async () => {
    expect((await get('/api/bots/nope')).statusCode).toBe(404)
    process.env.ALERTRADE_DATA_DIR = path.join(tmp, 'does-not-exist')
    expect((await get('/api/bots/nope')).statusCode).toBe(404)
    expect((await get('/api/bots/nope/events')).statusCode).toBe(404)
  })

  it('GET /api/bots/:id/events returns the most recent events newest first', async () => {
    const events = Array.from({ length: 150 }, (_, i) =>
      makeEvent(i + 1, i === 149 ? { type: 'catch-up', catchUp: true } : {}),
    )
    await writeBot(dataDir, 'alpha', { config: makeBotConfig('alpha'), events })

    const def = JSON.parse((await get('/api/bots/alpha/events')).body) as EventsBody
    expect(def.limit).toBe(100)
    expect(def.events).toHaveLength(100)
    expect(def.events[0].seq).toBe(150)
    expect(def.events[0].catchUp).toBe(true)
    expect(def.events.at(-1)?.seq).toBe(51)

    const five = JSON.parse((await get('/api/bots/alpha/events?limit=5')).body) as EventsBody
    expect(five.events.map((e) => e.seq)).toEqual([150, 149, 148, 147, 146])
  })

  it('caps the events limit and rejects invalid limits', async () => {
    const events = Array.from({ length: 1200 }, (_, i) => makeEvent(i + 1))
    await writeBot(dataDir, 'alpha', { config: makeBotConfig('alpha'), events })
    const capped = JSON.parse((await get('/api/bots/alpha/events?limit=100000')).body) as EventsBody
    expect(capped.limit).toBe(1000)
    expect(capped.events).toHaveLength(1000)
    for (const bad of ['0', '-1', 'abc', '1.5', '1e3']) {
      const res = await get(`/api/bots/alpha/events?limit=${bad}`)
      expect(res.statusCode).toBe(400)
    }
  })

  it('returns an empty events list for a bot without events.jsonl', async () => {
    await writeBot(dataDir, 'alpha', { config: makeBotConfig('alpha') })
    const body = JSON.parse((await get('/api/bots/alpha/events')).body) as EventsBody
    expect(body.events).toEqual([])
  })

  it.each([
    '/api/bots/..%2F..%2Fetc',
    '/api/bots/_archive',
    '/api/bots/.hidden',
    '/api/bots/a..b',
    '/api/bots/bad%20id',
    '/api/bots/..%2Fsecret/events',
    '/api/bots/_archive/events',
    `/api/bots/${'a'.repeat(65)}`,
  ])('rejects unsafe or invalid bot ids with 400: %s', async (url) => {
    await writeBot(path.join(tmp), 'secret', { config: makeBotConfig('secret') })
    const res = await get(url)
    expect(res.statusCode).toBe(400)
    expect(JSON.parse(res.body)).toEqual({ error: 'Invalid bot id' })
  })

  it('exposes no endpoints that start, stop, reset or write', async () => {
    await writeBot(dataDir, 'alpha', { config: makeBotConfig('alpha') })
    const app = await createApp()
    const urls = [
      '/api/bots',
      '/api/bots/alpha',
      '/api/bots/alpha/events',
      '/api/bots/alpha/start',
      '/api/bots/alpha/stop',
      '/api/bots/alpha/reset',
    ]
    for (const url of urls) {
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
        const res = await app.inject({ method, url })
        expect(res.statusCode).toBe(404)
      }
    }
    expect((await app.inject({ method: 'GET', url: '/api/bots/alpha/start' })).statusCode).toBe(404)
    await app.close()
  })
})
