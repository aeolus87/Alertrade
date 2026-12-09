/**
 * Read-only access to backtest run outputs written by `pnpm backtest run`:
 *
 *   <resultsDir>/<strategyId>/<runId>/result.json   RunResult
 *   <resultsDir>/<strategyId>/<runId>/report.md     human-readable report
 *
 * Nothing here writes files. A missing results dir yields an empty list (deploys don't have one).
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import type { BlockReason, EquityPoint, RunResult } from '@alertrade/backtest'
import { isDirectory, isNotFound, isSafeSegment, publicErrorMessage, safeJoin } from './paths.js'
import {
  compareWithRun,
  isValidationDir,
  latestValidation,
  type StrategyValidation,
  type ValidationMatch,
} from './validation.js'

/** Curves longer than this are downsampled before they are sent to the browser. */
export const EQUITY_MAX_POINTS = 3000
/** Size of a downsampled curve (upper bound). */
export const EQUITY_TARGET_POINTS = 2000
/** Most recent blocked signals returned in a run detail; counts by reason always cover all of them. */
export const BLOCKED_MAX_ROWS = 2000
/** report.md larger than this is cut (it is only shown as raw text). */
const REPORT_MAX_BYTES = 1_000_000

/** The strategy's latest validation verdict, as shown next to a run in the list. */
export interface RunValidationBrief {
  verdict: string
  stage: string | null
  folder: string
  startedAt: string | null
  /** Whether the validation used this run's strategy parameters (null: not recorded). */
  paramsMatch: boolean | null
}

export interface RunSummary {
  strategyId: string
  runId: string
  exchange: string
  symbols: string[]
  interval: string
  start: string
  end: string
  trades: number
  expectancyR: number
  expectancyCI95: [number, number]
  totalR: number
  maxDrawdownPct: number
  maxDrawdownR: number
  profitFactorR: number
  winRate: number
  startedAt: string
  /** Latest validation of this strategy (strategy-level; see paramsMatch), or null: not validated. */
  validation: RunValidationBrief | null
}

export interface UnreadableRun {
  strategyId: string
  runId: string
  error: string
}

export interface RunList {
  runs: RunSummary[]
  /** Run folders whose result.json exists but could not be parsed as a RunResult. */
  unreadable: UnreadableRun[]
}

export interface EquitySampling {
  downsampled: boolean
  method: 'none' | 'min-max-buckets'
  originalPoints: number
  returnedPoints: number
  note: string | null
}

export interface BlockedSampling {
  truncated: boolean
  total: number
  returned: number
  byReason: Partial<Record<BlockReason, number>>
}

export interface RunDetail {
  strategyId: string
  runId: string
  /** The stored RunResult; `equity` may be downsampled and `blocked` cut (see the sampling fields). */
  result: RunResult
  /** Raw report.md, or null when the run has none. */
  report: string | null
  reportTruncated: boolean
  equitySampling: EquitySampling
  blockedSampling: BlockedSampling
  /**
   * Latest `pnpm backtest validate` verdict for this strategy (results/<strategyId>/validate-*), or
   * null when it has never been validated. Strategy-level: `matchesRun` says whether it ran on this
   * run's params / exchange / interval / symbols / window.
   */
  validation: (StrategyValidation & { matchesRun: ValidationMatch }) | null
}

export class RunReadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RunReadError'
  }
}

// ---------------------------------------------------------------------------
// Shape checks (result.json is produced by another module; never trust it blindly)
// ---------------------------------------------------------------------------

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

export function isRunResultLike(value: unknown): value is RunResult {
  if (!isRecord(value)) return false
  const { spec, metrics } = value
  return (
    isRecord(spec) &&
    typeof spec.strategyId === 'string' &&
    Array.isArray(spec.symbols) &&
    typeof spec.interval === 'string' &&
    isRecord(metrics) &&
    typeof metrics.trades === 'number' &&
    Array.isArray(value.trades) &&
    Array.isArray(value.equity)
  )
}

type BaseSummary = Omit<RunSummary, 'validation'>

