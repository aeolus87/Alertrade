/**
 * Outputs of a validation: results/<strategyId>/validate-<stage>-<YYYYMMDD-HHMMSS>-<hash8>/ with
 * validation.json and validation.md, and one REGISTER.md run row (plus the hypothesis row from the
 * pre-registered spec, if the register has none for this id yet).
 *
 * hash8 = sha256(configHash, stage, window, primary data hash), so the same validation on the same
 * data always gets the same suffix.
 */
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fmtNum } from '../report/markdown.js'
import { runTimestamp } from '../report/write.js'
import type { ValidationReport } from '../types.js'
import { renderValidationMarkdown } from './markdown.js'
import { appendToRegister } from './register.js'
import {
  dataCell,
  hypothesisRow,
  maxDdCell,
  runRow,
  today,
  UNSEALED_MARKER,
} from './register-rows.js'
import { specFileName, type SpecDocument } from './specs.js'

export function validationDirName(report: ValidationReport): string {
  const hash = createHash('sha256')
    .update(report.spec.configHash)
    .update(report.stage)
    .update(`${report.spec.window.start}|${report.spec.window.end}`)
    .update(report.dataHashes[`${report.spec.exchange}:${report.stage}`] ?? '')
    .digest('hex')
    .slice(0, 8)
  return `validate-${report.stage}-${runTimestamp(report.startedAt)}-${hash}`
}

export function validationDir(report: ValidationReport, resultsDir: string): string {
  return path.join(resultsDir, report.spec.strategyId, validationDirName(report))
}

export async function writeValidationOutputs(
  report: ValidationReport,
  dir: string,
): Promise<{ json: string; markdown: string }> {
  await mkdir(dir, { recursive: true })
  const json = path.join(dir, 'validation.json')
  const markdown = path.join(dir, 'validation.md')
  await writeFile(json, `${JSON.stringify(report, null, 2)}\n`)
  await writeFile(markdown, renderValidationMarkdown(report))
  return { json, markdown }
}

/** 'results/TEAM-01/validate-is-…' when the dir is under a results/ folder, else the path. */
export function displayPath(dir: string): string {
  const i = dir.lastIndexOf(`${path.sep}results${path.sep}`)
  return i >= 0 ? dir.slice(i + 1) : dir
}

/** The Notes cell of a validation's run row. */
export function registerNotes(report: ValidationReport, dir: string): string {
  const parts = [`paramHash=${report.spec.paramHash}`, `configHash=${report.spec.configHash}`]
  const universe = report.spec.universe
  if (universe)
    parts.push(
      `universe=${universe.id} (point-in-time, ${universe.listings} listings, inputs ${universe.inputsDataHash.slice(0, 12)})`,
    )
  if (report.unsealed) parts.unshift(`${UNSEALED_MARKER} (one-shot sealed holdout)`)
  if (report.forced) parts.push('FORCED (precondition overridden with --force)')
  if (report.verdictReasons.length)
    parts.push(`blocking: ${report.verdictReasons.map((r) => r.split(' ')[0]).join(', ')}`)
  if (report.placebo) parts.push(`placebo rank ${fmtNum(report.placebo.percentileRank, 1)}`)
  if (report.dsr)
    parts.push(
      `DSR ${report.dsr.dsr === null ? 'n/a' : fmtNum(report.dsr.dsr, 3)} (N=${report.dsr.trials})`,
    )
  const pre = report.spec.preRegistration
  parts.push(
    pre.found ? (pre.matches ? 'spec matches' : 'differs from spec') : 'not pre-registered',
  )
  parts.push(displayPath(dir))
  return parts.join('; ')
}

/** Append the run row (and the hypothesis row from `spec`, if missing). Returns the run id. */
export async function recordValidation(
  report: ValidationReport,
  dir: string,
  registerPath: string,
  spec: SpecDocument | null,
): Promise<string> {
  const s = report.spec
  // A spec on a point-in-time universe is its own hypothesis row (`ID@universe`), while the run
  // row keeps the strategy id so the trial count (DSR) accumulates across universes.
  const pit = spec?.universe.pointInTime ?? null
  const { runIds } = await appendToRegister(registerPath, {
    hypotheses: spec
      ? [
          hypothesisRow({
            id: pit ? `${spec.id}@${pit.id}` : spec.id,
            registered: spec.registered,
            specFile: `specs/${specFileName(spec.id, pit?.id)}${spec.source ? ` (source ${spec.source.replace(/^docs\/research\//, '')})` : ''}`,
            family: spec.family ?? '–',
            hypothesis: spec.hypothesis,
            passBars: 'yes: plan §3 defaults, in the spec',
            status: `pre-registered ${spec.registered}: spec written before the first validation`,
          }),
        ]
      : [],
    skipExistingHypotheses: true,
    runs: [
      runRow({
        date: today(Date.parse(report.startedAt)),
        hypothesis: s.strategyId,
        stage: `validate-${report.stage}`,
        data: dataCell(
          s.exchange,
          s.symbols,
          s.interval,
          s.window.start,
          s.window.end,
          report.dataHashes[`${s.exchange}:${report.stage}`] ?? '',
          s.universe?.id ?? null,
        ),
        trades: report.metrics.trades,
        expectancyR: report.metrics.expectancyR,
        profitFactorR: report.metrics.profitFactorR,
        maxDd: maxDdCell(report.metrics, report.ruin),
        verdict: report.verdict,
        notes: registerNotes(report, dir),
      }),
    ],
  })
  return runIds[0]
}
