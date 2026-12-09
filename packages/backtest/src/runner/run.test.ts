import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { run } from '../commands/run.js'
import { mergeCandles } from '../data/store.js'
import { getStrategy } from '../strategies/index.js'
import { SYNTH_T0, syntheticCandles } from '../strategies/test-utils.js'
import { INTERVAL_MS, type Candle } from '../types.js'
import { DataQualityError, loadRunData } from './index.js'

let dataDir: string
let outDir: string

async function store(symbol: string, interval: '1d' | '4h', candles: Candle[]): Promise<void> {
  await mergeCandles({ exchange: 'binance', symbol, interval }, candles, { source: 'test' }, dataDir)
}

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), 'alertrade-run-data-'))
  outDir = await mkdtemp(path.join(tmpdir(), 'alertrade-run-out-'))
  vi.stubEnv('ALERTRADE_DATA_DIR', dataDir)
  // 2015-01-05 → ~2018-04: 1200 daily bars.
  await store('BTCUSDT', '1d', syntheticCandles('1d', 1200, 7))
  // History that ends before the run window.
  await store('ETHUSDT', '1d', syntheticCandles('1d', 300, 8))
})
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  await rm(dataDir, { recursive: true, force: true })
  await rm(outDir, { recursive: true, force: true })
})

describe('loadRunData', () => {
  it('loads warm-up before start, reports skipped symbols and hashes the data', async () => {
    const strategy = getStrategy('BASE-3')
    const loaded = await loadRunData({
      strategy,
      exchange: 'binance',
      symbols: ['BTCUSDT', 'ETHUSDT', 'XRPUSDT'],
      start: '2017-01-01',
      end: '2018-01-01',
    })
    expect(loaded.symbols).toStrictEqual(['BTCUSDT'])
    expect(loaded.skipped.map((s) => s.symbol)).toStrictEqual(['ETHUSDT', 'XRPUSDT'])
    expect(loaded.skipped[0].reason).toMatch(/no 1d bars in the window/)
    expect(loaded.skipped[1].reason).toMatch(/pnpm backtest download --exchange binance --symbols XRPUSDT --intervals 1d/)
    expect(loaded.warmup.BTCUSDT).toBe(600)
    expect(loaded.data.BTCUSDT[600].openTime).toBe(Date.UTC(2017, 0, 1))
    expect(loaded.dataQuality.every((r) => r.ok)).toBe(true)
    expect(loaded.dataHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it('notes a short warm-up and loads resampled HTF series', async () => {
    await store('SOLUSDT', '4h', syntheticCandles('4h', 3000, 9))
    const loaded = await loadRunData({
      strategy: getStrategy('CB-02'),
      exchange: 'binance',
      symbols: ['SOLUSDT'],
      start: SYNTH_T0 + 20 * INTERVAL_MS['4h'],
      end: SYNTH_T0 + 3000 * INTERVAL_MS['4h'],
    })
    expect(loaded.warmup.SOLUSDT).toBe(20)
    expect(loaded.htfData.SOLUSDT['1d']?.length).toBeGreaterThan(400)
    expect(loaded.htfData.SOLUSDT['1w']?.length).toBeGreaterThan(60)
    expect(loaded.dataQuality.map((r) => r.interval)).toStrictEqual(['4h', '1d', '1w'])
    expect(loaded.dataQuality[0].problems.join(' ')).toMatch(/only 20 warm-up bars/)
  })

  it('refuses a series that fails the quality check unless allowBadData', async () => {
    const gappy = syntheticCandles('1d', 900, 10).filter((c, i) => i < 700 || i > 710)
    await store('LTCUSDT', '1d', gappy)
    const options = {
      strategy: getStrategy('PA-14'),
      exchange: 'binance' as const,
      symbols: ['LTCUSDT'],
      start: '2016-06-01',
      end: '2017-06-01',
    }
    await expect(loadRunData(options)).rejects.toBeInstanceOf(DataQualityError)
    const loaded = await loadRunData({ ...options, allowBadData: true })
    expect(loaded.badSeries).toHaveLength(1)
  })

  it('throws with every reason when no symbol is usable', async () => {
    await expect(
      loadRunData({ strategy: getStrategy('CR-02'), exchange: 'binance', symbols: ['BTCUSDT'], start: '2017-01-01', end: '2018-01-01' }),
    ).rejects.toThrow(/CR-02: no symbol has usable binance 5m data[\s\S]*BTCUSDT: no stored binance 5m candles/)
  })
})

describe('run command', () => {
  it('writes result.json, trades.csv, equity.csv and report.md and prints a summary', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await run([
      '--strategy', 'BASE-3',
      '--symbols', 'BTCUSDT,ETHUSDT',
      '--start', '2016-01-01',
      '--end', '2018-01-01',
      '--param', 'atrStopMult=2',
      '--no-shorts',
      '--out', outDir,
    ])
    expect(warn.mock.calls.flat().join('\n')).toMatch(/skipped ETHUSDT/)
    const summary = log.mock.calls.flat().join('\n')
    expect(summary).toMatch(/BASE-3 · binance 1d · 1 symbol\(s\) · 2016-01-01 → 2018-01-01 · shorts off/)
    expect(summary).toMatch(/trades \d+ · win .* expectancy .* \[.*\] · PF/)

    const runs = await readdir(path.join(outDir, 'BASE-3'))
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatch(/^\d{8}-\d{6}-[0-9a-f]{8}$/)
    const dir = path.join(outDir, 'BASE-3', runs[0])
    expect((await readdir(dir)).sort()).toStrictEqual(['equity.csv', 'report.md', 'result.json', 'trades.csv'])

    const result = JSON.parse(await readFile(path.join(dir, 'result.json'), 'utf8'))
    expect(result.spec.params.atrStopMult).toBe(2)
    expect(result.spec.config.risk.allowShorts).toBe(false)
    const trades = (await readFile(path.join(dir, 'trades.csv'), 'utf8')).trim().split('\n')
    expect(trades[0]).toMatch(/^id,symbol,side,tag,signalTime/)
    expect(trades.length - 1).toBe(result.trades.length)
    expect(result.trades.length).toBeGreaterThan(0)

    const report = await readFile(path.join(dir, 'report.md'), 'utf8')
    for (const section of ['## Spec', '## Data quality', '## Metrics', '### By year', '### By symbol', '### By side', '## Blocked signals', '## Buy & hold comparison', '## Caveats']) {
      expect(report).toContain(section)
    }
    expect(report).toContain('| Metric | Value | Trades | Expectancy 95% CI |')
    expect(report).toMatch(/`atrStopMult`\* \| `2`/)
    expect(report).toContain('ETHUSDT: no 1d bars in the window')
    expect(report).toMatch(/Intrabar assumption/)
  })

  it('rejects unknown params and baskets on the wrong exchange', async () => {
    await expect(run(['--strategy', 'BASE-3', '--symbols', 'BTCUSDT', '--param', 'nope=1'])).rejects.toThrow(/no parameter 'nope'/)
    await expect(run(['--strategy', 'BASE-3', '--basket', 'majors', '--exchange', 'coinbase'])).rejects.toThrow(/defined on binance, mexc/)
    await expect(run(['--strategy', 'BASE-3', '--risk', '0'])).rejects.toThrow(/--risk must be/)
    await expect(run(['--strategy', 'NOPE'])).rejects.toThrow(/Unknown strategy: NOPE[\s\S]*TEAM-01/)
  })
})