function summarize(strategyId: string, runId: string, r: RunResult): BaseSummary {
  const m = r.metrics
  const ci = Array.isArray(m.expectancyCI95) ? m.expectancyCI95 : [0, 0]
  return {
    strategyId,
    runId,
    exchange: String(r.spec.exchange ?? ''),
    symbols: r.spec.symbols.map(String),
    interval: r.spec.interval,
    start: String(r.spec.start ?? ''),
    end: String(r.spec.end ?? ''),
    trades: num(m.trades),
    expectancyR: num(m.expectancyR),
    expectancyCI95: [num(ci[0]), num(ci[1])],
    totalR: num(m.totalR),
    maxDrawdownPct: num(m.maxDrawdownPct),
    maxDrawdownR: num(m.maxDrawdownR),
    profitFactorR: num(m.profitFactorR),
    winRate: num(m.winRate),
    startedAt: typeof r.startedAt === 'string' ? r.startedAt : '',
  }
}

// ---------------------------------------------------------------------------
// Listing
// ---------------------------------------------------------------------------

interface CachedSummary {
  mtimeMs: number
  size: number
  summary: BaseSummary
  params: unknown
}

/** Summaries keyed by result.json path; re-parsed only when the file's mtime or size changes. */
const summaryCache = new Map<string, CachedSummary>()

export function clearRunSummaryCache(): void {
  summaryCache.clear()
}

async function safeSubdirs(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    // Real directories only (symlinks are not followed) with names that are safe path segments.
    return entries.filter((e) => e.isDirectory() && isSafeSegment(e.name)).map((e) => e.name)
  } catch (err) {
    if (isNotFound(err)) return []
    throw err
  }
}

function brief(v: StrategyValidation | null, entry: CachedSummary): RunValidationBrief | null {
  if (!v) return null
  const s = entry.summary
  const match = compareWithRun(v, {
    params: entry.params,
    exchange: s.exchange,
    interval: s.interval,
    symbols: s.symbols,
    start: s.start,
    end: s.end,
  })
  return {
    verdict: v.verdict,
    stage: v.stage,
    folder: v.folder,
    startedAt: v.startedAt,
    paramsMatch: match.params,
  }
}

async function latestValidationOrNull(
  resultsDir: string,
  strategyId: string,
): Promise<StrategyValidation | null> {
  try {
    return await latestValidation(resultsDir, strategyId)
  } catch {
    return null
  }
}

function startedAtMs(s: RunSummary): number {
  const t = Date.parse(s.startedAt)
  return Number.isFinite(t) ? t : 0
}

/** Every run under `resultsDir`, newest first (by startedAt, then runId). */
export async function listRuns(resultsDir: string | null): Promise<RunList> {
  if (!isDirectory(resultsDir)) return { runs: [], unreadable: [] }
  const runs: RunSummary[] = []
  const unreadable: UnreadableRun[] = []
  const seen = new Set<string>()

  for (const strategyId of await safeSubdirs(resultsDir)) {
    const strategyDir = safeJoin(resultsDir, strategyId)
    const validation = await latestValidationOrNull(resultsDir, strategyId)
    for (const runId of await safeSubdirs(strategyDir)) {
      // validate-* folders hold validation.json (see validation.ts), never a run.
      if (isValidationDir(runId)) continue
      const file = path.join(safeJoin(strategyDir, runId), 'result.json')
      let info
      try {
        info = await stat(file)
      } catch (err) {
        if (isNotFound(err)) continue // no result.json (yet): not a finished run
        throw err
      }
      if (!info.isFile()) continue
      seen.add(file)
      const cached = summaryCache.get(file)
      if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) {
        runs.push({ ...cached.summary, validation: brief(validation, cached) })
        continue
      }
      try {
        const parsed: unknown = JSON.parse(await readFile(file, 'utf8'))
        if (!isRunResultLike(parsed)) throw new Error('result.json is not a RunResult')
        const entry: CachedSummary = {
          mtimeMs: info.mtimeMs,
          size: info.size,
          summary: summarize(strategyId, runId, parsed),
          params: parsed.spec.params ?? {},
        }
        summaryCache.set(file, entry)
        runs.push({ ...entry.summary, validation: brief(validation, entry) })
      } catch (err) {
        summaryCache.delete(file)
        const error =
          err instanceof SyntaxError
            ? 'result.json is not valid JSON'
            : publicErrorMessage(err, { '<results>': resultsDir })
        unreadable.push({ strategyId, runId, error })
      }
    }
  }

  for (const key of summaryCache.keys()) if (!seen.has(key)) summaryCache.delete(key)

  runs.sort(
    (a, b) =>
      startedAtMs(b) - startedAtMs(a) ||
      (a.runId < b.runId ? 1 : a.runId > b.runId ? -1 : 0) ||
      (a.strategyId < b.strategyId ? -1 : a.strategyId > b.strategyId ? 1 : 0),
  )
  return { runs, unreadable }
}

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------

