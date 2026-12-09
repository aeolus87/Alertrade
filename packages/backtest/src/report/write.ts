/**
 * Writes one run's outputs to `<root>/<strategyId>/<YYYYMMDD-HHMMSS>-<hash8>/`:
 * result.json (the full RunResult), trades.csv, equity.csv and report.md.
 *
 * hash8 = first 8 hex chars of sha256(spec JSON + dataHash), so the same spec on the same data
 * always gets the same suffix; the timestamp (UTC, run start) keeps repeated runs apart.
 */
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findRepoRoot } from '../data/store.js'
import type { RunResult } from '../types.js'
import { equityCsv, tradesCsv } from './csv.js'
import { renderReport, type RunReportInput } from './markdown.js'

export function runHash(result: RunResult): string {
  return createHash('sha256')
    .update(JSON.stringify(result.spec))
    .update(result.dataHash)
    .digest('hex')
    .slice(0, 8)
}

/** '2026-12-08T10:31:05.123Z' → '20261208-103105'. */
export function runTimestamp(iso: string): string {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-` +
    `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`
  )
}

/** Explicit dir > <repo root>/results. */
export function resolveResultsDir(outDir?: string): string {
  if (outDir) return path.resolve(outDir)
  const root =
    findRepoRoot(process.cwd()) ?? findRepoRoot(path.dirname(fileURLToPath(import.meta.url)))
  if (!root) throw new Error('Cannot locate the repo root (pnpm-workspace.yaml); pass --out <dir>')
  return path.join(root, 'results')
}

export function runDirName(result: RunResult): string {
  return `${runTimestamp(result.startedAt)}-${runHash(result)}`
}

export interface WrittenRun {
  dir: string
  files: { result: string; trades: string; equity: string; report: string }
}

export async function writeRunOutputs(input: RunReportInput, outDir?: string): Promise<WrittenRun> {
  const { result } = input
  const dir = path.join(resolveResultsDir(outDir), result.spec.strategyId, runDirName(result))
  await mkdir(dir, { recursive: true })
  const files = {
    result: path.join(dir, 'result.json'),
    trades: path.join(dir, 'trades.csv'),
    equity: path.join(dir, 'equity.csv'),
    report: path.join(dir, 'report.md'),
  }
  await writeFile(files.result, `${JSON.stringify(result, null, 2)}\n`)
  await writeFile(files.trades, tradesCsv(result.trades))
  await writeFile(files.equity, equityCsv(result.equity))
  await writeFile(files.report, renderReport(input))
  return { dir, files }
}
