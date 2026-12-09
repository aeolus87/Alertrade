import { describe, expect, it } from 'vitest'
import { DAY_MS } from '../data/time.js'
import { runBacktest } from '../engine/run.js'
import { getStrategy } from '../strategies/index.js'
import {
  DEFAULT_COSTS,
  DEFAULT_RISK,
  type Candle,
  type EngineConfig,
  type Strategy,
  type StrategyContext,
} from '../types.js'
import { configHash, canonicalJson } from '../validate/hashes.js'
import { createHash } from 'node:crypto'
import { buildUniverse, type CandidateSeries, type UniverseDocument } from './build.js'
import { MembershipIndex, membershipIntervals, withUniverse } from './gate.js'
import { nextQuarterStart, quarterLabel, quarterStart, quarterStarts } from './quarters.js'
import {
  UNIVERSE_EXCLUSIONS,
  UNIVERSE_RULE,
  candidateSymbols,
  classifyCandidates,
  isLeveragedToken,
} from './rules.js'
import { isLaterSegment, parseSegmentKey, segmentKey, splitSegments } from './segments.js'
import { membershipByQuarter, windowStats } from './summary.js'

const D = DAY_MS
const day = (s: string) => Date.parse(`${s}T00:00:00Z`)

/** Daily bars from `start`; `skip(i)` drops bar i (a gap), close/volume per bar index. */
function bars(
  start: string,
  n: number,
  o: {
    close?: (i: number) => number
    volume?: (i: number) => number
    skip?: (i: number) => boolean
  } = {},
): Candle[] {
  const out: Candle[] = []
  const t0 = day(start)
  for (let i = 0; i < n; i++) {
    if (o.skip?.(i)) continue
    const close = o.close?.(i) ?? 100
    out.push({
      openTime: t0 + i * D,
      open: close,
      high: close * 1.01,
      low: close * 0.99,
      close,
      volume: o.volume?.(i) ?? 1000,
    })
  }
  return out
}

const RULE3 = { ...UNIVERSE_RULE, topN: 3 }

function build(series: CandidateSeries[], rule = RULE3): UniverseDocument {
  return buildUniverse({ series, dataHash: 'test', builtAt: '2026-12-08T00:00:00.000Z', rule })
}

const quarter = (doc: UniverseDocument, label: string) => {
  const q = doc.quarters.find((x) => x.label === label)
  if (!q) throw new Error(`no quarter ${label}`)
  return q
}
const keys = (doc: UniverseDocument, label: string) => quarter(doc, label).members.map((m) => m.key)

describe('quarters', () => {
  it('rebalances on the first day of each calendar quarter at 00:00 UTC', () => {
    expect(quarterStart(day('2019-02-17') + 5 * 3600_000)).toBe(day('2019-01-01'))
    expect(quarterStart(day('2019-04-01'))).toBe(day('2019-04-01'))
    expect(quarterStart(day('2019-04-01') - 1)).toBe(day('2019-01-01'))
    expect(quarterStart(day('2019-12-31'))).toBe(day('2019-10-01'))
    expect(nextQuarterStart(day('2019-11-15'))).toBe(day('2020-01-01'))
    expect(nextQuarterStart(day('2020-01-01'))).toBe(day('2020-04-01'))
    expect(quarterLabel(day('2022-05-13'))).toBe('2022-Q2')
    expect(quarterLabel(day('2023-10-01'))).toBe('2023-Q4')
  })

  it('lists quarter starts inclusively and skips a start before `from`', () => {
    expect(quarterStarts(day('2019-01-01'), day('2019-10-01')).map(quarterLabel)).toStrictEqual([
      '2019-Q1',
      '2019-Q2',
      '2019-Q3',
      '2019-Q4',
    ])
    expect(quarterStarts(day('2019-01-02'), day('2019-09-30')).map(quarterLabel)).toStrictEqual([
      '2019-Q2',
      '2019-Q3',
    ])
  })
})

