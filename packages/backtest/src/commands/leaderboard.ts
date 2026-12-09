/**
 * pnpm backtest leaderboard [options]
 *
 * Re-runs every pre-registered strategy with exactly its registered parameters, costs and market
 * over the in-sample window, scores each run by the low end of its 95% CI of R per trade, and
 * writes results/leaderboard/<timestamp>/{leaderboard.json,leaderboard.md} plus
 * docs/research/LEADERBOARD.md. Nothing is tuned and no REGISTER row is added: a re-run of
 * registered rules on data they were already tested on is not a new trial.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { runBacktest } from '../engine/run.js'
import {
  buildEntry,
  halfYearWindows,
  rankEntries,
  type LeaderboardEntry,
  type OosResult,
} from '../leaderboard/compute.js'
import { leaderboardMarkdown, type LeaderboardReport } from '../leaderboard/markdown.js'
import { resolveResultsDir, runTimestamp } from '../report/write.js'
import { loadRunData, loadUniverseRunData, toRunBacktestOptions } from '../runner/index.js'
import type { LoadedRunData } from '../runner/index.js'
import { getStrategy, listStrategies } from '../strategies/index.js'
import { DEFAULT_COSTS, DEFAULT_RISK, type EngineConfig, type Strategy } from '../types.js'
import { MembershipIndex, withUniverse } from '../universe/gate.js'
import { readUniverse, type LoadedUniverse } from '../universe/store.js'
import { UNIVERSE_ID } from '../universe/rules.js'
import { STAGE_WINDOWS } from '../validate/constants.js'
import { resolveRegisterPath } from '../validate/register.js'
import { readSpecDocument, resolveSpecsDir, type SpecDocument } from '../validate/specs.js'

const USAGE = `Usage: pnpm backtest leaderboard [options]

  --top <n>          rows in the top list (default 10)
  --only A,B         rank only these strategy ids
  --skip A,B         leave these strategy ids out (listed under "Not ranked")
  --out <dir>        results root (default <repo>/results)
  --doc <file>       markdown copy (default <repo>/docs/research/LEADERBOARD.md)
  --no-doc           do not write the docs copy
  --specs-dir <dir>  pre-registered specs (default <repo>/docs/research/specs)
  -h, --help         this help

In-sample window only (${STAGE_WINDOWS.is.start} → ${STAGE_WINDOWS.is.end}). Each strategy runs on the market of its
spec: the survivorship-free ${UNIVERSE_ID} universe when a <ID>@${UNIVERSE_ID} spec exists, else the spec's
basket. Slot order is the engine default (${DEFAULT_RISK.slotOrder}, seed ${DEFAULT_RISK.slotSeed}) for every strategy.`

const list = (v: string | undefined) =>
  v === undefined
    ? null
    : new Set(
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      )

/** The registered engine config, with the current default slot order so every row is comparable. */
function engineFor(spec: SpecDocument): EngineConfig {
  return {
    costs: { ...DEFAULT_COSTS, ...spec.engine.costs },
    risk: {
      ...DEFAULT_RISK,
      ...spec.engine.risk,
      slotOrder: DEFAULT_RISK.slotOrder,
      slotSeed: DEFAULT_RISK.slotSeed,
    },
  }
}

/** Latest validate-<stage>-<ts> result under results/<ID>, or null when that stage never ran. */
async function latestValidation(
  resultsDir: string,
  strategyId: string,
  stage: 'is' | 'oos',
): Promise<OosResult | null> {
  const dir = path.join(resultsDir, strategyId)
  let names: string[]
  try {
    names = (await readdir(dir)).filter((n) => n.startsWith(`validate-${stage}-`)).sort()
  } catch {
    return null
  }
  for (const name of names.reverse()) {
    try {
      const v = JSON.parse(await readFile(path.join(dir, name, 'validation.json'), 'utf8')) as {
        verdict: string
        metrics: { trades: number; expectancyR: number }
        gates?: Array<{ id: string; status: string }>
      }
      return {
        verdict: v.verdict,
        trades: v.metrics.trades,
        expectancyR: v.metrics.expectancyR,
        failedGates: (v.gates ?? []).filter((g) => g.status === 'fail').map((g) => g.id),
        dir: path.join(strategyId, name),
      }
    } catch {
      // unreadable or partial result: try the previous one
    }
  }
  return null
}

