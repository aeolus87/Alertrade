import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { run } from '../commands/validate.js'
import { mergeCandles } from '../data/store.js'
import { getStrategy } from '../strategies/index.js'
import { syntheticCandles } from '../strategies/test-utils.js'
import { DEFAULT_COSTS, DEFAULT_RISK, type Exchange, type ValidationReport } from '../types.js'
import { VERDICTS } from './constants.js'
import { computeVerdict } from './gates.js'
import { parseRegister, recordRows } from './register.js'
import { buildSpecDocument } from './specs.js'
import { REGISTER_TEMPLATE } from './test-fixtures.js'

let root: string
let dataDir: string
let outDir: string
let specsDir: string
let registerPath: string

async function store(exchange: Exchange, symbol: string, seed: number): Promise<void> {
  // 2015-01-05 → 2026-03: IS, OOS and part of the sealed window.
  await mergeCandles(
    { exchange, symbol, interval: '1d' },
    syntheticCandles('1d', 4100, seed),
    { source: 'test' },
    dataDir,
  )
}

const baseArgs = () => [
  '--strategy',
  'PA-13',
  '--symbols',
  'BTCUSDT,ETHUSDT',
  '--placebo-runs',
  '20',
  '--mc-runs',
  '100',
  '--workers',
  '0',
  '--out',
  outDir,
  '--register',
  registerPath,
  '--specs-dir',
  specsDir,
]

async function reports(stage: string): Promise<Array<{ dir: string; report: ValidationReport }>> {
  const dir = path.join(outDir, 'PA-13')
  const names = (await readdir(dir).catch(() => [] as string[]))
    .filter((n) => n.startsWith(`validate-${stage}-`))
    .sort()
  return Promise.all(
    names.map(async (n) => ({
      dir: path.join(dir, n),
      report: JSON.parse(
        await readFile(path.join(dir, n, 'validation.json'), 'utf8'),
      ) as ValidationReport,
    })),
  )
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'alertrade-validate-'))
  dataDir = path.join(root, 'data')
  outDir = path.join(root, 'results')
  specsDir = path.join(root, 'specs')
  registerPath = path.join(root, 'REGISTER.md')
  vi.stubEnv('ALERTRADE_DATA_DIR', dataDir)
  await writeFile(registerPath, REGISTER_TEMPLATE)
  await store('binance', 'BTCUSDT', 31)
  await store('binance', 'ETHUSDT', 32)
  // Coinbase has BTC only (same candles as Binance here); MEXC has nothing.
  await store('coinbase', 'BTCUSD', 31)
  await mkdir(specsDir, { recursive: true })
  const spec = buildSpecDocument({
    strategy: getStrategy('PA-13'),
    hypothesis: 'test hypothesis',
    registered: '2026-12-08',
    exchange: 'binance',
    basket: null,
    symbols: ['BTCUSDT', 'ETHUSDT'],
    engine: { costs: { ...DEFAULT_COSTS }, risk: { ...DEFAULT_RISK } },
  })
  await writeFile(path.join(specsDir, 'PA-13.json'), JSON.stringify(spec, null, 2))
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})

