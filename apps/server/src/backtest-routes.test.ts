import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import Fastify from 'fastify'
import { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import type { RunResult } from '@alertrade/backtest'
import { apiRoutes } from './api-routes.js'
import {
  clearRunSummaryCache,
  clearValidationCache,
  type RunDetail,
  type RunList,
} from './services/backtests/index.js'
import {
  HOUR,
  T0,
  makeRunResult,
  makeValidation,
  writeRun,
  writeValidation,
} from './services/backtests/test-fixtures.js'

describe('backtest routes', () => {
  let tmp: string
  let resultsDir: string
  const savedEnv = process.env.ALERTRADE_RESULTS_DIR

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(tmpdir(), 'alertrade-results-'))
    resultsDir = path.join(tmp, 'results')
    await mkdir(resultsDir)
    process.env.ALERTRADE_RESULTS_DIR = resultsDir
    clearRunSummaryCache()
    clearValidationCache()
  })

  afterEach(async () => {
    if (savedEnv === undefined) delete process.env.ALERTRADE_RESULTS_DIR
    else process.env.ALERTRADE_RESULTS_DIR = savedEnv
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

  it('GET /api/backtests returns an empty list when the results dir is missing', async () => {
    process.env.ALERTRADE_RESULTS_DIR = path.join(tmp, 'does-not-exist')
    const res = await get('/api/backtests')
    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ runs: [], unreadable: [] })
  })

  it('GET /api/backtests lists run summaries newest first, without trades or equity', async () => {
    const older = makeRunResult({ startedAt: '2026-12-01T10:00:00.000Z' })
    const newer = makeRunResult({ startedAt: '2026-12-07T10:00:00.000Z' })
    await writeRun(resultsDir, 'TEST-01', '20261201T100000Z-aaaaaaaa', older)
    await writeRun(resultsDir, 'BASE-3', '20261207T100000Z-bbbbbbbb', newer)
    // A run folder without result.json (still being written) is not listed.
    await mkdir(path.join(resultsDir, 'TEST-01', '20261208T100000Z-cccccccc'))

    const res = await get('/api/backtests')
    expect(res.statusCode).toBe(200)
    const body = JSON.parse(res.body) as RunList
    expect(body.unreadable).toEqual([])
    expect(body.runs.map((r) => r.runId)).toEqual([
      '20261207T100000Z-bbbbbbbb',
      '20261201T100000Z-aaaaaaaa',
    ])
    const first = body.runs[0]
    expect(first.strategyId).toBe('BASE-3')
    expect(first.symbols).toEqual(['BTCUSDT'])
    expect(first.interval).toBe('1h')
    expect(first.trades).toBe(newer.metrics.trades)
    expect(first.trades).toBeGreaterThan(0)
    expect(first.expectancyR).toBeCloseTo(newer.metrics.expectancyR, 10)
    expect(first.expectancyCI95).toEqual(newer.metrics.expectancyCI95)
    expect(first.totalR).toBeCloseTo(newer.metrics.totalR, 10)
    expect(first.maxDrawdownPct).toBeCloseTo(newer.metrics.maxDrawdownPct, 10)
    expect(first.profitFactorR).toBeCloseTo(newer.metrics.profitFactorR, 10)
    expect(first.winRate).toBeCloseTo(newer.metrics.winRate, 10)
    expect(first.startedAt).toBe('2026-12-07T10:00:00.000Z')
    expect(first).not.toHaveProperty('trades.0')
    expect(first).not.toHaveProperty('equity')
  })

  it('GET /api/backtests reports unreadable result.json files instead of failing', async () => {
    await writeRun(resultsDir, 'TEST-01', 'good-run', makeRunResult())
    await writeRun(resultsDir, 'TEST-01', 'broken-run', '{ not json')
    await writeRun(resultsDir, 'TEST-01', 'wrong-shape', { hello: 'world' })
    const res = await get('/api/backtests')
    expect(res.statusCode).toBe(200)
    const body = JSON.parse(res.body) as RunList
    expect(body.runs.map((r) => r.runId)).toEqual(['good-run'])
    expect(body.unreadable).toHaveLength(2)
    expect(body.unreadable.map((u) => u.runId).sort()).toEqual(['broken-run', 'wrong-shape'])
    expect(JSON.stringify(body)).not.toContain(tmp)
  })

  it('GET /api/backtests does not treat validate-* folders as runs', async () => {
    await writeRun(resultsDir, 'TEAM-01', '20261208-050422-b520e55c', makeRunResult())
    const vdir = path.join(resultsDir, 'TEAM-01', 'validate-is-20261208-060000-deadbeef')
    await mkdir(vdir, { recursive: true })
    await writeFile(path.join(vdir, 'validation.json'), JSON.stringify({ verdict: 'FAIL' }))
    // Even one that (wrongly) holds a result.json is not a run.
    await writeRun(resultsDir, 'TEAM-01', 'validate-oos-20261208-070000-cafebabe', makeRunResult())

    const body = JSON.parse((await get('/api/backtests')).body) as RunList
    expect(body.runs.map((r) => r.runId)).toEqual(['20261208-050422-b520e55c'])
    expect(body.unreadable).toEqual([])
    const detail = await get('/api/backtests/TEAM-01/validate-oos-20261208-070000-cafebabe')
    expect(detail.statusCode).toBe(404)
  })

  it('GET /api/backtests ignores folders with unsafe names', async () => {
    await writeRun(resultsDir, 'TEST-01', 'run with spaces', makeRunResult())
    await writeRun(resultsDir, 'TEST-01', '.hidden', makeRunResult())
    const res = await get('/api/backtests')
    expect((JSON.parse(res.body) as RunList).runs).toEqual([])
  })

  it('GET /api/backtests/:strategyId/:runId returns the full RunResult and report.md', async () => {
    const result = makeRunResult()
    await writeRun(resultsDir, 'TEST-01', 'run-1', result, '# Report\n\nExpectancy ...\n')
    const res = await get('/api/backtests/TEST-01/run-1')
    expect(res.statusCode).toBe(200)
    const body = JSON.parse(res.body) as RunDetail
    expect(body.strategyId).toBe('TEST-01')
    expect(body.runId).toBe('run-1')
    expect(body.report).toBe('# Report\n\nExpectancy ...\n')
    expect(body.validation).toBeNull()
    expect(body.result.trades).toEqual(result.trades)
    expect(body.result.metrics).toEqual(result.metrics)
    expect(body.result.spec).toEqual(result.spec)
    expect(body.result.equity).toEqual(result.equity)
    expect(body.equitySampling).toMatchObject({
      downsampled: false,
      originalPoints: result.equity.length,
      returnedPoints: result.equity.length,
    })
  })

  it('returns report: null when the run has no report.md', async () => {
    await writeRun(resultsDir, 'TEST-01', 'run-1', makeRunResult())
    const res = await get('/api/backtests/TEST-01/run-1')
    expect(res.statusCode).toBe(200)
    expect((JSON.parse(res.body) as RunDetail).report).toBeNull()
  })

  it('downsamples a large equity curve and says so', async () => {
    const result: RunResult = makeRunResult()
    const equity = Array.from({ length: 10_000 }, (_, i) => ({
      time: T0 + i * HOUR,
      equity: 10_000 + 100 * Math.sin(i / 50) - (i === 5_000 ? 900 : 0),
    }))
    await writeRun(resultsDir, 'TEST-01', 'big', { ...result, equity })
    const res = await get('/api/backtests/TEST-01/big')
    expect(res.statusCode).toBe(200)
    const body = JSON.parse(res.body) as RunDetail
    expect(body.equitySampling.downsampled).toBe(true)
    expect(body.equitySampling.originalPoints).toBe(10_000)
    expect(body.equitySampling.returnedPoints).toBe(body.result.equity.length)
    expect(body.result.equity.length).toBeLessThanOrEqual(3000)
    expect(body.equitySampling.note).toMatch(/downsampled/)
    // First, last and the deepest trough survive.
    expect(body.result.equity[0]).toEqual(equity[0])
    expect(body.result.equity.at(-1)).toEqual(equity.at(-1))
    expect(body.result.equity).toContainEqual(equity[5_000])
  })

  it('caps the blocked-signal rows but counts every reason', async () => {
    const result = makeRunResult()
    const blocked = Array.from({ length: 2500 }, (_, i) => ({
      time: T0 + i * HOUR,
      symbol: 'BTCUSDT',
      side: 'short' as const,
      reason: i % 5 === 0 ? ('cooldown' as const) : ('shorts-disabled' as const),
    }))
    await writeRun(resultsDir, 'TEST-01', 'blocked', { ...result, blocked })
    const body = JSON.parse((await get('/api/backtests/TEST-01/blocked')).body) as RunDetail
    expect(body.blockedSampling).toEqual({
      truncated: true,
      total: 2500,
      returned: 2000,
      byReason: { cooldown: 500, 'shorts-disabled': 2000 },
    })
    expect(body.result.blocked).toHaveLength(2000)
    expect(body.result.blocked.at(-1)).toEqual(blocked.at(-1))
  })

  it('returns 404 for an unknown run or strategy', async () => {
    await writeRun(resultsDir, 'TEST-01', 'run-1', makeRunResult())
    expect((await get('/api/backtests/TEST-01/nope')).statusCode).toBe(404)
    expect((await get('/api/backtests/NOPE/run-1')).statusCode).toBe(404)
  })

  it('returns 404 (not 500) for a run when the results dir is missing', async () => {
    process.env.ALERTRADE_RESULTS_DIR = path.join(tmp, 'does-not-exist')
    const res = await get('/api/backtests/TEST-01/run-1')
    expect(res.statusCode).toBe(404)
  })

  it('returns 500 with a clear message when result.json is corrupt', async () => {
    await writeRun(resultsDir, 'TEST-01', 'broken', '{ nope')
    const res = await get('/api/backtests/TEST-01/broken')
    expect(res.statusCode).toBe(500)
    expect(JSON.parse(res.body)).toEqual({
      error: 'Run TEST-01/broken: result.json is not valid JSON',
    })
  })

  it.each([
    '/api/backtests/..%2F..%2Fsecret/run-1',
    '/api/backtests/TEST-01/..%2F..%2Fsecret',
    '/api/backtests/..%2Fsecret/run-1',
    '/api/backtests/TEST-01/a..b',
    '/api/backtests/TEST-01/.hidden',
    '/api/backtests/TEST-01/.',
    '/api/backtests/TEST%2001/run-1',
    '/api/backtests/TEST-01/run%00',
    '/api/backtests/TEST-01/%2Fetc%2Fpasswd',
    '/api/backtests/TEST-01/run%5C..%5C..%5Csecret',
  ])('rejects unsafe ids with 400: %s', async (url) => {
    // A run outside the results dir that a traversal would reach.
    await writeRun(tmp, 'secret', 'run-1', makeRunResult())
    const res = await get(url)
    expect(res.statusCode).toBe(400)
    expect(JSON.parse(res.body)).toEqual({ error: 'Invalid strategy or run id' })
  })

  it.each([
    // The router resolves or refuses these before the handler runs; either way nothing is served.
    '/api/backtests/%2E%2E/run-1',
    '/api/backtests/TEST-01/..',
    '/api/backtests/../secret/run-1',
    `/api/backtests/TEST-01/${'a'.repeat(200)}`,
  ])('never serves files for router-level traversal attempts: %s', async (url) => {
    await writeRun(tmp, 'secret', 'run-1', makeRunResult())
    const res = await get(url)
    expect([400, 404]).toContain(res.statusCode)
    expect(res.body).not.toContain('"trades":[')
  })

  describe('validation verdicts (results/<strategyId>/validate-*)', () => {
    it('reports null (not validated) when a strategy has no validation folder', async () => {
      await writeRun(resultsDir, 'TEST-01', 'run-1', makeRunResult())
      const list = JSON.parse((await get('/api/backtests')).body) as RunList
      expect(list.runs[0].validation).toBeNull()
      const detail = JSON.parse((await get('/api/backtests/TEST-01/run-1')).body) as RunDetail
      expect(detail.validation).toBeNull()
    })

    it("exposes the strategy's latest verdict on the list and the run detail", async () => {
      const result = makeRunResult()
      await writeRun(resultsDir, 'TEST-01', '20261208-050422-aaaaaaaa', result)
      await writeValidation(
        resultsDir,
        'TEST-01',
        'validate-is-20261207-060000-11111111',
        makeValidation({ verdict: 'FAIL', startedAt: '2026-12-07T06:00:00.000Z' }),
      )
      await writeValidation(
        resultsDir,
        'TEST-01',
        'validate-oos-20261208-060000-22222222',
        makeValidation({
          stage: 'oos',
          verdict: 'PASS-OOS (next: cross-feed/sealed)',
          startedAt: '2026-12-08T06:00:00.000Z',
          spec: {
            params: result.spec.params,
            exchange: 'binance',
            symbols: ['BTCUSDT'],
            interval: '1h',
            window: { start: '2023-01-01', end: '2024-01-01' },
          } as never,
        }),
      )
      // Another strategy's validation never leaks across.
      await writeValidation(
        resultsDir,
        'OTHER',
        'validate-is-20261209-000000-33333333',
        makeValidation(),
      )

      const list = JSON.parse((await get('/api/backtests')).body) as RunList
      expect(list.runs).toHaveLength(1)
      expect(list.runs[0].validation).toEqual({
        verdict: 'PASS-OOS (next: cross-feed/sealed)',
        stage: 'oos',
        folder: 'validate-oos-20261208-060000-22222222',
        startedAt: '2026-12-08T06:00:00.000Z',
        paramsMatch: true,
      })

      const detail = JSON.parse(
        (await get('/api/backtests/TEST-01/20261208-050422-aaaaaaaa')).body,
      ) as RunDetail
      expect(detail.validation?.verdict).toBe('PASS-OOS (next: cross-feed/sealed)')
      expect(detail.validation?.gates.map((g) => [g.id, g.status])).toEqual([
        ['1-is', 'fail'],
        ['3-placebo', 'not-testable'],
      ])
      expect(detail.validation?.gates[0].measured).toEqual({ trades: 120, expectancyR: 0.02 })
      expect(detail.validation?.matchesRun).toEqual({
        params: true,
        exchange: true,
        interval: true,
        symbols: true,
        window: false,
      })
    })

    it('flags a validation that used different parameters', async () => {
      await writeRun(resultsDir, 'TEST-01', 'run-1', makeRunResult())
      await writeValidation(
        resultsDir,
        'TEST-01',
        'validate-is-20261208-060000-11111111',
        makeValidation({ spec: { params: { lookback: 99 } } as never }),
      )
      const list = JSON.parse((await get('/api/backtests')).body) as RunList
      expect(list.runs[0].validation?.paramsMatch).toBe(false)
      const detail = JSON.parse((await get('/api/backtests/TEST-01/run-1')).body) as RunDetail
      expect(detail.validation?.matchesRun.params).toBe(false)
      expect(detail.validation?.matchesRun.exchange).toBeNull()
    })

    it('skips unreadable or verdict-less validation.json files', async () => {
      await writeRun(resultsDir, 'TEST-01', 'run-1', makeRunResult())
      await writeValidation(
        resultsDir,
        'TEST-01',
        'validate-is-20261201-000000-11111111',
        makeValidation({ verdict: 'FAIL', startedAt: '2026-12-01T00:00:00.000Z' }),
      )
      await writeValidation(
        resultsDir,
        'TEST-01',
        'validate-oos-20261208-000000-22222222',
        '{ half',
      )
      await writeValidation(resultsDir, 'TEST-01', 'validate-oos-20261209-000000-33333333', {
        kind: 'validation',
      })
      const detail = JSON.parse((await get('/api/backtests/TEST-01/run-1')).body) as RunDetail
      expect(detail.validation?.folder).toBe('validate-is-20261201-000000-11111111')
      expect(detail.validation?.verdict).toBe('FAIL')
    })
  })

  it('exposes no write endpoints', async () => {
    await writeRun(resultsDir, 'TEST-01', 'run-1', makeRunResult())
    const app = await createApp()
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      const list = await app.inject({ method, url: '/api/backtests' })
      const one = await app.inject({ method, url: '/api/backtests/TEST-01/run-1' })
      expect(list.statusCode).toBe(404)
      expect(one.statusCode).toBe(404)
    }
    await app.close()
  })
})