export async function run(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      top: { type: 'string' },
      only: { type: 'string' },
      skip: { type: 'string' },
      out: { type: 'string' },
      doc: { type: 'string' },
      'no-doc': { type: 'boolean' },
      'specs-dir': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) {
    console.log(USAGE)
    return
  }
  const top = values.top === undefined ? 10 : Number(values.top)
  if (!Number.isInteger(top) || top < 1) throw new Error('--top must be an integer >= 1')
  const only = list(values.only)
  const skip = list(values.skip)
  for (const id of [...(only ?? []), ...(skip ?? [])]) getStrategy(id) // throws on a typo

  const specsDir = resolveSpecsDir(values['specs-dir'])
  const resultsDir = resolveResultsDir(values.out)
  const { start, end } = STAGE_WINDOWS.is
  if (end === null) throw new Error('in-sample window has no end')
  const endMs = Date.parse(end)
  const windows = halfYearWindows(start, end)
  const generatedAt = new Date().toISOString()

  let universe: LoadedUniverse | null = null
  const entries: LeaderboardEntry[] = []
  const skipped: Array<{ strategyId: string; reason: string }> = []

  for (const base of listStrategies()) {
    if (only && !only.has(base.id)) continue
    if (skip?.has(base.id)) {
      skipped.push({ strategyId: base.id, reason: 'left out with --skip' })
      continue
    }
    const uniSpec = await readSpecDocument(specsDir, base.id, UNIVERSE_ID)
    const spec = uniSpec ?? (await readSpecDocument(specsDir, base.id))
    if (!spec) {
      skipped.push({
        strategyId: base.id,
        reason: 'no pre-registered spec (not ranked until registered)',
      })
      continue
    }
    const t0 = performance.now()
    let strategy: Strategy = base
    let loaded: LoadedRunData
    let market: string
    try {
      if (uniSpec) {
        universe ??= await readUniverse(UNIVERSE_ID)
        strategy = withUniverse(base, MembershipIndex.fromDocument(universe.doc))
        loaded = await loadUniverseRunData({ strategy, universe: universe.doc, start, end })
        market = UNIVERSE_ID
      } else {
        loaded = await loadRunData({
          strategy,
          exchange: spec.universe.exchange,
          symbols: spec.universe.symbols,
          start,
          end,
        })
        market = `${spec.universe.exchange} ${spec.universe.basket ?? spec.universe.symbols.join(',')}`
      }
    } catch (err) {
      skipped.push({
        strategyId: base.id,
        reason: `data: ${(err as Error).message.split('\n')[0]}`,
      })
      continue
    }
    const result = runBacktest(toRunBacktestOptions(loaded, engineFor(spec), spec.params))
    const entry = buildEntry({
      strategyId: base.id,
      name: base.name,
      family: base.family ?? null,
      interval: base.interval,
      market,
      fairUniverse: uniSpec !== null,
      params: spec.params,
      trades: result.trades,
      metrics: result.metrics,
      end: endMs,
      windows,
    })
    entry.oos = await latestValidation(resultsDir, base.id, 'oos')
    entry.isValidation = await latestValidation(resultsDir, base.id, 'is')
    entries.push(entry)
    const secs = ((performance.now() - t0) / 1000).toFixed(1)
    console.warn(
      `${base.id.padEnd(20)} ${base.interval.padEnd(3)} ${market.padEnd(18)} ${String(entry.trades).padStart(5)} trades  ` +
        `avg ${entry.expectancyR.toFixed(2)}R  CI low ${entry.ci95[0].toFixed(2)}R  ${secs}s`,
    )
  }

  const ranked = rankEntries(entries)
  const report: LeaderboardReport = {
    generatedAt,
    window: { start, end },
    engineNote: `slot order ${DEFAULT_RISK.slotOrder} (seed ${DEFAULT_RISK.slotSeed}), registered costs and risk per spec, non-compounding`,
    top,
    ranked,
    skipped,
    command: `pnpm backtest leaderboard ${args.join(' ')}`.trim(),
  }
  const md = leaderboardMarkdown(report)
  const dir = path.join(resultsDir, 'leaderboard', runTimestamp(generatedAt))
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, 'leaderboard.json'), JSON.stringify(report, null, 2) + '\n')
  await writeFile(path.join(dir, 'leaderboard.md'), md)
  console.log(`wrote ${path.join(dir, 'leaderboard.md')}`)
  if (!values['no-doc']) {
    const doc = values.doc
      ? path.resolve(values.doc)
      : path.join(path.dirname(resolveRegisterPath()), 'LEADERBOARD.md')
    await writeFile(doc, md)
    console.log(`wrote ${doc}`)
  }
  console.log('')
  for (const [i, e] of ranked.slice(0, top).entries()) {
    console.log(
      `${String(i + 1).padStart(2)}. ${e.strategyId.padEnd(20)} score ${e.score.toFixed(2)}R  avg ${e.expectancyR.toFixed(2)}R  ` +
        `${e.trades} trades  ${e.positiveWindows}/${e.windows.length} halves+  stage1 ${e.stage1}` +
        (e.isValidation && !e.isValidation.verdict.startsWith('PASS')
          ? `  IS-validation FAIL (${e.isValidation.failedGates.join(', ')})`
          : '') +
        (e.oos ? `  OOS ${e.oos.verdict} ${e.oos.expectancyR.toFixed(2)}R` : ''),
    )
  }
}
