/**
 * Directory resolution and path-segment validation for the read-only backtest / paper-bot routes.
 *
 * Every user-supplied path segment (strategy id, run id, bot id) must pass `isSafeSegment` before it
 * touches the filesystem, and `safeJoin` re-checks that the joined path stays inside its root.
 */
import { statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findRepoRoot, resolveDataDir } from '@alertrade/backtest'

/** Letters, digits, '.', '_' and '-'; 1-128 chars; must not start with '.'; never contains '..'. */
const SAFE_SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$/

export function isSafeSegment(value: unknown): value is string {
  return typeof value === 'string' && SAFE_SEGMENT.test(value) && !value.includes('..')
}

export class UnsafePathError extends Error {
  constructor(segment: string) {
    super(`Unsafe path segment '${segment}'`)
    this.name = 'UnsafePathError'
  }
}

/** Join validated segments under `root`; throws if a segment is unsafe or the result escapes root. */
export function safeJoin(root: string, ...segments: string[]): string {
  for (const s of segments) if (!isSafeSegment(s)) throw new UnsafePathError(s)
  const base = path.resolve(root)
  const target = path.resolve(base, ...segments)
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw new UnsafePathError(segments.join('/'))
  }
  return target
}

const moduleDir = path.dirname(fileURLToPath(import.meta.url))

/** Monorepo root (the dir holding pnpm-workspace.yaml): from this module's location, then the cwd. */
export function findAlertradeRoot(): string | null {
  return findRepoRoot(moduleDir) ?? findRepoRoot(process.cwd())
}

/** $ALERTRADE_RESULTS_DIR, else <repo root>/results; null when neither can be determined. */
export function resolveResultsDir(): string | null {
  const fromEnv = process.env.ALERTRADE_RESULTS_DIR?.trim()
  if (fromEnv) return path.resolve(fromEnv)
  const root = findAlertradeRoot()
  return root ? path.join(root, 'results') : null
}

/**
 * The backtest package's data dir ($ALERTRADE_DATA_DIR, else <repo root>/data), the same one the
 * `pnpm backtest bot` CLI writes to. Null when it can't be resolved (e.g. a deploy without the repo).
 */
export function resolveBotDataDir(): string | null {
  try {
    return resolveDataDir()
  } catch {
    return null
  }
}

export function isDirectory(dir: string | null): dir is string {
  if (!dir) return false
  try {
    return statSync(dir).isDirectory()
  } catch {
    return false
  }
}

export function isNotFound(err: unknown): boolean {
  const code = typeof err === 'object' && err !== null ? (err as { code?: unknown }).code : null
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/** Error text safe to return to clients: absolute paths under `dirs` are replaced by a label. */
export function publicErrorMessage(err: unknown, dirs: Record<string, string | null>): string {
  let text = err instanceof Error ? err.message : String(err)
  for (const [label, dir] of Object.entries(dirs)) {
    if (dir) text = text.split(dir).join(label)
  }
  return text
}
