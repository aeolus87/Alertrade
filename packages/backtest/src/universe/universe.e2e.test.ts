import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { run as runCommand } from '../commands/run.js'
import { run as runValidate } from '../commands/validate.js'
import { mergeCandles, readStoredRows } from '../data/store.js'
import { DAY_MS } from '../data/time.js'
import { runBacktest } from '../engine/run.js'
import { loadUniverseRunData } from '../runner/load-universe.js'
import { getStrategy } from '../strategies/index.js'
import { syntheticCandles } from '../strategies/test-utils.js'
import { DEFAULT_COSTS, DEFAULT_RISK, type Candle, type ValidationReport } from '../types.js'
import { derivePlaceboMatch } from '../validate/placebo.js'
import { packCandles, runPlaceboJob, unpackCandles } from '../validate/placebo-pool.js'
import { parseRegister, recordRows } from '../validate/register.js'
import {
  buildSpecDocument,
  checkPreRegistration,
  pointInTimeSpec,
  specMembership,
} from '../validate/specs.js'
import { REGISTER_TEMPLATE } from '../validate/test-fixtures.js'
import { buildUniverse } from './build.js'
import { MembershipIndex, withUniverse } from './gate.js'
import { UNIVERSE_ID, UNIVERSE_RULE } from './rules.js'
import { buildUniverseFromStore, readUniverse, universePath, writeUniverse } from './store.js'

const D = DAY_MS
const day = (s: string) => Date.parse(`${s}T00:00:00Z`)

let root: string
let dataDir: string

/** Synthetic daily series (2015-01-05 → 2026-03) cut to [from, to) with optional gap and volume scale. */
function series(
  seed: number,
  o: { from?: string; to?: string; gap?: [string, string]; volume?: number } = {},
): Candle[] {
  const from = o.from ? day(o.from) : -Infinity
  const to = o.to ? day(o.to) : Infinity
  const gap = o.gap ? [day(o.gap[0]), day(o.gap[1])] : null
  return syntheticCandles('1d', 4100, seed)
    .filter((c) => c.openTime >= from && c.openTime < to)
    .filter((c) => !gap || c.openTime < gap[0] || c.openTime >= gap[1])
    .map((c) => ({ ...c, volume: c.volume * (o.volume ?? 1) }))
}

async function store(symbol: string, candles: Candle[]): Promise<void> {
  await mergeCandles(
    { exchange: 'binance', symbol, interval: '1d' },
    candles,
    { source: 'test' },
    dataDir,
  )
}

/**
 * Five coins plus a stablecoin: AAA/KKK from the start; CCC listed 2020-06; DDD delisted
 * 2021-03-15; EEE halted 20 days in 2022 (two listings: EEEUSDT and EEEUSDT#2).
 */
async function storeUniverseData(): Promise<void> {
  await store('AAAUSDT', series(31, { volume: 5 }))
  await store('KKKUSDT', series(32, { volume: 4 }))
  await store('CCCUSDT', series(33, { from: '2020-06-01', volume: 3 }))
  await store('DDDUSDT', series(34, { to: '2021-03-15', volume: 2 }))
  await store('EEEUSDT', series(35, { gap: ['2022-03-01', '2022-03-21'] }))
  await store('USDCUSDT', series(36, { volume: 100 }))
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'alertrade-universe-'))
  dataDir = path.join(root, 'data')
  vi.stubEnv('ALERTRADE_DATA_DIR', dataDir)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})