/**
 * Min/max bucket downsampling: keeps the first and last points and, per bucket, the lowest and
 * highest equity point (in time order), so peaks and troughs (drawdowns) survive.
 */
export function downsampleEquity(
  points: readonly EquityPoint[],
  maxPoints = EQUITY_MAX_POINTS,
  targetPoints = EQUITY_TARGET_POINTS,
): EquityPoint[] {
  const n = points.length
  if (n <= maxPoints || n <= 2) return points.slice()
  const buckets = Math.max(1, Math.floor((Math.min(targetPoints, maxPoints) - 2) / 2))
  const size = (n - 2) / buckets
  const out: EquityPoint[] = [points[0]]
  for (let b = 0; b < buckets; b++) {
    const from = 1 + Math.floor(b * size)
    const to = Math.min(n - 1, 1 + Math.floor((b + 1) * size))
    if (from >= to) continue
    let iMin = from
    let iMax = from
    for (let i = from + 1; i < to; i++) {
      if (points[i].equity < points[iMin].equity) iMin = i
      if (points[i].equity > points[iMax].equity) iMax = i
    }
    if (iMin === iMax) out.push(points[iMin])
    else if (iMin < iMax) out.push(points[iMin], points[iMax])
    else out.push(points[iMax], points[iMin])
  }
  out.push(points[n - 1])
  return out
}

async function readTextOrNull(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8')
  } catch (err) {
    if (isNotFound(err)) return null
    throw err
  }
}

/**
 * One run's result.json (+ report.md). Null when the run doesn't exist. Throws UnsafePathError for
 * an invalid id and RunReadError when result.json is unreadable.
 */
export async function readRun(
  resultsDir: string | null,
  strategyId: string,
  runId: string,
): Promise<RunDetail | null> {
  if (!isDirectory(resultsDir)) return null
  const dir = safeJoin(resultsDir, strategyId, runId)
  if (isValidationDir(runId)) return null
  const text = await readTextOrNull(path.join(dir, 'result.json'))
  if (text === null) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new RunReadError(`Run ${strategyId}/${runId}: result.json is not valid JSON`)
  }
  if (!isRunResultLike(parsed)) {
    throw new RunReadError(`Run ${strategyId}/${runId}: result.json is not a RunResult`)
  }

  const equity = downsampleEquity(parsed.equity)
  const downsampled = equity.length !== parsed.equity.length
  const blockedAll = Array.isArray(parsed.blocked) ? parsed.blocked : []
  const byReason: Partial<Record<BlockReason, number>> = {}
  for (const b of blockedAll) byReason[b.reason] = (byReason[b.reason] ?? 0) + 1
  const blocked =
    blockedAll.length > BLOCKED_MAX_ROWS ? blockedAll.slice(-BLOCKED_MAX_ROWS) : blockedAll

  const strategyValidation = await latestValidationOrNull(resultsDir, strategyId)
  const validation = strategyValidation
    ? {
        ...strategyValidation,
        matchesRun: compareWithRun(strategyValidation, {
          params: parsed.spec.params ?? {},
          exchange: String(parsed.spec.exchange ?? ''),
          interval: parsed.spec.interval,
          symbols: parsed.spec.symbols,
          start: String(parsed.spec.start ?? ''),
          end: String(parsed.spec.end ?? ''),
        }),
      }
    : null

  let report = await readTextOrNull(path.join(dir, 'report.md'))
  let reportTruncated = false
  if (report !== null && report.length > REPORT_MAX_BYTES) {
    report = report.slice(0, REPORT_MAX_BYTES)
    reportTruncated = true
  }

  return {
    strategyId,
    runId,
    result: { ...parsed, equity, blocked },
    report,
    reportTruncated,
    equitySampling: {
      downsampled,
      method: downsampled ? 'min-max-buckets' : 'none',
      originalPoints: parsed.equity.length,
      returnedPoints: equity.length,
      note: downsampled
        ? `Equity curve downsampled from ${parsed.equity.length} to ${equity.length} points for display ` +
          '(per-bucket min/max kept). Metrics are computed on the full curve.'
        : null,
    },
    blockedSampling: {
      truncated: blocked.length !== blockedAll.length,
      total: blockedAll.length,
      returned: blocked.length,
      byReason,
    },
    validation,
  }
}
