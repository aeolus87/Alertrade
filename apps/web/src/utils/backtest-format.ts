/**
 * Formatting and small pure helpers for the backtest / paper-bot pages.
 * R-multiples and percentages always show 2 decimals; prices use the chart's precision rules.
 */
import { chartPricePrecision } from '@/components/market-chart/chart-price-format'
import type { RunSummary } from './backtest-api.types'

const DASH = '—'

function finite(n: number | null | undefined): n is number {
  return typeof n === 'number' && Number.isFinite(n)
}

function fixed(n: number, digits: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

/** +0.73R / -0.39R / 0.00R */
export function fmtR(n: number | null | undefined): string {
  if (!finite(n)) return DASH
  const rounded = Number(n.toFixed(2))
  const sign = rounded > 0 ? '+' : rounded < 0 ? '-' : ''
  return `${sign}${fixed(Math.abs(n), 2)}R`
}

/**
 * [-0.41R, +2.26R]. Pass `trades` to show a dash when the sample is too small for an interval
 * (fewer than 2 closed trades), instead of a meaningless [0.00R, 0.00R].
 */
export function fmtCI(ci: readonly [number, number] | null | undefined, trades?: number): string {
  if (!ci || (trades !== undefined && trades < 2)) return DASH
  return `[${fmtR(ci[0])}, ${fmtR(ci[1])}]`
}

/** A value already in percent: 12.345 -> 12.35% */
export function fmtPct(n: number | null | undefined, signed = false): string {
  if (!finite(n)) return DASH
  const sign = signed && Number(n.toFixed(2)) > 0 ? '+' : ''
  return `${sign}${fixed(n, 2)}%`
}

/** A 0..1 ratio shown as a percent: 0.254 -> 25.40% */
export function fmtRatioPct(n: number | null | undefined): string {
  return finite(n) ? fmtPct(n * 100) : DASH
}

export function fmtNum(n: number | null | undefined, digits = 2): string {
  return finite(n) ? fixed(n, digits) : DASH
}

/** Account/equity amounts in the quote currency (2 decimals, grouped). */
export function fmtAmount(n: number | null | undefined, signed = false): string {
  if (!finite(n)) return DASH
  const sign = n < 0 ? '-' : signed && n > 0 ? '+' : ''
  return `${sign}${fixed(Math.abs(n), 2)}`
}

/** Prices with the same precision rules as the market charts. */
export function fmtPrice(n: number | null | undefined): string {
  if (!finite(n)) return DASH
  return fixed(n, chartPricePrecision(n))
}

const pad = (n: number) => String(n).padStart(2, '0')

/** ms epoch -> '2024-01-31 14:00 UTC' */
export function fmtUtc(ms: number | null | undefined): string {
  if (!finite(ms)) return DASH
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(
    d.getUTCHours(),
  )}:${pad(d.getUTCMinutes())} UTC`
}

/** ms epoch -> '2024-01-31' (UTC) */
export function fmtUtcDate(ms: number | null | undefined): string {
  return finite(ms) ? fmtUtc(ms).slice(0, 10) : DASH
}

/** ISO string -> '2024-01-31 14:00 UTC' */
export function fmtIso(iso: string | null | undefined): string {
  if (!iso) return DASH
  const t = Date.parse(iso)
  return Number.isFinite(t) ? fmtUtc(t) : iso
}

/** Short relative age of an ISO time against `now`: '45s ago', '12m ago', '3h ago', '2d ago'. */
export function fmtAge(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return DASH
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return DASH
  const s = Math.max(0, Math.round((now - t) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`
  return `${Math.floor(s / 86_400)}d ago`
}

export type CiVerdict = 'includes-zero' | 'above-zero' | 'below-zero' | 'no-trades'

/** Where the expectancy's 95% CI sits relative to 0R. */
export function ciVerdict(
  ci: readonly [number, number] | null | undefined,
  trades: number,
): CiVerdict {
  if (!ci || trades === 0) return 'no-trades'
  const [lo, hi] = ci
  if (lo > 0) return 'above-zero'
  if (hi < 0) return 'below-zero'
  return 'includes-zero'
}

export function rTone(n: number | null | undefined): string {
  if (!finite(n) || Math.abs(n) < 0.005) return 'text-neutral-300'
  return n > 0 ? 'text-emerald-400' : 'text-red-400'
}

export type RunSortKey = 'startedAt' | 'expectancyR' | 'totalR' | 'maxDrawdownPct'
export type SortDir = 'asc' | 'desc'

/** Direction a column sorts in on its first click: best first (smallest drawdown, highest R). */
export function defaultSortDir(key: RunSortKey): SortDir {
  return key === 'maxDrawdownPct' ? 'asc' : 'desc'
}

export function sortRuns(runs: readonly RunSummary[], key: RunSortKey, dir: SortDir): RunSummary[] {
  const value = (r: RunSummary) => (key === 'startedAt' ? Date.parse(r.startedAt) || 0 : r[key])
  const sign = dir === 'asc' ? 1 : -1
  // Stable: ties keep the server's newest-first order.
  return runs
    .map((r, i) => ({ r, i }))
    .sort((a, b) => sign * (value(a.r) - value(b.r)) || a.i - b.i)
    .map(({ r }) => r)
}

/** Web route of a run's detail page. */
export function runPath(r: Pick<RunSummary, 'strategyId' | 'runId'>): string {
  return `/backtests/${encodeURIComponent(r.strategyId)}/${encodeURIComponent(r.runId)}`
}

/** 'BTCUSDT, ETHUSDT +8' */
export function fmtSymbols(symbols: readonly string[], max = 3): string {
  if (symbols.length === 0) return DASH
  const shown = symbols.slice(0, max).join(', ')
  return symbols.length > max ? `${shown} +${symbols.length - max}` : shown
}

/** Paper-bot pages re-fetch this often while visible. */
export const PAPER_POLL_MS = 30_000

/** Example CLI commands shown in the empty states (flags from packages/backtest/src/commands). */
export const BACKTEST_RUN_COMMAND =
  'pnpm backtest run --strategy TEAM-01 --basket majors --start 2019-01-01 --end 2024-01-01'
export const BOT_START_COMMAND =
  'pnpm backtest bot start --id team01-majors --strategy TEAM-01 --basket majors'