describe('universe from the store', () => {
  it('builds from stored candles (store listing, exclusions applied), writes and reads the file', async () => {
    await storeUniverseData()
    const doc = await buildUniverseFromStore({ dataDir, builtAt: '2026-12-08T00:00:00.000Z' })
    expect(doc.inputs.symbols).toBe(5)
    expect(doc.inputs.candidateListing).toBeNull()
    expect(doc.excludedSymbols).toStrictEqual({ 'stablecoin-or-fiat': ['USDCUSDT'] })
    expect(doc.segments.map((s) => s.key)).toStrictEqual([
      'AAAUSDT',
      'CCCUSDT',
      'DDDUSDT',
      'EEEUSDT',
      'EEEUSDT#2',
      'KKKUSDT',
    ])
    // Same membership as the in-memory build over the same series.
    const series: Array<{ symbol: string; candles: Candle[] }> = []
    for (const symbol of ['AAAUSDT', 'CCCUSDT', 'DDDUSDT', 'EEEUSDT', 'KKKUSDT']) {
      series.push({
        symbol,
        candles: await readStoredRows(
          { exchange: 'binance', symbol, interval: '1d' },
          undefined,
          dataDir,
        ),
      })
    }
    const memory = buildUniverse({ series, dataHash: doc.inputs.dataHash, builtAt: doc.builtAt })
    expect(memory.quarters).toStrictEqual(doc.quarters)
    expect(memory.segments).toStrictEqual(doc.segments)

    const q = (label: string) =>
      doc.quarters.find((x) => x.label === label)?.members.map((m) => m.key)
    expect(q('2020-Q3')?.slice().sort()).toStrictEqual(['AAAUSDT', 'DDDUSDT', 'EEEUSDT', 'KKKUSDT'])
    expect(q('2020-Q4')).toContain('CCCUSDT') // 2020-06-01 + 90 days < 2020-10-01
    expect(q('2021-Q2')).not.toContain('DDDUSDT')
    expect(q('2022-Q2')).not.toContain('EEEUSDT') // halted at the rebalance
    expect(q('2022-Q3')).toContain('EEEUSDT#2')
    expect(q('2022-Q3')).not.toContain('EEEUSDT')

    const file = await writeUniverse(doc, dataDir)
    expect(file).toBe(universePath(UNIVERSE_ID, dataDir))
    const loaded = await readUniverse(UNIVERSE_ID, dataDir)
    expect(loaded.doc).toStrictEqual(doc)
    expect(loaded.fileSha256).toMatch(/^[0-9a-f]{64}$/)
    await expect(readUniverse('other-universe', dataDir)).rejects.toThrow(/Unknown universe/)
  })

  it('loads every listing that is a member in the window, with warm-up, and notes ended listings', async () => {
    await storeUniverseData()
    const doc = await buildUniverseFromStore({ dataDir })
    const strategy = getStrategy('BASE-3')
    const loaded = await loadUniverseRunData({
      strategy,
      universe: doc,
      start: '2021-01-01',
      end: '2023-01-01',
      dataDir,
    })
    expect(loaded.symbols).toStrictEqual([
      'AAAUSDT',
      'CCCUSDT',
      'DDDUSDT',
      'EEEUSDT',
      'EEEUSDT#2',
      'KKKUSDT',
    ])
    expect(loaded.universeKeys).toStrictEqual(loaded.symbols)
    // Warm-up: AAA has years of history before the start; EEE#2 starts inside the window.
    expect(loaded.warmup.AAAUSDT).toBeGreaterThanOrEqual(strategy.warmupBars)
    expect(loaded.data.AAAUSDT[loaded.warmup.AAAUSDT].openTime).toBe(day('2021-01-01'))
    expect(loaded.warmup['EEEUSDT#2']).toBe(0)
    expect(loaded.data['EEEUSDT#2'][0].openTime).toBe(day('2022-03-21'))
    // The first listing of EEE stops at its last bar before the halt.
    const eee = loaded.data.EEEUSDT
    expect(eee[eee.length - 1].openTime).toBe(day('2022-02-28'))
    expect(loaded.endedInWindow.map((e) => e.key)).toStrictEqual(['DDDUSDT', 'EEEUSDT'])
    expect(loaded.badSeries).toStrictEqual([])

    await expect(
      loadUniverseRunData({
        strategy: getStrategy('TEAM-01'),
        universe: doc,
        start: '2021-01-01',
        end: '2023-01-01',
        dataDir,
      }),
    ).rejects.toThrow(/built from 1d data only|higher-timeframe/)
  })

  it('gates placebo entries with the same membership', async () => {
    await storeUniverseData()
    const doc = await buildUniverseFromStore({ dataDir })
    const membership = MembershipIndex.fromDocument(doc)
    const strategy = getStrategy('BASE-3')
    const loaded = await loadUniverseRunData({
      strategy,
      universe: doc,
      start: '2019-01-01',
      end: '2024-01-01',
      dataDir,
    })
    const config = { costs: { ...DEFAULT_COSTS }, risk: { ...DEFAULT_RISK } }
    const result = runBacktest({
      strategy,
      config,
      data: loaded.data,
      start: loaded.start,
      end: loaded.end,
    })
    const match = derivePlaceboMatch(result.trades, loaded.data, '1d', strategy.sides)
    expect(match).not.toBeNull()
    const workload = {
      shape: match!.shape,
      interval: '1d' as const,
      config,
      start: loaded.start,
      end: loaded.end,
      packed: packCandles(loaded.data),
    }
    const candles = unpackCandles(workload.packed)
    // A placebo that enters on most bars: ungated it trades DDD after its drop-out; gated it can't.
    const job = { seed: 7, probability: 0.5 }
    const free = runPlaceboJob(workload, candles, job)
    const gated = runPlaceboJob({ ...workload, universe: membership.intervals }, candles, job)
    expect(gated.trades).toBeLessThan(free.trades)
    expect(gated.trades).toBeGreaterThan(0)
  })
})

