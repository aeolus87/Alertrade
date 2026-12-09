/**
 * Latest validation verdict per strategy, read type-loosely from the folders `pnpm backtest validate`
 * writes next to the runs:
 *
 *   <resultsDir>/<strategyId>/validate-<stage>-<YYYYMMDD-HHMMSS>-<hash8>/validation.json
 *
 * A validation is strategy-level (its own backtests, possibly other params / window / exchange), so
 * callers compare its spec with a run's before presenting it as that run's verdict.
 */
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import type { GateStatus, ValidationReport } from '@alertrade/backtest'
import { isDirectory, isNotFound, isSafeSegment, safeJoin } from './paths.js'

export const VALIDATION_DIR_PREFIX = 'validate-'
/** Newest validation folders (by name) considered per strategy. */
const MAX_FOLDERS_SCANNED = 50

const FOLDER = /^validate-([a-z]+)-(\d{8})-(\d{6})-/

export interface ValidationGate {
  id: string
  name: string
  status: GateStatus | string
  threshold: string
  notes: string[]
  measured: Record<string, unknown>
}

export interface StrategyValidation {
  /** Folder name under results/<strategyId>/. */
  folder: string
  stage: string | null
  /** e.g. 'FAIL', 'PASS-IS (next: OOS)'. */
  verdict: string
  verdictReasons: string[]
  gates: ValidationGate[]
  startedAt: string | null
  forced: boolean
  unsealed: boolean
  /** What the validation ran on (null fields when validation.json doesn't say). */
  spec: {
    exchange: string | null
    symbols: string[]
    interval: string | null
    window: { start: string; end: string } | null
    params: Record<string, unknown> | null
  }
}

export function isValidationDir(name: string): boolean {
  return name.startsWith(VALIDATION_DIR_PREFIX)
}

/** ms epoch from a folder name's stamp (UTC), or 0. */
function folderTime(name: string): number {
  const m = FOLDER.exec(name)
  if (!m) return 0
  const [, , d, t] = m
  const iso = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}Z`
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []

/** Type-loose read of a validation.json; null unless it at least carries a verdict string. */
export function parseValidation(folder: string, raw: unknown): StrategyValidation | null {
  if (!isRecord(raw)) return null
  const r = raw as Partial<Record<keyof ValidationReport, unknown>>
  const verdict = str(r.verdict)
  if (!verdict) return null
  const spec = isRecord(r.spec) ? r.spec : {}
  const window = isRecord(spec.window) ? spec.window : null
  const gates: ValidationGate[] = Array.isArray(r.gates)
    ? r.gates.filter(isRecord).map((g) => ({
        id: str(g.id) ?? '',
        name: str(g.name) ?? '',
        status: str(g.status) ?? 'unknown',
        threshold: str(g.threshold) ?? '',
        notes: strings(g.notes),
        measured: isRecord(g.measured) ? g.measured : {},
      }))
    : []
  return {
    folder,
    stage: str(r.stage) ?? FOLDER.exec(folder)?.[1] ?? null,
    verdict,
    verdictReasons: strings(r.verdictReasons),
    gates,
    startedAt: str(r.startedAt),
    forced: r.forced === true,
    unsealed: r.unsealed === true,
    spec: {
      exchange: str(spec.exchange),
      symbols: strings(spec.symbols),
      interval: str(spec.interval),
      window:
        window && typeof window.start === 'string' && typeof window.end === 'string'
          ? { start: window.start, end: window.end }
          : null,
      params: isRecord(spec.params) ? spec.params : null,
    },
  }
}

function startedMs(v: StrategyValidation): number {
  const t = v.startedAt ? Date.parse(v.startedAt) : NaN
  return Number.isFinite(t) ? t : folderTime(v.folder)
}

const cache = new Map<string, { mtimeMs: number; size: number; value: StrategyValidation | null }>()

export function clearValidationCache(): void {
  cache.clear()
}

async function readValidationFile(
  file: string,
  folder: string,
): Promise<StrategyValidation | null> {
  let info
  try {
    info = await stat(file)
  } catch (err) {
    if (isNotFound(err)) return null
    throw err
  }
  const hit = cache.get(file)
  if (hit && hit.mtimeMs === info.mtimeMs && hit.size === info.size) return hit.value
  let value: StrategyValidation | null = null
  try {
    value = parseValidation(folder, JSON.parse(await readFile(file, 'utf8')))
  } catch {
    value = null // unreadable or half-written: ignore this folder
  }
  cache.set(file, { mtimeMs: info.mtimeMs, size: info.size, value })
  return value
}

/** The most recent readable validation of `strategyId`, or null when there is none. */
export async function latestValidation(
  resultsDir: string | null,
  strategyId: string,
): Promise<StrategyValidation | null> {
  if (!isDirectory(resultsDir)) return null
  const strategyDir = safeJoin(resultsDir, strategyId)
  let names: string[]
  try {
    names = (await readdir(strategyDir, { withFileTypes: true }))
      .filter((e) => e.isDirectory() && isSafeSegment(e.name) && isValidationDir(e.name))
      .map((e) => e.name)
  } catch (err) {
    if (isNotFound(err)) return null
    throw err
  }
  names.sort((a, b) => folderTime(b) - folderTime(a) || (a < b ? 1 : a > b ? -1 : 0))

  let best: StrategyValidation | null = null
  for (const folder of names.slice(0, MAX_FOLDERS_SCANNED)) {
    const v = await readValidationFile(path.join(strategyDir, folder, 'validation.json'), folder)
    if (v && (!best || startedMs(v) > startedMs(best))) best = v
  }
  return best
}

function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((x, i) => sameJson(x, b[i]))
    )
  }
  if (isRecord(a) && isRecord(b)) {
    const ka = Object.keys(a).sort()
    const kb = Object.keys(b).sort()
    return sameJson(ka, kb) && ka.every((k) => sameJson(a[k], b[k]))
  }
  return false
}

export interface ValidationMatch {
  /** null when the validation doesn't record that field. */
  params: boolean | null
  exchange: boolean | null
  interval: boolean | null
  symbols: boolean | null
  window: boolean | null
}

/** How the validation's spec compares with a run's (a mismatch means the verdict isn't this run's). */
export function compareWithRun(
  v: StrategyValidation,
  run: {
    params: unknown
    exchange: string
    interval: string
    symbols: readonly string[]
    start: string
    end: string
  },
): ValidationMatch {
  const sorted = (xs: readonly string[]) => [...xs].sort()
  return {
    params: v.spec.params === null ? null : sameJson(v.spec.params, run.params),
    exchange: v.spec.exchange === null ? null : v.spec.exchange === run.exchange,
    interval: v.spec.interval === null ? null : v.spec.interval === run.interval,
    symbols:
      v.spec.symbols.length === 0 ? null : sameJson(sorted(v.spec.symbols), sorted(run.symbols)),
    window:
      v.spec.window === null
        ? null
        : v.spec.window.start === run.start && v.spec.window.end === run.end,
  }
}
