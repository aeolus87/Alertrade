/**
 * pnpm backtest validate --strategy ID [options]
 *
 * Runs the validation gates of BACKTEST-PLAN §3 for one stage, writes
 * results/<strategyId>/validate-<stage>-<YYYYMMDD-HHMMSS>-<hash8>/{validation.json,validation.md},
 * appends one run row to docs/research/REGISTER.md and prints the gate table.
 */
import { parseArgs } from 'node:util'
import { parseSymbols } from '../data/cli-args.js'
import { BASKETS } from '../data/presets.js'
import { parseExchange } from '../data/sources.js'
import { fmtNum } from '../report/markdown.js'
import { resolveResultsDir } from '../report/write.js'
import { getStrategy, parseParamOverrides } from '../strategies/index.js'
import {
  DEFAULT_COSTS,
  DEFAULT_RISK,
  type EngineConfig,
  type ValidationReport,
  type ValidationStage,
} from '../types.js'
import { PLACEBO, ROBUSTNESS } from '../validate/constants.js'
import {
  displayPath,
  recordValidation,
  validationDir,
  writeValidationOutputs,
} from '../validate/output.js'
import { defaultWorkerCount } from '../validate/placebo-pool.js'
import { resolveRegisterPath } from '../validate/register.js'
import { runValidation } from '../validate/run-validation.js'
import { readSpecDocument, resolveSpecsDir } from '../validate/specs.js'
import {
  KNOWN_UNIVERSES,
  isKnownUniverse,
  readUniverse,
  type LoadedUniverse,
} from '../universe/store.js'

const DEFAULT_BASKET = 'majors'

const USAGE = `Usage: pnpm backtest validate --strategy <ID> [options]

  --strategy <ID>        strategy card id (pnpm backtest run --list)
  --exchange <name>      binance | coinbase | mexc (default: the basket's first exchange, else binance)
  --basket <name>        ${Object.keys(BASKETS).join(' | ')} (default ${DEFAULT_BASKET}; ignored with --symbols)
  --symbols A,B          explicit symbol list instead of a basket
  --universe <id>        point-in-time universe instead of a basket (${KNOWN_UNIVERSES.join(' | ')}; build it
                         with pnpm backtest universe build): entries gated by quarterly membership
  --param key=value      strategy parameter override (repeatable)
  --stage is|oos|sealed  default is. IS 2019-01-01→2024-01-01, OOS 2024-01-01→2025-06-01,
                         sealed 2025-06-01→last closed bar (all ends exclusive)
  --placebo-runs <n>     matched random-entry runs (default ${PLACEBO.runs}; 0 = skip, gate not testable)
  --mc-runs <n>          Monte Carlo reshuffles (default ${ROBUSTNESS.monteCarloRuns})
  --seed <n>             first placebo seed (default 1)
  --workers <n>          placebo worker threads (default ${defaultWorkerCount()}: CPUs − 1, capped at 1 per 2 GB RAM; 0 = in-process)
  --unseal               required for --stage sealed (allowed once per strategy + params)
  --force                run --stage oos / sealed without the earlier stage's pass (logged as FORCED)
  --max-positions <n>    max concurrent positions (default ${DEFAULT_RISK.maxConcurrentPositions}); must match the spec
  --out <dir>            results root (default <repo>/results)
  --register <file>      register to append to (default <repo>/docs/research/REGISTER.md)
  --specs-dir <dir>      pre-registered specs (default <repo>/docs/research/specs)
  -h, --help             this help`

function int(name: string, value: string | undefined, fallback: number, min: number): number {
  if (value === undefined) return fallback
  const n = Number(value)
  if (value.trim() === '' || !Number.isInteger(n) || n < min)
    throw new Error(`--${name} must be an integer ≥ ${min} (got '${value}')`)
  return n
}

