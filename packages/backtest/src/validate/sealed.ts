/**
 * Sealed-holdout guards (BACKTEST-PLAN §3: the holdout from 2025-06-01 is touched once per
 * strategy, at the end).
 *
 *  - `checkRunWindow`: `pnpm backtest run` refuses any window reaching past 2025-06-01 unless
 *    --unseal is given; with --unseal the run is logged in REGISTER.md as an unseal of those
 *    parameters (`recordUnsealedRun`), which uses up the one sealed look for them.
 *  - `assertUnsealAllowed`: `validate --stage sealed` needs --unseal and is refused when REGISTER.md
 *    or the results directory already shows an unseal of the same (strategy id, paramHash).
 */
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { parseTime } from '../data/time.js'
import { detectRuin } from '../report/ruin.js'
import type { RunResult, Strategy, ValidationReport } from '../types.js'
import { SEALED_START, SEALED_START_MS } from './constants.js'
import { paramHash } from './hashes.js'
import { appendToRegister, markedRuns, readRegister } from './register.js'
import {
  dataCell,
  maxDdCell,
  runRow,
  today,
  UNSEALED_MARKER,
  VIEWED_SEALED_MARKER,
} from './register-rows.js'

export class SealedWindowError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SealedWindowError'
  }
}

/** True when [start, end) reaches into the sealed holdout. */
export function overlapsSealed(end: string | number): boolean {
  return parseTime(end, 'end') > SEALED_START_MS
}

export interface RunWindowCheck {
  overlaps: boolean
  /** Warning to print when the run goes ahead with --unseal. */
  warning: string | null
}

/** Throws SealedWindowError when the window overlaps the holdout and `unseal` is false. */
export function checkRunWindow(options: {
  strategyId: string
  start: string
  end: string
  unseal: boolean
  paramHash: string
}): RunWindowCheck {
  if (!overlapsSealed(options.end)) return { overlaps: false, warning: null }
  if (!options.unseal) {
    throw new SealedWindowError(
      [
        `Refusing to run: the window ${options.start} → ${options.end} reaches into the sealed holdout (${SEALED_START} onwards).`,
        'BACKTEST-PLAN §3: the holdout is touched once per strategy, at the end, so results on it stay an honest test.',
        `Use an end date of ${SEALED_START} or earlier, or pass --unseal to look anyway: the run is then logged in`,
        `docs/research/REGISTER.md as UNSEALED for ${options.strategyId} paramHash=${options.paramHash}, and`,
        '`validate --stage sealed` will refuse these parameters afterwards.',
      ].join('\n'),
    )
  }
  return {
    overlaps: true,
    warning:
      `UNSEALED: this window reaches into the sealed holdout (${SEALED_START} onwards). Logging it in REGISTER.md as the ` +
      `sealed look for ${options.strategyId} paramHash=${options.paramHash}; validate --stage sealed will refuse these parameters.`,
  }
}

/** Append the REGISTER row for a `run --unseal`; returns the run id. */
export async function recordUnsealedRun(options: {
  registerPath: string
  result: RunResult
  strategy: Strategy
  outDir: string
  command?: string
}): Promise<string> {
  const { result, strategy } = options
  const spec = result.spec
  const ruin = detectRuin(result.equity, spec.config.risk.initialEquity, spec.config.risk.riskPct)
  const hash = paramHash(spec.params)
  const { runIds } = await appendToRegister(options.registerPath, {
    runs: [
      runRow({
        date: today(),
        hypothesis: strategy.id,
        stage: 'run --unseal',
        data: dataCell(
          spec.exchange,
          spec.symbols,
          spec.interval,
          spec.start,
          spec.end,
          result.dataHash,
        ),
        trades: result.metrics.trades,
        expectancyR: result.metrics.expectancyR,
        profitFactorR: result.metrics.profitFactorR,
        maxDd: maxDdCell(result.metrics, ruin),
        verdict: 'n/a (single run)',
        notes: `${UNSEALED_MARKER} via run --unseal paramHash=${hash}; sealed window viewed; results ${relResults(options.outDir)}${options.command ? `; \`${options.command}\`` : ''}`,
      }),
    ],
  })
  return runIds[0]
}

function relResults(dir: string): string {
  const i = dir.lastIndexOf(`${path.sep}results${path.sep}`)
  return i >= 0 ? dir.slice(i + 1) : dir
}

export interface PriorSealedLooks {
  /** REGISTER rows / result dirs showing an unseal of these parameters. */
  unsealed: string[]
  /** Pre-guard runs that viewed the sealed window with these parameters. */
  viewed: string[]
}

/** Prior unseals of (strategyId, paramHash) in REGISTER.md and in results/<id>/validate-sealed-*. */
export async function findPriorSealedLooks(options: {
  strategyId: string
  paramHash: string
  registerPath: string
  resultsDir: string
}): Promise<PriorSealedLooks> {
  const doc = await readRegister(options.registerPath)
  const unsealed = markedRuns(doc, options.strategyId, UNSEALED_MARKER, options.paramHash).map(
    (r) => `REGISTER.md ${r[0]} (${r[3]}, ${r[1]})`,
  )
  const viewed = markedRuns(doc, options.strategyId, VIEWED_SEALED_MARKER, options.paramHash).map(
    (r) => `REGISTER.md ${r[0]} (${r[3]}, ${r[1]})`,
  )
  const dir = path.join(options.resultsDir, options.strategyId)
  const entries = await readdir(dir).catch(() => [] as string[])
  for (const name of entries.filter((e) => e.startsWith('validate-sealed-')).sort()) {
    try {
      const report = JSON.parse(
        await readFile(path.join(dir, name, 'validation.json'), 'utf8'),
      ) as ValidationReport
      if (report.spec?.paramHash === options.paramHash)
        unsealed.push(`results/${options.strategyId}/${name}`)
    } catch {
      // A sealed directory without a readable report still counts: the data was opened.
      unsealed.push(`results/${options.strategyId}/${name} (no readable validation.json)`)
    }
  }
  return { unsealed, viewed }
}

/** Throws unless --unseal is given and these parameters were never unsealed before. */
export async function assertUnsealAllowed(options: {
  strategyId: string
  paramHash: string
  unseal: boolean
  registerPath: string
  resultsDir: string
}): Promise<PriorSealedLooks> {
  if (!options.unseal) {
    throw new SealedWindowError(
      `Refusing --stage sealed without --unseal. The sealed holdout (${SEALED_START} onwards) is opened once per strategy ` +
        `and parameter set (${options.strategyId} paramHash=${options.paramHash}); pass --unseal to use that one look.`,
    )
  }
  const prior = await findPriorSealedLooks(options)
  if (prior.unsealed.length > 0) {
    throw new SealedWindowError(
      `Refusing a second unseal of ${options.strategyId} paramHash=${options.paramHash}: already opened in ${prior.unsealed.join('; ')}. ` +
        'BACKTEST-PLAN §3: no re-runs or re-tuning on the holdout; a changed strategy re-enters as a new, renamed hypothesis.',
    )
  }
  return prior
}