describe('candidate exclusions', () => {
  const listing = [
    'BTCUSDT',
    'ETHUSDT',
    'BNBUSDT',
    'EOSUSDT',
    'XRPUSDT',
    // stablecoins & fiat named in the rule, and others
    'USDCUSDT',
    'BUSDUSDT',
    'TUSDUSDT',
    'USDPUSDT',
    'PAXUSDT',
    'DAIUSDT',
    'FDUSDUSDT',
    'USTUSDT',
    'USTCUSDT',
    'SUSDUSDT',
    'EURUSDT',
    'GBPUSDT',
    'AUDUSDT',
    'TRYUSDT',
    'BRLUSDT',
    'USD1USDT',
    'AEURUSDT',
    // leveraged tokens
    'BTCUPUSDT',
    'BTCDOWNUSDT',
    'ETHBULLUSDT',
    'EOSBEARUSDT',
    'BULLUSDT',
    'BEARUSDT',
    'XRPUPUSDT',
    // not leveraged tokens: the part before the suffix is not a listed coin
    'JUPUSDT',
    'SYRUPUSDT',
    // wrapped / pegged / commodity
    'WBTCUSDT',
    'BETHUSDT',
    'PAXGUSDT',
    'XAUTUSDT',
    // other quote assets and unsupported tickers
    'BTCBUSD',
    'ETHBTC',
    'BNBUSDC',
    '币安人生USDT',
    'USDT',
  ]

  it('keeps coins and drops stablecoins, fiat, leveraged and wrapped/pegged tokens', () => {
    expect(candidateSymbols(listing)).toStrictEqual([
      'BNBUSDT',
      'BTCUSDT',
      'EOSUSDT',
      'ETHUSDT',
      'JUPUSDT',
      'SYRUPUSDT',
      'XRPUSDT',
    ])
    const reasons = Object.fromEntries(
      classifyCandidates(listing).map((d) => [d.symbol, d.excluded]),
    )
    for (const s of [
      'USDCUSDT',
      'BUSDUSDT',
      'FDUSDUSDT',
      'USTCUSDT',
      'EURUSDT',
      'BRLUSDT',
      'USD1USDT',
    ])
      expect(reasons[s]).toBe('stablecoin-or-fiat')
    for (const s of [
      'BTCUPUSDT',
      'BTCDOWNUSDT',
      'ETHBULLUSDT',
      'EOSBEARUSDT',
      'BULLUSDT',
      'BEARUSDT',
    ])
      expect(reasons[s]).toBe('leveraged-token')
    for (const s of ['WBTCUSDT', 'BETHUSDT', 'PAXGUSDT', 'XAUTUSDT'])
      expect(reasons[s]).toBe('wrapped-pegged-commodity')
    for (const s of ['BTCBUSD', 'ETHBTC', 'BNBUSDC', 'USDT']) expect(reasons[s]).toBe('not-usdt')
    expect(reasons['币安人生USDT']).toBe('unsupported-symbol')
  })

  it('names every exclusion the rule lists in the one constant', () => {
    for (const base of [
      'USDC',
      'BUSD',
      'TUSD',
      'USDP',
      'PAX',
      'DAI',
      'FDUSD',
      'UST',
      'USTC',
      'SUSD',
    ])
      expect(UNIVERSE_EXCLUSIONS.stablecoinsAndFiat).toContain(base)
    for (const base of ['EUR', 'GBP', 'AUD', 'TRY', 'BRL'])
      expect(UNIVERSE_EXCLUSIONS.stablecoinsAndFiat).toContain(base)
    expect(UNIVERSE_EXCLUSIONS.leveragedTokenSuffixes).toStrictEqual(['UP', 'DOWN', 'BULL', 'BEAR'])
    for (const base of ['WBTC', 'BETH', 'PAXG', 'XAUT'])
      expect(UNIVERSE_EXCLUSIONS.wrappedPeggedCommodity).toContain(base)
  })

  it('drops the tokenized stocks / ETFs but keeps earlier crypto bases ending in B', () => {
    const d = Object.fromEntries(
      classifyCandidates(['NVDABUSDT', 'SPYBUSDT', 'BBUSDT', 'YBUSDT', 'BTCUSDT']).map((x) => [
        x.symbol,
        x.excluded,
      ]),
    )
    expect(d).toStrictEqual({
      BBUSDT: null,
      BTCUSDT: null,
      NVDABUSDT: 'tokenized-equity',
      SPYBUSDT: 'tokenized-equity',
      YBUSDT: null,
    })
    expect(UNIVERSE_EXCLUSIONS.tokenizedEquities.every((b) => b.endsWith('B'))).toBe(true)
  })

  it('a leveraged-token suffix needs a listed underlying (or none)', () => {
    const bases = new Set(['BTC', 'ETH', 'J'])
    expect(isLeveragedToken('BTCUP', bases)).toBe(true)
    expect(isLeveragedToken('BULL', bases)).toBe(true)
    expect(isLeveragedToken('JUP', bases)).toBe(true) // only because 'J' is listed here
    expect(isLeveragedToken('JUP', new Set(['BTC']))).toBe(false)
    expect(isLeveragedToken('SYRUP', bases)).toBe(false)
  })
})

