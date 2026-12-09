/**
 * Leaderboard math: turn one registered run into a ranked row. Pure functions, no I/O.
 *
 * The score is the lower end of the 95% bootstrap interval of the mean R per trade. That is the
 * smallest expectancy the run is still consistent with, so a strategy carried by a few lucky
 * trades, or with too few trades to tell, sinks instead of topping the board.
 */
import type { Interval, Metrics, Params, Trade } from '../types.js'
import { effectiveProfitFactor, maxSymbolShare, stage1Gate } from '../validate/gates.js'

export interface TimeWindow {
  label: string
  /** Inclusive, ms UTC. */
  start: number
  /** Exclusive, ms UTC. */
  end: number
}

export interface WindowResult {
  label: string
  trades: number
  totalR: number
}

export interface LeaderboardEntry {
  strategyId: string
  name: string
  family: string | null
  interval: Interval
  /** 'binance-top30-pit' (survivorship-free) or 'binance majors' (10 of today's survivors). */
  market: string
  /** True when the market is the survivorship-free point-in-time universe. */
  fairUniverse: boolean
  params: Params
  trades: number
  winRate: number
  expectancyR: number
  ci95: [number, number]
  profitFactorR: number | null
  totalR: number
  maxDrawdownR: number
  windows: WindowResult[]
  /** Windows with net R > 0, out of all windows (a window without trades is not positive). */
  positiveWindows: number
  /** Share of net R made by the 3 best trades; null when net R <= 0. */
  top3Share: number | null
  topSymbol: string | null
  topSymbolShare: number | null
  longTrades: number
  longExpectancyR: number | null
  stage1: 'pass' | 'fail'
  /** The Stage-1 checks that failed, in words. */
  stage1Failures: string[]
  /** Ranking key: ci95[0]. */
  score: number
  /** Latest out-of-sample validation of this strategy, if one was run (set by the command). */
  oos: OosResult | null
  /**
   * Latest full in-sample validation (Stage 1 plus robustness and placebo), if one was run (set
   * by the command). Stage 1 alone can pass while a robustness gate fails the strategy.
   */
  isValidation: OosResult | null
}

export interface OosResult {
  verdict: string
  trades: number
  expectancyR: number
  /** Ids of the gates that failed (empty on a pass). */
  failedGates: string[]
  /** results/<ID>/validate-<stage>-…, relative to the results root. */
  dir: string
}

/** Calendar half-years covering [start, end): 2019-01-01 → 2024-01-01 gives 2019 H1 … 2023 H2. */
export function halfYearWindows(start: string, end: string): TimeWindow[] {
  const s = Date.parse(start)
  const e = Date.parse(end)
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s)
    throw new Error(`halfYearWindows: bad range ${start} → ${end}`)
  const out: TimeWindow[] = []
  const d = new Date(s)
  let year = d.getUTCFullYear()
  let half = d.getUTCMonth() < 6 ? 0 : 1
  for (;;) {
    const ws = Date.UTC(year, half * 6, 1)
    const we = half === 0 ? Date.UTC(year, 6, 1) : Date.UTC(year + 1, 0, 1)
    if (ws >= e) break
    out.push({ label: `${year} H${half + 1}`, start: Math.max(ws, s), end: Math.min(we, e) })
    if (half === 1) year++
    half = half === 0 ? 1 : 0
  }
  return out
}

/** Net R per window, trades bucketed by entry time. */
export function windowResults(
  trades: readonly Trade[],
  windows: readonly TimeWindow[],
): WindowResult[] {
  return windows.map((w) => {
    let n = 0
    let r = 0
    for (const t of trades) {
      if (t.entryTime >= w.start && t.entryTime < w.end) {
        n++
        r += t.rMultiple
      }
    }
    return { label: w.label, trades: n, totalR: r }
  })
}

/** Share of the net R made by the `k` best trades; null when the net R is not positive. */
export function topTradeShare(trades: readonly Trade[], k = 3): number | null {
  const total = trades.reduce((a, t) => a + t.rMultiple, 0)
  if (!(total > 0)) return null
  const best = trades
    .map((t) => t.rMultiple)
    .sort((a, b) => b - a)
    .slice(0, k)
    .reduce((a, r) => a + r, 0)
  return best / total
}

export interface EntryInput {
  strategyId: string
  name: string
  family: string | null
  interval: Interval
  market: string
  fairUniverse: boolean
  params: Params
  trades: readonly Trade[]
  metrics: Metrics
  /** Exclusive end of the run window, ms UTC (for the Stage-1 year split). */
  end: number
  windows: readonly TimeWindow[]
}

export function buildEntry(o: EntryInput): LeaderboardEntry {
  const m = o.metrics
  const windows = windowResults(o.trades, o.windows)
  const share = maxSymbolShare(m)
  const pf = effectiveProfitFactor(m)
  const long = m.bySide.find((s) => s.side === 'long')
  const gate = stage1Gate(m, o.trades, o.end)
  return {
    strategyId: o.strategyId,
    name: o.name,
    family: o.family,
    interval: o.interval,
    market: o.market,
    fairUniverse: o.fairUniverse,
    params: o.params,
    trades: m.trades,
    winRate: m.winRate,
    expectancyR: m.expectancyR,
    ci95: [m.expectancyCI95[0], m.expectancyCI95[1]],
    profitFactorR: Number.isFinite(pf) ? pf : null,
    totalR: m.totalR,
    maxDrawdownR: m.maxDrawdownR,
    windows,
    positiveWindows: windows.filter((w) => w.totalR > 0).length,
    top3Share: topTradeShare(o.trades, 3),
    topSymbol: share ? share.symbol : null,
    topSymbolShare: share ? share.share : null,
    longTrades: long?.trades ?? 0,
    longExpectancyR: long && long.trades > 0 ? long.expectancyR : null,
    stage1: gate.status === 'pass' ? 'pass' : 'fail',
    stage1Failures: gate.notes.filter((n) => n.startsWith('FAIL: ')).map((n) => n.slice(6)),
    score: m.trades > 0 ? m.expectancyCI95[0] : Number.NEGATIVE_INFINITY,
    oos: null,
    isValidation: null,
  }
}

/** Best first: score, then positive windows, then trades. Returns a new array. */
export function rankEntries(entries: readonly LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort(
    (a, b) => b.score - a.score || b.positiveWindows - a.positiveWindows || b.trades - a.trades,
  )
}
