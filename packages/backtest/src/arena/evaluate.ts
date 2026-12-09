/**
 * ARENA-01 forward test: window stats per bot and the pre-registered verdict rules
 * (docs/research/specs/ARENA-01.json, docs/research/FORWARD-ARENA.md).
 */
import { computeMetrics } from '../engine/metrics.js'
import type { EquityPoint, Trade } from '../types.js'
import type { BenchmarkCosts, CurveStats } from './benchmarks.js'

export const DAY_MS = 86_400_000

export interface ArenaRules {
  /** First forward bar (UTC date): every bot's window starts here. */
  start: string
  /** Report-only snapshot date (the drawdown kill still applies). */
  interim: string
  /** Verdict on the window [start, verdict). */
  verdict: string
  /** With too few trades at `verdict`, the same rule is applied once more on [start, extension). */
  extension: string
  minTrades: number
  /** Max drawdown at or above this (percent) fails the bot at any time before its verdict. */
  killDrawdownPct: number
  /** BTC trend benchmark: hold BTC only while the previous close is above this many days' average. */
  trendSmaDays: number
  benchmarkCosts: BenchmarkCosts
}

export interface ArenaEntry {
  botId: string
  strategyId: string
  role: 'candidate' | 'control'
  note: string
}

export interface ArenaSpec {
  id: string
  registered: string
  rules: ArenaRules
  /** Bot whose stored Binance BTCUSDT 1d candles price the BTC benchmarks. */
  benchmarkBot: string
  roster: ArenaEntry[]
}

export interface BotWindowStats {
  trades: number
  wins: number
  returnPct: number
  maxDrawdownPct: number
  expectancyR: number
  /** Annualised daily Sharpe; null before 30 days (too noisy to show). */
  sharpe: number | null
  /** Whole days of closed bars in the window. */
  days: number
}

export interface BenchmarkSet {
  btcHold: CurveStats | null
  btcTrend: CurveStats | null
  ownCoins: CurveStats | null
}

export type VerdictState = 'RUNNING' | 'PASS' | 'FAIL' | 'INCONCLUSIVE'

export interface Verdict {
  state: VerdictState
  /** Failed checks (empty for PASS; for RUNNING, the checks that would fail if judged now). */
  reasons: string[]
  /** End of the window the verdict (or provisional check) was computed on. */
  judgedAt: number
  /** For RUNNING / INCONCLUSIVE: the date the next decision falls on. */
  nextDecision: string | null
}

export function utcMs(date: string): number {
  const t = Date.parse(`${date}T00:00:00Z`)
  if (!Number.isFinite(t)) throw new Error(`Invalid UTC date '${date}'`)
  return t
}

/** Stats on [start, end): trades exited before `end`, equity marked at closes up to `end`. */
export function botStatsAt(
  trades: readonly Trade[],
  equity: readonly EquityPoint[],
  initialEquity: number,
  start: number,
  end: number,
): BotWindowStats {
  const closed = trades.filter((t) => t.exitTime < end)
  const curve = equity.filter((p) => p.time > start && p.time <= end)
  const m = computeMetrics(closed, curve, initialEquity)
  const lastPoint = curve[curve.length - 1]
  const days = lastPoint === undefined ? 0 : Math.floor((lastPoint.time - start) / DAY_MS)
  return {
    trades: closed.length,
    wins: m.wins,
    returnPct: lastPoint === undefined ? 0 : (lastPoint.equity / initialEquity - 1) * 100,
    maxDrawdownPct: m.maxDrawdownPct,
    expectancyR: m.expectancyR,
    sharpe: days >= 30 ? m.sharpe : null,
    days,
  }
}

const BENCH_LABELS: Record<keyof BenchmarkSet, string> = {
  btcHold: 'BTC hold',
  btcTrend: 'BTC trend',
  ownCoins: 'own coins held',
}