describe('listing segments', () => {
  it('splits a series only where more than 3 days are missing', () => {
    // 3 missing days (indices 10-12) stay one listing; 4 missing days (30-33) start a new one.
    const candles = bars('2022-01-01', 50, {
      skip: (i) => (i >= 10 && i <= 12) || (i >= 30 && i <= 33),
    })
    const segs = splitSegments(candles, D, 3 * D)
    expect(segs.map((s) => [s.segment, s.bars])).toStrictEqual([
      [1, 27],
      [2, 16],
    ])
    expect(segs[1].first).toBe(day('2022-01-01') + 34 * D)
    expect(segmentKey('LUNAUSDT', 1)).toBe('LUNAUSDT')
    expect(segmentKey('LUNAUSDT', 2)).toBe('LUNAUSDT#2')
    expect(parseSegmentKey('LUNAUSDT#2')).toStrictEqual({ symbol: 'LUNAUSDT', segment: 2 })
    expect(isLaterSegment('LUNAUSDT#2')).toBe(true)
    expect(isLaterSegment('LUNAUSDT')).toBe(false)
  })
})

describe('universe build', () => {
  it('ranks by trailing 90-day Σ volume × close of bars closed before the rebalance; top N; ties by key', () => {
    const doc = build([
      { symbol: 'AAAUSDT', candles: bars('2018-01-01', 500, { volume: () => 10 }) },
      { symbol: 'BBBUSDT', candles: bars('2018-01-01', 500, { volume: () => 30 }) },
      { symbol: 'CCCUSDT', candles: bars('2018-01-01', 500, { volume: () => 20 }) },
      // same quote volume as AAA (price 10× higher, volume 10× lower): tie broken by key
      {
        symbol: 'DDDUSDT',
        candles: bars('2018-01-01', 500, { volume: () => 1, close: () => 1000 }),
      },
    ])
    const q = quarter(doc, '2018-Q3')
    expect(q.start).toBe('2018-07-01')
    expect(q.eligible).toBe(4)
    expect(q.members.map((m) => [m.key, m.rank])).toStrictEqual([
      ['BBBUSDT', 1],
      ['CCCUSDT', 2],
      ['AAAUSDT', 3],
    ])
    // 90 daily bars closed in [2018-04-02, 2018-07-01) × volume 30 × close 100
    expect(q.members[0].quoteVolume).toBe(90 * 30 * 100)
  })

  it('requires 90 days of history at the rebalance', () => {
    const doc = build([
      { symbol: 'OLDUSDT', candles: bars('2018-01-01', 600) },
      // first bar 2018-04-03: 89 days before 2018-07-01, 181 days before 2018-10-01
      { symbol: 'NEWUSDT', candles: bars('2018-04-03', 400, { volume: () => 1e6 }) },
      // first bar 2018-04-02: exactly 90 days
      { symbol: 'EDGEUSDT', candles: bars('2018-04-02', 400, { volume: () => 1e5 }) },
    ])
    expect(keys(doc, '2018-Q3')).toStrictEqual(['EDGEUSDT', 'OLDUSDT'])
    expect(keys(doc, '2018-Q4')).toStrictEqual(['NEWUSDT', 'EDGEUSDT', 'OLDUSDT'])
    expect(quarter(doc, '2018-Q4').joins).toStrictEqual(['NEWUSDT'])
  })

  it('drops a pair that stopped trading more than 3 days before the rebalance', () => {
    // DEAD's last bar opens 2018-06-26 (closes 06-27, 4 days before 07-01); LATE's opens 06-28.
    const doc = build([
      { symbol: 'BASEUSDT', candles: bars('2018-01-01', 600) },
      { symbol: 'DEADUSDT', candles: bars('2018-01-01', 177, { volume: () => 1e6 }) },
      { symbol: 'LATEUSDT', candles: bars('2018-01-01', 179, { volume: () => 1e6 }) },
    ])
    expect(new Date(day('2018-01-01') + 176 * D).toISOString().slice(0, 10)).toBe('2018-06-26')
    expect(keys(doc, '2018-Q3')).toStrictEqual(['LATEUSDT', 'BASEUSDT'])
    expect(quarter(doc, '2018-Q2').members.map((m) => m.key)).toContain('DEADUSDT')
    expect(quarter(doc, '2018-Q3').leaves).toStrictEqual(['DEADUSDT'])
    // Hindsight (reports only): both series end inside Q2; LATE was still a Q3 member because at
    // 2018-07-01 its last bar was only 2 days old (a halt that short is not known to be final).
    expect(quarter(doc, '2018-Q2').endedDuringQuarter).toStrictEqual(['DEADUSDT', 'LATEUSDT'])
    const dead = doc.segments.find((s) => s.key === 'DEADUSDT')
    expect(dead?.ended).toBe(true)
    expect(doc.segments.find((s) => s.key === 'BASEUSDT')?.ended).toBe(false)
  })

  it('treats a reused ticker after a long gap as a new listing with its own history', () => {
    // LUNA-like: trading until 2018-05-31, gone for 20 days, back on 2018-06-20.
    const luna = bars('2018-01-01', 500, { volume: () => 1e6, skip: (i) => i >= 151 && i < 170 })
    const doc = build([
      { symbol: 'BASEUSDT', candles: bars('2018-01-01', 500) },
      { symbol: 'LUNAUSDT', candles: luna },
    ])
    expect(doc.segments.map((s) => [s.key, s.firstDate, s.lastDate])).toStrictEqual([
      ['BASEUSDT', '2018-01-01', '2019-05-15'],
      ['LUNAUSDT', '2018-01-01', '2018-05-31'],
      ['LUNAUSDT#2', '2018-06-20', '2019-05-15'],
    ])
    expect(keys(doc, '2018-Q2')).toStrictEqual(['LUNAUSDT', 'BASEUSDT'])
    expect(keys(doc, '2018-Q3')).toStrictEqual(['BASEUSDT']) // old listing dead, new one too young
    expect(keys(doc, '2018-Q4')).toStrictEqual(['LUNAUSDT#2', 'BASEUSDT'])
  })

  it('is causal: membership at each rebalance T is identical when built from bars closed before T only', () => {
    // A mix of listings, delistings, a gap, a reused ticker and volume regimes.
    const wave = (phase: number) => (i: number) => 1000 * (2 + Math.sin(i / 37 + phase))
    const series: CandidateSeries[] = [
      { symbol: 'AAAUSDT', candles: bars('2018-01-01', 1200, { volume: wave(0) }) },
      { symbol: 'BBBUSDT', candles: bars('2018-02-10', 1100, { volume: wave(1) }) },
      {
        symbol: 'CCCUSDT',
        candles: bars('2018-03-15', 400, { volume: wave(2), close: (i) => 50 + i }),
      },
      {
        symbol: 'DDDUSDT',
        candles: bars('2018-06-01', 900, { volume: wave(3), skip: (i) => i > 200 && i < 230 }),
      },
      {
        symbol: 'EEEUSDT',
        candles: bars('2019-01-01', 700, { volume: wave(4), close: (i) => 200 - i / 10 }),
      },
      {
        symbol: 'FFFUSDT',
        candles: bars('2018-09-30', 600, { volume: wave(5), skip: (i) => i === 50 || i === 51 }),
      },
    ]
    const full = build(series)
    expect(full.quarters.length).toBeGreaterThan(10)
    const comparable = (doc: UniverseDocument, label: string) => {
      const q = quarter(doc, label)
      return { eligible: q.eligible, members: q.members, joins: q.joins, leaves: q.leaves }
    }
    for (const q of full.quarters) {
      const truncated = series.map((s) => ({
        symbol: s.symbol,
        candles: s.candles.filter((c) => c.openTime + D <= q.startMs),
      }))
      if (truncated.every((s) => s.candles.length === 0)) continue
      const past = build(truncated)
      expect(comparable(past, q.label), q.label).toStrictEqual(comparable(full, q.label))
      // Wild future data (a 1000× volume spike right after T) changes nothing at T either.
      const spiked = series.map((s) => ({
        symbol: s.symbol,
        candles: s.candles.map((c) =>
          c.openTime >= q.startMs ? { ...c, volume: c.volume * 1000 } : c,
        ),
      }))
      expect(comparable(build(spiked), q.label), q.label).toStrictEqual(comparable(full, q.label))
    }
  })

  it('summarises membership by quarter and window', () => {
    const doc = build([
      { symbol: 'AAAUSDT', candles: bars('2018-01-01', 500, { volume: () => 10 }) },
      { symbol: 'BBBUSDT', candles: bars('2018-01-01', 250, { volume: () => 30 }) },
    ])
    const start = day('2018-07-01')
    const end = day('2019-01-01')
    expect(membershipByQuarter(doc, start, end)).toStrictEqual({
      '2018-Q3': 'BBBUSDT AAAUSDT',
      '2018-Q4': 'AAAUSDT',
    })
    const stats = windowStats(doc, start, end)
    expect(stats.quarters).toBe(2)
    expect(stats.distinctListings).toBe(2)
    expect(stats.endedInWindow.map((e) => e.key)).toStrictEqual(['BBBUSDT'])
  })
})

