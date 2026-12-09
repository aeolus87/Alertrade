import { describe, it, expect, afterEach } from 'vitest'
import { existsSync } from 'node:fs'
import path from 'node:path'
import {
  downsampleEquity,
  findAlertradeRoot,
  isSafeSegment,
  isValidBotId,
  parseEventsLimit,
  resolveResultsDir,
  safeJoin,
} from './index.js'

describe('isSafeSegment', () => {
  it.each(['TEAM-01', 'PA-14', '20261208T101500Z-abcdef12', 'bot_1', 'a.b', '-x', '_x'])(
    'accepts %s',
    (id) => expect(isSafeSegment(id)).toBe(true),
  )

  it.each([
    '',
    '.',
    '..',
    '.hidden',
    'a..b',
    '../x',
    'a/b',
    'a\\b',
    'a b',
    'a\0b',
    'é',
    'a'.repeat(129),
    undefined,
    42,
  ])('rejects %j', (id) => expect(isSafeSegment(id)).toBe(false))
})

describe('isValidBotId', () => {
  it('also applies the package bot-id rule', () => {
    expect(isValidBotId('alpha-1')).toBe(true)
    expect(isValidBotId('_archive')).toBe(false)
    expect(isValidBotId('-x')).toBe(false)
    expect(isValidBotId('a'.repeat(65))).toBe(false)
  })
})

describe('safeJoin', () => {
  it('joins safe segments under the root', () => {
    expect(safeJoin('/r', 'TEAM-01', 'run')).toBe(path.resolve('/r/TEAM-01/run'))
  })

  it('throws on unsafe segments', () => {
    expect(() => safeJoin('/r', '..', 'x')).toThrow(/Unsafe/)
    expect(() => safeJoin('/r', 'a/../../b')).toThrow(/Unsafe/)
  })
})

describe('resolveResultsDir', () => {
  const saved = process.env.ALERTRADE_RESULTS_DIR
  afterEach(() => {
    if (saved === undefined) delete process.env.ALERTRADE_RESULTS_DIR
    else process.env.ALERTRADE_RESULTS_DIR = saved
  })

  it('prefers $ALERTRADE_RESULTS_DIR', () => {
    process.env.ALERTRADE_RESULTS_DIR = '  /tmp/somewhere/results  '
    expect(resolveResultsDir()).toBe(path.resolve('/tmp/somewhere/results'))
  })

  it('defaults to <repo root>/results, independent of the cwd', () => {
    delete process.env.ALERTRADE_RESULTS_DIR
    const root = findAlertradeRoot()
    expect(root).not.toBeNull()
    expect(existsSync(path.join(root!, 'pnpm-workspace.yaml'))).toBe(true)
    expect(resolveResultsDir()).toBe(path.join(root!, 'results'))
  })
})

describe('downsampleEquity', () => {
  const curve = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ time: i, equity: 1000 + Math.sin(i / 37) * 50 }))

  it('returns small curves unchanged', () => {
    const c = curve(3000)
    expect(downsampleEquity(c)).toEqual(c)
  })

  it('shrinks large curves, keeps endpoints, extremes and time order', () => {
    const c = curve(50_000)
    c[12_345] = { time: 12_345, equity: 1 }
    c[40_000] = { time: 40_000, equity: 99_999 }
    const out = downsampleEquity(c)
    expect(out.length).toBeLessThanOrEqual(2000)
    expect(out.length).toBeGreaterThan(1000)
    expect(out[0]).toEqual(c[0])
    expect(out.at(-1)).toEqual(c.at(-1))
    expect(out).toContainEqual(c[12_345])
    expect(out).toContainEqual(c[40_000])
    for (let i = 1; i < out.length; i++) expect(out[i].time).toBeGreaterThan(out[i - 1].time)
  })
})

describe('parseEventsLimit', () => {
  it('defaults, caps and rejects', () => {
    expect(parseEventsLimit(undefined)).toBe(100)
    expect(parseEventsLimit('25')).toBe(25)
    expect(parseEventsLimit('5000')).toBe(1000)
    expect(parseEventsLimit('0')).toBeNull()
    expect(parseEventsLimit('-3')).toBeNull()
    expect(parseEventsLimit('ten')).toBeNull()
  })
})