/** The pre-registered checks; returns the failed ones (empty = PASS). */
export function failedChecks(
  bot: BotWindowStats,
  bench: BenchmarkSet,
  rules: ArenaRules,
  { checkTrades = true }: { checkTrades?: boolean } = {},
): string[] {
  const out: string[] = []
  if (checkTrades && bot.trades < rules.minTrades)
    out.push(`trades ${bot.trades} < ${rules.minTrades}`)
  if (!(bot.returnPct > 0)) out.push(`return ${bot.returnPct.toFixed(2)}% not > 0`)
  for (const key of Object.keys(BENCH_LABELS) as Array<keyof BenchmarkSet>) {
    const b = bench[key]
    if (b === null) out.push(`${BENCH_LABELS[key]} unavailable`)
    else if (!(bot.returnPct > b.returnPct))
      out.push(
        `return ${bot.returnPct.toFixed(2)}% not > ${BENCH_LABELS[key]} ${b.returnPct.toFixed(2)}%`,
      )
  }
  if (bot.maxDrawdownPct >= rules.killDrawdownPct)
    out.push(`max DD ${bot.maxDrawdownPct.toFixed(1)}% >= ${rules.killDrawdownPct}%`)
  if (bench.btcHold !== null && bot.maxDrawdownPct > bench.btcHold.maxDrawdownPct)
    out.push(
      `max DD ${bot.maxDrawdownPct.toFixed(1)}% > BTC hold ${bench.btcHold.maxDrawdownPct.toFixed(1)}%`,
    )
  return out
}

/**
 * Verdict as of `now` (the close of the bot's last processed bar). `at(end)` returns the bot and
 * benchmark stats on [start, end).
 */
export function decide(
  now: number,
  rules: ArenaRules,
  at: (end: number) => { bot: BotWindowStats; bench: BenchmarkSet },
): Verdict {
  const verdictMs = utcMs(rules.verdict)
  const extensionMs = utcMs(rules.extension)

  if (now < verdictMs) {
    const s = at(now)
    if (s.bot.maxDrawdownPct >= rules.killDrawdownPct) {
      return {
        state: 'FAIL',
        reasons: [
          `max DD ${s.bot.maxDrawdownPct.toFixed(1)}% >= ${rules.killDrawdownPct}% (kill rule)`,
        ],
        judgedAt: now,
        nextDecision: null,
      }
    }
    return {
      state: 'RUNNING',
      reasons: failedChecks(s.bot, s.bench, rules),
      judgedAt: now,
      nextDecision: rules.verdict,
    }
  }

  const v = at(verdictMs)
  if (v.bot.trades >= rules.minTrades) {
    const reasons = failedChecks(v.bot, v.bench, rules)
    return {
      state: reasons.length === 0 ? 'PASS' : 'FAIL',
      reasons,
      judgedAt: verdictMs,
      nextDecision: null,
    }
  }
  // Too few trades at the verdict date: one extension under the same rule. Only the drawdown kill
  // ends the bot before the extension date.
  if (v.bot.maxDrawdownPct >= rules.killDrawdownPct) {
    return {
      state: 'FAIL',
      reasons: [
        `max DD ${v.bot.maxDrawdownPct.toFixed(1)}% >= ${rules.killDrawdownPct}% (kill rule)`,
      ],
      judgedAt: verdictMs,
      nextDecision: null,
    }
  }
  if (now < extensionMs) {
    const s = at(now)
    if (s.bot.maxDrawdownPct >= rules.killDrawdownPct) {
      return {
        state: 'FAIL',
        reasons: [
          `max DD ${s.bot.maxDrawdownPct.toFixed(1)}% >= ${rules.killDrawdownPct}% (kill rule)`,
        ],
        judgedAt: now,
        nextDecision: null,
      }
    }
    return {
      state: 'INCONCLUSIVE',
      reasons: [
        `only ${v.bot.trades} trades on ${rules.verdict} (need ${rules.minTrades}); extended to ${rules.extension}`,
        ...failedChecks(s.bot, s.bench, rules).map((r) => `now: ${r}`),
      ],
      judgedAt: now,
      nextDecision: rules.extension,
    }
  }
  const e = at(extensionMs)
  const reasons = failedChecks(e.bot, e.bench, rules)
  return {
    state: reasons.length === 0 ? 'PASS' : 'FAIL',
    reasons,
    judgedAt: extensionMs,
    nextDecision: null,
  }
}