describe('validate --universe (end to end, synthetic data)', () => {
  let outDir: string
  let specsDir: string
  let registerPath: string

  beforeEach(async () => {
    outDir = path.join(root, 'results')
    specsDir = path.join(root, 'specs')
    registerPath = path.join(root, 'REGISTER.md')
    await writeFile(registerPath, REGISTER_TEMPLATE)
    await storeUniverseData()
    await store('BTCUSDT', series(37))
    // Coinbase has BTC, so the cross-feed has one comparable symbol.
    await mergeCandles(
      { exchange: 'coinbase', symbol: 'BTCUSD', interval: '1d' },
      series(37),
      { source: 'test' },
      dataDir,
    )
    await writeUniverse(
      await buildUniverseFromStore({ dataDir, builtAt: '2026-12-08T00:00:00.000Z' }),
      dataDir,
    )
    await mkdir(specsDir, { recursive: true })
  })

  const args = () => [
    '--strategy',
    'BASE-3',
    '--universe',
    UNIVERSE_ID,
    '--placebo-runs',
    '10',
    '--mc-runs',
    '50',
    '--workers',
    '0',
    '--out',
    outDir,
    '--register',
    registerPath,
    '--specs-dir',
    specsDir,
  ]

  async function writeSpec(): Promise<void> {
    const universe = await readUniverse(UNIVERSE_ID, dataDir)
    const spec = buildSpecDocument({
      strategy: getStrategy('BASE-3'),
      hypothesis: 'test universe hypothesis',
      registered: '2026-12-08',
      exchange: 'binance',
      basket: null,
      symbols: [],
      engine: { costs: { ...DEFAULT_COSTS }, risk: { ...DEFAULT_RISK } },
      pointInTime: pointInTimeSpec(universe, ['test fact']),
    })
    await writeFile(
      path.join(specsDir, `BASE-3@${UNIVERSE_ID}.json`),
      JSON.stringify(spec, null, 2),
    )
  }

  it('runs the gates on the gated strategy and records the universe in the report, spec check and REGISTER', async () => {
    await writeSpec()
    await runValidate(args())
    const dir = path.join(outDir, 'BASE-3')
    const [name] = (await readdir(dir)).filter((n) => n.startsWith('validate-is-'))
    const report = JSON.parse(
      await readFile(path.join(dir, name, 'validation.json'), 'utf8'),
    ) as ValidationReport

    const u = report.spec.universe
    expect(u?.id).toBe(UNIVERSE_ID)
    expect(u?.quarters.map((q) => q.label)[0]).toBe('2019-Q1')
    expect(u?.quarters).toHaveLength(20)
    expect(u?.endedInWindow.map((e) => e.key)).toStrictEqual(['DDDUSDT', 'EEEUSDT'])
    expect(u?.exclusions.stablecoinsAndFiat).toContain('USDC')
    expect(report.spec.basket).toBe(UNIVERSE_ID)
    expect(report.spec.symbols).toStrictEqual([
      'AAAUSDT',
      'BTCUSDT',
      'CCCUSDT',
      'DDDUSDT',
      'EEEUSDT',
      'EEEUSDT#2',
      'KKKUSDT',
    ])
    expect(report.spec.preRegistration.found).toBe(true)
    expect(report.spec.preRegistration.differences).toStrictEqual([])
    expect(report.spec.preRegistration.specPath).toMatch(/BASE-3@binance-top30-pit\.json$/)
    expect(report.gates.map((g) => g.id)).toContain('5-cross-feed')
    expect(report.placebo?.runs).toBe(10)
    expect(report.placebo?.match.choices.join(' ')).toMatch(/universe binance-top30-pit/)
    expect(report.notes.some((n) => n.startsWith(`universe ${UNIVERSE_ID}: 7 listings`))).toBe(true)
    expect(report.notes.some((n) => n.includes('DDDUSDT 2021-03-14'))).toBe(true)

    // The same gated run reproduces the report, and every entry was signalled while a member.
    const universe = await readUniverse(UNIVERSE_ID, dataDir)
    const membership = MembershipIndex.fromDocument(universe.doc)
    const gated = withUniverse(getStrategy('BASE-3'), membership)
    const loaded = await loadUniverseRunData({
      strategy: gated,
      universe: universe.doc,
      start: '2019-01-01',
      end: '2024-01-01',
      dataDir,
    })
    expect(loaded.dataHash).toBe(report.dataHashes['binance:is'])
    const config = { costs: { ...DEFAULT_COSTS }, risk: { ...DEFAULT_RISK } }
    const rerun = runBacktest({
      strategy: gated,
      config,
      data: loaded.data,
      start: loaded.start,
      end: loaded.end,
    })
    expect(rerun.trades.length).toBe(report.metrics.trades)
    expect(rerun.trades.length).toBeGreaterThan(0)
    for (const t of rerun.trades)
      expect(membership.isMember(t.symbol, t.entryTime), t.id).toBe(true)

    const md = await readFile(path.join(dir, name, 'validation.md'), 'utf8')
    expect(md).toContain('## Universe')
    expect(md).toContain('point-in-time universe binance-top30-pit')
    expect(md).toContain('DDDUSDT: last bar 2021-03-14')

    const reg = parseRegister(await readFile(registerPath, 'utf8'))
    const hyps = recordRows(reg.hypotheses)
    expect(hyps.map((h) => h[0])).toStrictEqual([`BASE-3@${UNIVERSE_ID}`])
    expect(hyps[0][2]).toMatch(/^specs\/BASE-3@binance-top30-pit\.json/)
    const runs = recordRows(reg.runs)
    expect(runs[0][2]).toBe('BASE-3') // the strategy id, so trials accumulate across universes
    expect(runs[0][4]).toMatch(
      /^binance binance-top30-pit 1d 2019-01-01 → 2024-01-01 data [0-9a-f]{12}$/,
    )
    expect(runs[0][10]).toContain(`universe=${UNIVERSE_ID} (point-in-time, 7 listings, inputs `)
    expect(runs[0][10]).toContain('spec matches')
  })

  it('flags a spec whose membership or inputs differ, and a universe run without its own spec', async () => {
    const universe = await readUniverse(UNIVERSE_ID, dataDir)
    const membership = specMembership(universe)
    const base = {
      specsDir,
      strategyId: 'BASE-3',
      params: getStrategy('BASE-3').defaultParams,
      exchange: 'binance' as const,
      symbols: [],
      interval: '1d' as const,
      engine: { costs: { ...DEFAULT_COSTS }, risk: { ...DEFAULT_RISK } },
    }
    const identity = { id: UNIVERSE_ID, inputsDataHash: universe.doc.inputs.dataHash, membership }
    const missing = await checkPreRegistration({ ...base, universe: identity })
    expect(missing.found).toBe(false)
    expect(missing.differences[0]).toMatch(/BASE-3@binance-top30-pit\.json/)

    await writeSpec()
    expect((await checkPreRegistration({ ...base, universe: identity })).matches).toBe(true)
    const changed = { ...membership, '2020-Q1': 'AAAUSDT' }
    const { '2019-Q1': _dropped, ...fewer } = membership
    void _dropped
    const diff = await checkPreRegistration({
      ...base,
      universe: {
        ...identity,
        inputsDataHash: 'f'.repeat(64),
        membership: { ...changed, '2030-Q1': 'X' },
      },
    })
    expect(diff.differences).toStrictEqual([
      `universe input data: spec ${universe.doc.inputs.dataHash.slice(0, 12)} vs run ffffffffffff`,
      'universe members of 2020-Q1 differ from the spec',
      'universe quarter 2030-Q1 is not in the spec',
    ])
    const short = await checkPreRegistration({
      ...base,
      universe: { ...identity, membership: fewer },
    })
    expect(short.differences).toStrictEqual([
      "universe quarter 2019-Q1 of the spec is missing from the run's universe",
    ])
    // The fixed-symbol spec lookup is untouched by the universe spec.
    expect((await checkPreRegistration({ ...base, symbols: ['BTCUSDT'] })).found).toBe(false)
    expect(UNIVERSE_RULE.topN).toBe(30)
    expect(D).toBe(86_400_000)
  })

  it('run --universe gates the strategy and writes universe.json next to the result', async () => {
    const runsDir = path.join(root, 'runs')
    await runCommand(['--strategy', 'BASE-3', '--universe', UNIVERSE_ID, '--out', runsDir])
    const [name] = await readdir(path.join(runsDir, 'BASE-3'))
    const files = await readdir(path.join(runsDir, 'BASE-3', name))
    expect(files).toContain('universe.json')
    const info = JSON.parse(
      await readFile(path.join(runsDir, 'BASE-3', name, 'universe.json'), 'utf8'),
    ) as {
      id: string
      listings: string[]
    }
    expect(info.id).toBe(UNIVERSE_ID)
    expect(info.listings).toContain('EEEUSDT#2')
    const result = JSON.parse(
      await readFile(path.join(runsDir, 'BASE-3', name, 'result.json'), 'utf8'),
    ) as {
      spec: { strategyId: string; symbols: string[] }
    }
    expect(result.spec.strategyId).toBe('BASE-3')
    expect(result.spec.symbols).toStrictEqual(info.listings)
    await expect(
      runCommand(['--strategy', 'BASE-3', '--universe', UNIVERSE_ID, '--basket', 'majors']),
    ).rejects.toThrow(/only one of/)
  })

  it('refuses a universe together with a basket or symbols', async () => {
    await expect(runValidate([...args(), '--basket', 'majors'])).rejects.toThrow(/only one of/)
    await expect(runValidate([...args(), '--symbols', 'BTCUSDT'])).rejects.toThrow(/only one of/)
    await expect(runValidate([...args(), '--exchange', 'mexc'])).rejects.toThrow(
      /defined on binance/,
    )
  })
})
