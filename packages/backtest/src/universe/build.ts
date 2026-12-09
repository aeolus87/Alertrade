/**
 * Quarterly membership of a point-in-time universe (rule: universe/rules.ts). Pure functions:
 * candles in, membership out; the store-backed build is in universe/store.ts.
 *
 * Causality: membership at rebalance T reads only bars with openTime + 1d <= T (Binance closeTime
 * = openTime + 1d − 1 ms < T), so truncating the data at T never changes it (tested). The one
 * hindsight field, `endedDuringQuarter`, is for reports only and never feeds the gate.
 */
import { DAY_MS } from '../data/time.js'
import type { Candle } from '../types.js'
import { quarterLabel, nextQuarterStart, quarterStarts } from './quarters.js'
import type { ExclusionReason } from './rules.js'
import { UNIVERSE_EXCLUSIONS, UNIVERSE_RULE } from './rules.js'
import { segmentKey, splitSegments } from './segments.js'

export type UniverseRule = typeof UNIVERSE_RULE

export interface CandidateSeries {
  symbol: string
  /** Ascending, unique 1d candles of the whole stored history. */
  candles: readonly Candle[]
}

/** What one segment looks like at one rebalance (only eligible quarters are kept). */
export interface QuarterStat {
  quoteVolume: number
  historyDays: number
}

export interface SegmentStats {
  key: string
  symbol: string
  segment: number
  first: number
  last: number
  bars: number
  /** Rebalance time → stats, for the rebalances at which the segment was eligible. */
  eligibleAt: Map<number, QuarterStat>
}

export interface UniverseMember {
  key: string
  symbol: string
  segment: number
  rank: number
  /** Σ volume × close over the bars closed in the trailing window (USDT). */
  quoteVolume: number
  /** Days from the segment's first bar to the rebalance. */
  historyDays: number
}

export interface UniverseQuarter {
  label: string
  /** 'YYYY-MM-DD' of the rebalance and its ms; membership holds for [startMs, endMs). */
  start: string
  startMs: number
  endMs: number
  /** Segments that met the history and still-trading tests. */
  eligible: number
  members: UniverseMember[]
  /** Keys that joined / left versus the previous quarter. */
  joins: string[]
  leaves: string[]
  /** Hindsight, reports only: members whose listing ended before the quarter did. */
  endedDuringQuarter: string[]
}

export interface UniverseSegment {
  key: string
  symbol: string
  segment: number
  first: number
  last: number
  firstDate: string
  lastDate: string
  bars: number
  /** The listing ended (no bar within the alive window before the data end). */
  ended: boolean
}

export interface UniverseDocument {
  schemaVersion: 1
  kind: 'universe'
  id: string
  rule: UniverseRule
  exclusions: typeof UNIVERSE_EXCLUSIONS
  builtAt: string
  /** Close time (ms) of the latest stored bar of any candidate. */
  dataEnd: number
  inputs: {
    /** Candidate symbols with stored bars (the build's input series). */
    symbols: number
    /** data module's dataHash over every input series, keyed `${symbol}:1d`. */
    dataHash: string
    /** Archive download summary the candidate list came from, or null. */
    candidateListing: string | null
    /** Candidates the listing has but the store lacks (should be empty). */
    missing: string[]
  }
  excludedSymbols: Partial<Record<ExclusionReason, string[]>>
  segments: UniverseSegment[]
  quarters: UniverseQuarter[]
}

const D = DAY_MS

function isoDate(t: number): string {
  return new Date(t).toISOString().slice(0, 10)
}