const quote = (a: string) => (/^[\w./:=,@+-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)

export function renderValidationSummary(report: ValidationReport, dir: string): string {
  const lines = [
    `${report.spec.strategyId} validate ${report.stage} · ${report.spec.exchange} ${report.spec.basket ?? report.spec.symbols.join(',')} ${report.spec.interval} · ${report.spec.window.start} → ${report.spec.window.end}`,
  ]
  for (const g of report.gates) {
    // For a failed gate, lead with the first failing check rather than a passing one. Notes mark
    // failure either as a "FAIL…" prefix or a "→ FAIL" verdict suffix (cross-feed per-exchange lines).
    const note =
      (g.status === 'fail' ? g.notes.find((n) => /^FAIL\b|→ FAIL\b/.test(n)) : undefined) ??
      g.notes[0]
    lines.push(`  ${g.status.toUpperCase().padEnd(12)} ${g.id.padEnd(17)} ${note ?? ''}`)
  }
  lines.push(`VERDICT: ${report.verdict}${report.forced ? ' (FORCED)' : ''}`)
  const t = report.timings
  lines.push(
    `time ${fmtNum((t.total ?? 0) / 1000, 1)} s` +
      (report.placebo
        ? ` (placebo ${fmtNum(report.placebo.durationMs / 1000, 1)} s, ${report.placebo.runs} runs, ${report.placebo.workers || 'in-process'} workers)`
        : ''),
  )
  lines.push(
    `→ ${displayPath(dir)}${report.registerRunId ? ` · REGISTER ${report.registerRunId}` : ''}`,
  )
  return lines.join('\n')
}

export async function run(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      strategy: { type: 'string' },
      exchange: { type: 'string' },
      basket: { type: 'string' },
      symbols: { type: 'string' },
      universe: { type: 'string' },
      param: { type: 'string', multiple: true },
      stage: { type: 'string' },
      'placebo-runs': { type: 'string' },
      'mc-runs': { type: 'string' },
      seed: { type: 'string' },
      workers: { type: 'string' },
      unseal: { type: 'boolean' },
      force: { type: 'boolean' },
      'max-positions': { type: 'string' },
      out: { type: 'string' },
      register: { type: 'string' },
      'specs-dir': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
    allowPositionals: false,
  })
  if (values.help) {
    console.log(USAGE)
    return
  }
  if (!values.strategy) throw new Error(`--strategy is required.\n\n${USAGE}`)
  const strategy = getStrategy(values.strategy)
  const overrides = parseParamOverrides(strategy, values.param ?? [])

  const stage = (values.stage ?? 'is') as ValidationStage
  if (!['is', 'oos', 'sealed'].includes(stage))
    throw new Error(`--stage must be is, oos or sealed (got '${values.stage}')`)
  if (values.unseal && stage !== 'sealed')
    throw new Error('--unseal only applies to --stage sealed')

  const selectors = [values.symbols, values.basket, values.universe].filter((v) => v !== undefined)
  if (selectors.length > 1) throw new Error('Pass only one of --basket, --symbols or --universe')
  let symbols: string[]
  let basket: string | null = null
  let exchangeDefault = 'binance'
  let universe: LoadedUniverse | null = null
  if (values.universe !== undefined) {
    if (!isKnownUniverse(values.universe))
      throw new Error(
        `Unknown universe '${values.universe}' (known: ${KNOWN_UNIVERSES.join(', ')})`,
      )
    universe = await readUniverse(values.universe)
    symbols = []
    exchangeDefault = universe.doc.rule.exchange
    if (values.exchange !== undefined && parseExchange(values.exchange) !== exchangeDefault)
      throw new Error(
        `Universe '${universe.doc.id}' is defined on ${exchangeDefault}, not ${values.exchange}`,
      )
  } else if (values.symbols !== undefined) {
    symbols = parseSymbols(values.symbols)
    if (symbols.length === 0) throw new Error('--symbols is empty')
  } else {
    basket = values.basket ?? DEFAULT_BASKET
    const b = BASKETS[basket]
    if (!b)
      throw new Error(`Unknown basket '${basket}' (known: ${Object.keys(BASKETS).join(', ')})`)
    symbols = [...b.symbols]
    exchangeDefault = b.exchanges[0]
    if (values.exchange !== undefined && !b.exchanges.includes(parseExchange(values.exchange))) {
      throw new Error(
        `Basket '${basket}' is defined on ${b.exchanges.join(', ')}, not ${values.exchange}; pass --symbols for other markets`,
      )
    }
  }
  const exchange = parseExchange(values.exchange ?? exchangeDefault)

  const resultsDir = resolveResultsDir(values.out)
  const registerPath = resolveRegisterPath(values.register)
  const specsDir = resolveSpecsDir(values['specs-dir'])
  const command = `pnpm backtest validate ${args.map(quote).join(' ')}`

  const maxPositions = int(
    'max-positions',
    values['max-positions'],
    DEFAULT_RISK.maxConcurrentPositions,
    1,
  )
  const config: EngineConfig = {
    costs: { ...DEFAULT_COSTS },
    risk: { ...DEFAULT_RISK, maxConcurrentPositions: maxPositions },
  }
  const report = await runValidation({
    strategy,
    config,
    overrides,
    exchange,
    symbols,
    basket,
    stage,
    placeboRuns: int('placebo-runs', values['placebo-runs'], PLACEBO.runs, 0),
    placeboSeed: int('seed', values.seed, 1, 0),
    mcRuns: int('mc-runs', values['mc-runs'], ROBUSTNESS.monteCarloRuns, 1),
    workers: int('workers', values.workers, defaultWorkerCount(), 0),
    unseal: values.unseal ?? false,
    force: values.force ?? false,
    resultsDir,
    registerPath,
    specsDir,
    command,
    log: (line) => console.error(line),
    universe,
  })

  const dir = validationDir(report, resultsDir)
  report.outputDir = displayPath(dir)
  report.registerRunId = await recordValidation(
    report,
    dir,
    registerPath,
    await readSpecDocument(specsDir, strategy.id, universe?.doc.id),
  )
  await writeValidationOutputs(report, dir)
  console.log(renderValidationSummary(report, dir))
}