describe('validate command (end to end, synthetic data)', () => {
  it('runs the IS gates, writes validation.json + validation.md and appends REGISTER rows', async () => {
    await run(baseArgs())
    const [{ dir, report }] = await reports('is')
    expect(path.basename(dir)).toMatch(/^validate-is-\d{8}-\d{6}-[0-9a-f]{8}$/)
    expect((await readdir(dir)).sort()).toStrictEqual(['validation.json', 'validation.md'])

    expect(report.kind).toBe('validation')
    expect(report.stage).toBe('is')
    expect(report.spec.window).toStrictEqual({ start: '2019-01-01', end: '2024-01-01' })
    expect(report.gates.map((g) => g.id)).toStrictEqual([
      '1-is',
      'ruin',
      '2a-neighbourhood',
      '2b-costs-x2',
      '2c-direction',
      '2d-monte-carlo',
      '2e-slot-order',
      '3-placebo',
      '5-cross-feed',
      '2f-equity-bootstrap',
      '7-baselines',
      '6-dsr',
    ])
    expect(report.verdict).toBe(computeVerdict('is', report.gates).verdict)
    expect([VERDICTS.fail, VERDICTS.is]).toContain(report.verdict)
    expect(report.verdict).not.toMatch(/profitable|ready/i)
    expect(report.metrics.trades).toBeGreaterThan(200)

    // Robustness: PA-13 has one numeric parameter (stateLookback) and one string (skipped).
    const nb = report.gates[2]
    expect(nb.measured.neighbours).toBe(2)
    expect(nb.measured.skipped).toStrictEqual(['sameBarRule'])
    expect(report.trialCount).toStrictEqual({
      registerRows: 0,
      neighbours: 2,
      current: 1,
      total: 3,
    })

    // Placebo: 20 matched runs, choices documented.
    expect(report.placebo?.runs).toBe(20)
    expect(report.placebo?.workers).toBe(0)
    expect(report.placebo?.match.choices.length).toBeGreaterThanOrEqual(6)
    expect(report.placebo?.match.targetTrades).toBe(report.metrics.trades)
    expect(Math.abs((report.placebo?.trades.p50 ?? 0) - report.metrics.trades)).toBeLessThanOrEqual(
      0.1 * report.metrics.trades,
    )
    expect(report.monteCarlo?.runs).toBe(100)

    // Cross-feed: coinbase overlaps on BTC (identical candles → same result), mexc has no data.
    const crossFeed = report.gates.find((g) => g.id === '5-cross-feed')
    const feeds = crossFeed?.measured.feeds as Array<Record<string, unknown>>
    const coinbase = feeds.find((f) => f.exchange === 'coinbase')
    const mexc = feeds.find((f) => f.exchange === 'mexc')
    expect(coinbase).toMatchObject({
      status: 'tested',
      symbols: ['BTCUSDT→BTCUSD'],
      pass: true,
      ratio: 1,
    })
    expect(mexc).toMatchObject({ status: 'not-testable', pass: null })
    expect(crossFeed?.status).toBe('pass')

    // Slot-order sensitivity: informational only, whether it ran or was skipped.
    const slot = report.gates.find((g) => g.id === '2e-slot-order')
    expect(slot?.status).toBe('info')
    if (slot?.measured.skipped === false) expect(slot.measured.runs).toHaveLength(5)
    expect(report.spec.config.risk).toMatchObject({ slotOrder: 'random', slotSeed: 1 })

    expect(report.spec.preRegistration).toMatchObject({ found: true, matches: true })
    expect(report.dsr?.trials).toBe(3)
    expect(report.dataHashes['binance:is']).toMatch(/^[0-9a-f]{64}$/)
    expect(report.timings.total).toBeGreaterThan(0)
    expect(report.registerRunId).toBe('R-0001')

    const md = await readFile(path.join(dir, 'validation.md'), 'utf8')
    for (const section of [
      '**Verdict: ',
      '## Gates',
      '## Placebo',
      'Matching choices:',
      '## Monte Carlo reshuffle',
      '2e-slot-order Slot-order sensitivity',
      'slot order random (seed 1)',
      '## Deflated Sharpe ratio',
      '## Timings',
    ]) {
      expect(md).toContain(section)
    }

    const doc = parseRegister(await readFile(registerPath, 'utf8'))
    const hyps = recordRows(doc.hypotheses)
    expect(hyps).toHaveLength(1)
    expect(hyps[0][0]).toBe('PA-13')
    expect(hyps[0][2]).toMatch(/^specs\/PA-13\.json \(source sources\//)
    const runs = recordRows(doc.runs)
    expect(runs).toHaveLength(1)
    expect(runs[0].slice(0, 4)).toStrictEqual(['R-0001', runs[0][1], 'PA-13', 'validate-is'])
    expect(runs[0][9]).toBe(report.verdict)
    expect(runs[0][10]).toContain(`paramHash=${report.spec.paramHash}`)
    expect(runs[0][10]).toContain('spec matches')
  })

  it('refuses OOS without an IS pass unless --force (logged), and counts earlier register rows as trials', async () => {
    await run(baseArgs())
    const [{ report: is }] = await reports('is')
    expect(is.verdict).toBe(VERDICTS.fail)
    await expect(run([...baseArgs(), '--stage', 'oos'])).rejects.toThrow(
      /Refusing --stage oos: no IS validation pass for PA-13 configHash=/,
    )
    await run([...baseArgs(), '--stage', 'oos', '--force'])
    const [{ report: oos }] = await reports('oos')
    expect(oos.forced).toBe(true)
    expect(oos.spec.window).toStrictEqual({ start: '2024-01-01', end: '2025-06-01' })
    expect(oos.gates.map((g) => g.id)).toStrictEqual([
      '4-oos',
      'ruin',
      '2e-slot-order',
      '5-cross-feed',
      '2f-equity-bootstrap',
      '7-baselines',
      '6-dsr',
    ])
    expect(oos.gates[0].measured.isExpectancyR).toBeCloseTo(is.metrics.expectancyR, 10)
    expect(oos.trialCount.registerRows).toBe(1)
    expect(oos.placebo).toBeNull()
    expect([VERDICTS.fail, VERDICTS.oos]).toContain(oos.verdict)
    const runs = recordRows(parseRegister(await readFile(registerPath, 'utf8')).runs)
    expect(runs.map((r) => r[3])).toStrictEqual(['validate-is', 'validate-oos'])
    expect(runs[1][10]).toContain('FORCED')
  })

  it('opens the sealed holdout once per params: needs --unseal, logs UNSEALED, refuses a second time', async () => {
    await expect(run([...baseArgs(), '--stage', 'sealed', '--force'])).rejects.toThrow(
      /without --unseal/,
    )
    await run([...baseArgs(), '--stage', 'sealed', '--unseal', '--force'])
    const [{ report }] = await reports('sealed')
    expect(report.unsealed).toBe(true)
    expect(report.spec.window.start).toBe('2025-06-01')
    expect(report.gates.map((g) => g.id)).toStrictEqual([
      'sealed',
      'ruin',
      '2e-slot-order',
      '2f-equity-bootstrap',
      '7-baselines',
      '6-dsr',
    ])
    const runs = recordRows(parseRegister(await readFile(registerPath, 'utf8')).runs)
    expect(runs).toHaveLength(1)
    expect(runs[0][10]).toMatch(new RegExp(`^UNSEALED .*paramHash=${report.spec.paramHash}`))
    await expect(run([...baseArgs(), '--stage', 'sealed', '--unseal', '--force'])).rejects.toThrow(
      /second unseal of PA-13/,
    )
    // A different parameter set is a different hypothesis: allowed.
    await run([
      ...baseArgs(),
      '--stage',
      'sealed',
      '--unseal',
      '--force',
      '--param',
      'stateLookback=400',
    ])
    expect(await reports('sealed')).toHaveLength(2)
  })
})