/** Index of the last candle with openTime + 1d <= t (closed before t), or -1. */
function lastClosedBefore(candles: readonly Candle[], from: number, to: number, t: number): number {
  let lo = from
  let hi = to
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (candles[mid].openTime + D <= t) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

/** Per-segment eligibility and trailing quote volume at every rebalance in `rebalances`. */
export function segmentStats(
  symbol: string,
  candles: readonly Candle[],
  rebalances: readonly number[],
  rule: UniverseRule = UNIVERSE_RULE,
): SegmentStats[] {
  return splitSegments(candles, D, rule.segmentGapMs).map((seg) => {
    const eligibleAt = new Map<number, QuarterStat>()
    for (const t of rebalances) {
      if (t - seg.first < rule.minHistoryDays * D) continue
      const last = lastClosedBefore(candles, seg.startIndex, seg.endIndex, t)
      if (last < seg.startIndex) continue
      if (candles[last].openTime + D < t - rule.aliveWithinMs) continue
      const windowStart = t - rule.lookbackDays * D
      let quoteVolume = 0
      for (let i = last; i >= seg.startIndex && candles[i].openTime >= windowStart; i--) {
        quoteVolume += candles[i].volume * candles[i].close
      }
      eligibleAt.set(t, { quoteVolume, historyDays: Math.floor((t - seg.first) / D) })
    }
    return {
      key: segmentKey(symbol, seg.segment),
      symbol,
      segment: seg.segment,
      first: seg.first,
      last: seg.last,
      bars: seg.bars,
      eligibleAt,
    }
  })
}

const byKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** Rank eligible segments at each rebalance and take the top N (ties: key order). */
export function rankQuarters(
  stats: readonly SegmentStats[],
  rebalances: readonly number[],
  dataEnd: number,
  rule: UniverseRule = UNIVERSE_RULE,
): UniverseQuarter[] {
  const lastBar = new Map(stats.map((s) => [s.key, s.last]))
  const quarters: UniverseQuarter[] = []
  let previous = new Set<string>()
  for (const t of rebalances) {
    const eligible = stats
      .filter((s) => s.eligibleAt.has(t))
      .map((s) => ({ s, q: s.eligibleAt.get(t) as QuarterStat }))
      .sort((a, b) => b.q.quoteVolume - a.q.quoteVolume || byKey(a.s.key, b.s.key))
    const members: UniverseMember[] = eligible.slice(0, rule.topN).map(({ s, q }, i) => ({
      key: s.key,
      symbol: s.symbol,
      segment: s.segment,
      rank: i + 1,
      quoteVolume: q.quoteVolume,
      historyDays: q.historyDays,
    }))
    const keys = new Set(members.map((m) => m.key))
    const endMs = nextQuarterStart(t)
    quarters.push({
      label: quarterLabel(t),
      start: isoDate(t),
      startMs: t,
      endMs,
      eligible: eligible.length,
      members,
      joins: members.filter((m) => !previous.has(m.key)).map((m) => m.key),
      leaves: [...previous].filter((k) => !keys.has(k)).sort(byKey),
      endedDuringQuarter: members
        .filter((m) => {
          const last = lastBar.get(m.key) as number
          return last + D < endMs && last + D < dataEnd - rule.aliveWithinMs
        })
        .map((m) => m.key),
    })
    previous = keys
  }
  return quarters
}

/** Rebalances from the first one any candidate could be eligible at, up to the data end. */
export function rebalanceTimes(
  firstBar: number,
  dataEnd: number,
  rule: UniverseRule = UNIVERSE_RULE,
): number[] {
  return quarterStarts(firstBar + rule.minHistoryDays * D, dataEnd)
}

export function toUniverseSegment(
  s: SegmentStats,
  dataEnd: number,
  rule: UniverseRule = UNIVERSE_RULE,
): UniverseSegment {
  return {
    key: s.key,
    symbol: s.symbol,
    segment: s.segment,
    first: s.first,
    last: s.last,
    firstDate: isoDate(s.first),
    lastDate: isoDate(s.last),
    bars: s.bars,
    ended: s.last + D < dataEnd - rule.aliveWithinMs,
  }
}

/** In-memory build (tests, small inputs): every candidate's candles at once. */
export function buildUniverse(input: {
  series: readonly CandidateSeries[]
  dataHash: string
  excludedSymbols?: Partial<Record<ExclusionReason, string[]>>
  candidateListing?: string | null
  missing?: string[]
  builtAt?: string
  rule?: UniverseRule
}): UniverseDocument {
  const rule = input.rule ?? UNIVERSE_RULE
  const withData = input.series.filter((s) => s.candles.length > 0)
  if (withData.length === 0) throw new Error('buildUniverse: no candidate has data')
  const firstBar = Math.min(...withData.map((s) => s.candles[0].openTime))
  const dataEnd = Math.max(...withData.map((s) => s.candles[s.candles.length - 1].openTime + D))
  const rebalances = rebalanceTimes(firstBar, dataEnd, rule)
  const stats = withData
    .slice()
    .sort((a, b) => byKey(a.symbol, b.symbol))
    .flatMap((s) => segmentStats(s.symbol, s.candles, rebalances, rule))
  return assembleUniverse({ stats, rebalances, dataEnd, rule, ...input, symbols: withData.length })
}

/** The document from per-segment stats (shared by the in-memory and the store-backed build). */
export function assembleUniverse(input: {
  stats: readonly SegmentStats[]
  rebalances: readonly number[]
  dataEnd: number
  symbols: number
  dataHash: string
  rule?: UniverseRule
  excludedSymbols?: Partial<Record<ExclusionReason, string[]>>
  candidateListing?: string | null
  missing?: string[]
  builtAt?: string
}): UniverseDocument {
  const rule = input.rule ?? UNIVERSE_RULE
  return {
    schemaVersion: 1,
    kind: 'universe',
    id: rule.id,
    rule,
    exclusions: UNIVERSE_EXCLUSIONS,
    builtAt: input.builtAt ?? new Date().toISOString(),
    dataEnd: input.dataEnd,
    inputs: {
      symbols: input.symbols,
      dataHash: input.dataHash,
      candidateListing: input.candidateListing ?? null,
      missing: input.missing ?? [],
    },
    excludedSymbols: input.excludedSymbols ?? {},
    segments: input.stats.map((s) => toUniverseSegment(s, input.dataEnd, rule)),
    quarters: rankQuarters(input.stats, input.rebalances, input.dataEnd, rule),
  }
}
