import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { run } from '../commands/run.js'
import { mergeCandles } from '../data/store.js'
import { getStrategy } from '../strategies/index.js'
import { syntheticCandles } from '../strategies/test-utils.js'
import { paramHash } from './hashes.js'
import { appendToRegister, parseRegister, recordRows } from './register.js'
import { runRow } from './register-rows.js'
import { assertUnsealAllowed, checkRunWindow, overlapsSealed, SealedWindowError } from './sealed.js'
import { REGISTER_TEMPLATE } from './test-fixtures.js'

let dir: string
let registerPath: string
let resultsDir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'alertrade-sealed-'))
  registerPath = path.join(dir, 'REGISTER.md')
  resultsDir = path.join(dir, 'results')
  await writeFile(registerPath, REGISTER_TEMPLATE)
})
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  await rm(dir, { recursive: true, force: true })
})

const row = (hyp: string, notes: string) =>
  runRow({
    date: '2026-12-08',
    hypothesis: hyp,
    stage: 'x',
    data: 'd',
    trades: 1,
    expectancyR: 0,
    profitFactorR: 0,
    maxDd: '–',
    verdict: 'n/a',
    notes,
  })

describe('sealed window overlap', () => {
  it('treats the end as exclusive: ending on 2025-06-01 does not touch the holdout', () => {
    expect(overlapsSealed('2025-06-01')).toBe(false)
    expect(overlapsSealed('2025-06-02')).toBe(true)
    expect(overlapsSealed('2024-01-01')).toBe(false)
  })

  it('checkRunWindow refuses an overlapping window without --unseal and explains why', () => {
    const opts = {
      strategyId: 'TEAM-01',
      start: '2024-01-01',
      end: '2026-01-01',
      paramHash: 'abcd1234',
    }
    expect(() => checkRunWindow({ ...opts, unseal: false })).toThrow(SealedWindowError)
    expect(() => checkRunWindow({ ...opts, unseal: false })).toThrow(
      /sealed holdout \(2025-06-01 onwards\)[\s\S]*--unseal/,
    )
    const ok = checkRunWindow({ ...opts, unseal: true })
    expect(ok.overlaps).toBe(true)
    expect(ok.warning).toMatch(/UNSEALED.*paramHash=abcd1234/)
    expect(checkRunWindow({ ...opts, end: '2025-06-01', unseal: false })).toStrictEqual({
      overlaps: false,
      warning: null,
    })
  })
})

describe('sealed stage guard', () => {
  const base = () => ({ strategyId: 'TEAM-01', paramHash: 'aaaa1111', registerPath, resultsDir })

  it('refuses without --unseal', async () => {
    await expect(assertUnsealAllowed({ ...base(), unseal: false })).rejects.toThrow(
      /without --unseal/,
    )
  })

  it('allows the first unseal, refuses a second one for the same params (REGISTER row or results dir)', async () => {
    await expect(assertUnsealAllowed({ ...base(), unseal: true })).resolves.toStrictEqual({
      unsealed: [],
      viewed: [],
    })
    await appendToRegister(registerPath, {
      runs: [row('TEAM-01', 'UNSEALED (one-shot sealed holdout); paramHash=aaaa1111')],
    })
    await expect(assertUnsealAllowed({ ...base(), unseal: true })).rejects.toThrow(
      /second unseal of TEAM-01 paramHash=aaaa1111.*R-0001/,
    )
    // Other params of the same strategy, or another strategy, are still allowed.
    await expect(
      assertUnsealAllowed({ ...base(), paramHash: 'bbbb2222', unseal: true }),
    ).resolves.toBeTruthy()
    await expect(
      assertUnsealAllowed({ ...base(), strategyId: 'PA-14', unseal: true }),
    ).resolves.toBeTruthy()
    // A sealed results dir alone also counts.
    const sealedDir = path.join(resultsDir, 'CB-02', 'validate-sealed-20261208-000000-deadbeef')
    await mkdir(sealedDir, { recursive: true })
    await writeFile(
      path.join(sealedDir, 'validation.json'),
      JSON.stringify({ spec: { paramHash: 'cccc3333' } }),
    )
    await expect(
      assertUnsealAllowed({ ...base(), strategyId: 'CB-02', paramHash: 'cccc3333', unseal: true }),
    ).rejects.toThrow(/results\/CB-02\/validate-sealed-/)
  })

  it('reports a pre-guard sealed view as a warning, not a refusal', async () => {
    await appendToRegister(registerPath, {
      runs: [row('TEAM-01', 'VIEWED-SEALED (pre-guard, untuned) paramHash=aaaa1111')],
    })
    const prior = await assertUnsealAllowed({ ...base(), unseal: true })
    expect(prior.unsealed).toStrictEqual([])
    expect(prior.viewed).toHaveLength(1)
  })
})

describe('run command sealed guard', () => {
  let dataDir: string
  beforeEach(async () => {
    dataDir = path.join(dir, 'data')
    vi.stubEnv('ALERTRADE_DATA_DIR', dataDir)
    vi.stubEnv('ALERTRADE_REGISTER', registerPath)
    // 2015-01-05 → 2025-12: reaches into the holdout.
    await mergeCandles(
      { exchange: 'binance', symbol: 'BTCUSDT', interval: '1d' },
      syntheticCandles('1d', 4000, 21),
      { source: 'test' },
      dataDir,
    )
  })

  it('refuses a window past 2025-06-01 without --unseal and writes nothing', async () => {
    await expect(
      run([
        '--strategy',
        'BASE-3',
        '--symbols',
        'BTCUSDT',
        '--start',
        '2025-01-01',
        '--end',
        '2025-09-01',
        '--out',
        resultsDir,
      ]),
    ).rejects.toThrow(
      /Refusing to run: the window 2025-01-01 → 2025-09-01 reaches into the sealed holdout/,
    )
    expect(recordRows(parseRegister(await readFile(registerPath, 'utf8')).runs)).toHaveLength(0)
  })

  it('runs with --unseal, warns, and logs one UNSEALED row that blocks a later sealed validation of those params', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await run([
      '--strategy',
      'BASE-3',
      '--symbols',
      'BTCUSDT',
      '--start',
      '2025-01-01',
      '--end',
      '2025-09-01',
      '--unseal',
      '--out',
      resultsDir,
    ])
    expect(warn.mock.calls.flat().join('\n')).toMatch(
      /UNSEALED: this window reaches into the sealed holdout[\s\S]*logged as R-0001/,
    )
    const doc = parseRegister(await readFile(registerPath, 'utf8'))
    const rows = recordRows(doc.runs)
    expect(rows).toHaveLength(1)
    const hash = paramHash(getStrategy('BASE-3').defaultParams)
    expect(rows[0][2]).toBe('BASE-3')
    expect(rows[0][3]).toBe('run --unseal')
    expect(rows[0][10]).toContain(`UNSEALED via run --unseal paramHash=${hash}`)
    await expect(
      assertUnsealAllowed({
        strategyId: 'BASE-3',
        paramHash: hash,
        unseal: true,
        registerPath,
        resultsDir,
      }),
    ).rejects.toThrow(/second unseal/)
  })

  it('leaves windows that end by 2025-06-01 alone', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await run([
      '--strategy',
      'BASE-3',
      '--symbols',
      'BTCUSDT',
      '--start',
      '2024-01-01',
      '--end',
      '2025-06-01',
      '--out',
      resultsDir,
    ])
    expect(recordRows(parseRegister(await readFile(registerPath, 'utf8')).runs)).toHaveLength(0)
  })
})