// ---------------------------------------------------------------------------
// Entry gate
// ---------------------------------------------------------------------------

const config: EngineConfig = {
  costs: { ...DEFAULT_COSTS },
  risk: { ...DEFAULT_RISK, maxConcurrentPositions: 10 },
}

/** Enters long at market whenever flat; exits after `hold` bars via manage(). */
function everyBar(hold = 5): Strategy & { manageCalls: Array<[string, number]> } {
  const manageCalls: Array<[string, number]> = []
  return {
    id: 'TEST-GATE',
    name: 'test gate',
    interval: '1d',
    warmupBars: 1,
    defaultParams: { hold },
    sides: ['long'],
    manageCalls,
    onBar(ctx) {
      const c = ctx.candles[ctx.index]
      return { side: 'long', entry: 'market', stop: c.close * 0.5 }
    },
    manage(ctx) {
      const c = ctx.candles[ctx.index]
      manageCalls.push([ctx.symbol, c.openTime])
      const p = ctx.position
      if (p && c.openTime + D - p.entryTime >= (ctx.params.hold as number) * D)
        return { action: 'close', reason: 'hold' }
      return null
    },
  }
}

describe('membership and the entry gate', () => {
  // AAA member 2019-Q2 only; BBB member 2019-Q1 and 2019-Q3 (not Q2).
  const doc = {
    quarters: [
      { startMs: day('2019-01-01'), endMs: day('2019-04-01'), members: [{ key: 'BBBUSDT' }] },
      { startMs: day('2019-04-01'), endMs: day('2019-07-01'), members: [{ key: 'AAAUSDT' }] },
      {
        startMs: day('2019-07-01'),
        endMs: day('2019-10-01'),
        members: [{ key: 'BBBUSDT' }, { key: 'AAAUSDT' }],
      },
    ],
  } as unknown as UniverseDocument

  it('merges consecutive quarters and answers membership with [start, end) bounds', () => {
    expect(membershipIntervals(doc)).toStrictEqual({
      BBBUSDT: [
        [day('2019-01-01'), day('2019-04-01')],
        [day('2019-07-01'), day('2019-10-01')],
      ],
      AAAUSDT: [[day('2019-04-01'), day('2019-10-01')]],
    })
    const m = MembershipIndex.fromDocument(doc)
    expect(m.isMember('AAAUSDT', day('2019-04-01') - 1)).toBe(false)
    expect(m.isMember('AAAUSDT', day('2019-04-01'))).toBe(true)
    expect(m.isMember('AAAUSDT', day('2019-10-01'))).toBe(false)
    expect(m.isMember('BBBUSDT', day('2019-05-01'))).toBe(false)
    expect(m.isMember('ZZZUSDT', day('2019-05-01'))).toBe(false)
    expect(m.keysInWindow(day('2019-04-01'), day('2019-07-01'))).toStrictEqual(['AAAUSDT'])
    expect(m.keysInWindow(day('2018-01-01'), day('2020-01-01'))).toStrictEqual([
      'AAAUSDT',
      'BBBUSDT',
    ])
  })

  it('narrows ctx.members() to the members at the bar close, in onBar and manage', () => {
    const membership = MembershipIndex.fromDocument(doc)
    const seen: Array<[string, number, string]> = []
    const record = (ctx: StrategyContext) => {
      seen.push([ctx.symbol, ctx.candles[ctx.index].openTime, ctx.members().join(',')])
    }
    const inner: Strategy = {
      id: 'MEMBERS',
      name: 'records members()',
      interval: '1d',
      warmupBars: 0,
      defaultParams: {},
      sides: ['long'],
      onBar(ctx) {
        record(ctx)
        return null
      },
    }
    const data = {
      AAAUSDT: bars('2018-12-01', 400),
      BBBUSDT: bars('2018-12-01', 400),
    }
    runBacktest({ strategy: withUniverse(inner, membership), config, data })
    const at = (symbol: string, date: string) =>
      seen.find(([s, t]) => s === symbol && t === day(date) - DAY_MS)?.[2]
    // Bar of 2019-03-31 closes at 2019-04-01: AAA joins and BBB leaves (Q2). Only members call
    // onBar, so BBB is absent there; AAA sees itself only.
    expect(at('AAAUSDT', '2019-04-01')).toBe('AAAUSDT')
    // Bar of 2019-02-28 closes inside Q1: BBB is the only member (AAA is not and is filtered).
    expect(at('BBBUSDT', '2019-03-01')).toBe('BBBUSDT')
    // Q3 (from 2019-07-01): both are members.
    expect(at('AAAUSDT', '2019-07-02')).toBe('AAAUSDT,BBBUSDT')
    expect(at('BBBUSDT', '2019-07-02')).toBe('AAAUSDT,BBBUSDT')
  })

  it('keeps id, params and manage; blocks entries outside membership; still manages and exits after drop-out', () => {
    const membership = MembershipIndex.fromDocument(doc)
    const inner = everyBar(10)
    const gated = withUniverse(inner, membership)
    expect(gated.id).toBe(inner.id)
    expect(gated.defaultParams).toBe(inner.defaultParams)
    // manage is wrapped (it sees members() narrowed to the universe) but behaves the same.
    expect(typeof gated.manage).toBe('function')

    const data = {
      AAAUSDT: bars('2018-12-01', 400),
      BBBUSDT: bars('2018-12-01', 400),
    }
    const start = day('2019-01-01')
    const end = day('2019-10-01')
    const ungated = runBacktest({ strategy: everyBar(10), config, data, start, end })
    const result = runBacktest({ strategy: gated, config, data, start, end })
    expect(ungated.trades.some((t) => !membership.isMember(t.symbol, t.entryTime))).toBe(true)
    expect(result.trades.length).toBeGreaterThan(10)
    // Every entry is a fill of a signal at a bar whose close was inside membership.
    for (const t of result.trades)
      expect(membership.isMember(t.symbol, t.entryTime), t.id).toBe(true)
    // BBB's last Q1 entry is filled on or before 2019-04-01 and held 10 bars into Q2, where BBB
    // is not a member: it is still managed and exits by its own rule, not by the gate.
    const bbbQ1 = result.trades.filter(
      (t) => t.symbol === 'BBBUSDT' && t.entryTime <= day('2019-04-01'),
    )
    const last = bbbQ1[bbbQ1.length - 1]
    expect(last.exitTime).toBeGreaterThan(day('2019-04-01'))
    expect(last.exitReason).toBe('signal') // manage()'s close, not the gate or the run end
    expect(inner.manageCalls.some(([s, t]) => s === 'BBBUSDT' && t >= day('2019-04-01'))).toBe(true)
    // No BBB entry signal inside Q2.
    expect(
      result.trades.some(
        (t) =>
          t.symbol === 'BBBUSDT' &&
          t.entryTime > day('2019-04-01') &&
          t.entryTime < day('2019-07-01'),
      ),
    ).toBe(false)
  })

  it('a position open when a listing’s data ends is held at the last close and closed at the run end', () => {
    const membership = MembershipIndex.fromDocument(doc)
    // AAA's data ends 2019-05-15 (delisted) while a 30-bar position is open.
    const data = {
      AAAUSDT: bars('2018-12-01', 166, { close: (i) => 100 + i }),
      BBBUSDT: bars('2018-12-01', 400),
    }
    const lastBar = data.AAAUSDT[data.AAAUSDT.length - 1]
    expect(new Date(lastBar.openTime).toISOString().slice(0, 10)).toBe('2019-05-15')
    const result = runBacktest({
      strategy: withUniverse(everyBar(30), membership),
      config,
      data,
      start: day('2019-01-01'),
      end: day('2019-10-01'),
    })
    const aaa = result.trades.filter((t) => t.symbol === 'AAAUSDT')
    const stuck = aaa[aaa.length - 1]
    expect(stuck.exitReason).toBe('end')
    expect(stuck.exitTime).toBe(lastBar.openTime + D)
    // last close, less the exit slippage
    expect(stuck.exitPrice).toBeLessThanOrEqual(lastBar.close)
    expect(stuck.exitPrice).toBeCloseTo(lastBar.close * (1 - DEFAULT_COSTS.slippageBps / 10_000), 6)
  })

  it('wraps a registered strategy without changing what identifies it', () => {
    const base3 = getStrategy('BASE-3')
    const gated = withUniverse(base3, MembershipIndex.fromDocument(doc))
    expect([gated.id, gated.name, gated.interval, gated.warmupBars, gated.sides]).toStrictEqual([
      base3.id,
      base3.name,
      base3.interval,
      base3.warmupBars,
      base3.sides,
    ])
    expect(gated.defaultParams).toStrictEqual(base3.defaultParams)
  })
})

describe('configHash with a universe', () => {
  const identity = {
    strategyId: 'BASE-3',
    params: { fast: 50, slow: 200 },
    exchange: 'binance' as const,
    symbols: ['ETHUSDT', 'BTCUSDT'],
    interval: '1d' as const,
    config,
  }

  it('is unchanged for fixed-symbol runs', () => {
    const legacy = createHash('sha256')
      .update(
        canonicalJson({
          strategyId: identity.strategyId,
          params: identity.params,
          exchange: identity.exchange,
          symbols: ['BTCUSDT', 'ETHUSDT'],
          interval: identity.interval,
          config: identity.config,
        }),
      )
      .digest('hex')
      .slice(0, 16)
    expect(configHash(identity)).toBe(legacy)
    expect(configHash({ ...identity, universe: null })).toBe(legacy)
  })

  it('identifies a universe run by the universe id, not the stage’s member list', () => {
    const a = configHash({ ...identity, universe: 'binance-top30-pit' })
    const b = configHash({ ...identity, symbols: ['SOLUSDT'], universe: 'binance-top30-pit' })
    expect(a).toBe(b)
    expect(a).not.toBe(configHash(identity))
  })
})
