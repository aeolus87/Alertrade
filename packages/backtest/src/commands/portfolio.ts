/**
 * pnpm backtest portfolio [options]
 *
 * The account-level view of every pre-registered strategy, next to simple benchmarks over the
 * same window: annual return, volatility, Sharpe and real drawdown of the whole account; a block
 * bootstrap of its daily returns; each benchmark at the strategy's volatility; α and β against
 * each benchmark. Re-runs registered rules exactly as registered; nothing is tuned and no
 * REGISTER row is added.
 *
 * Windows: in-sample by default. `--stage oos` shows only strategies whose out-of-sample
 * validation already ran (so this never becomes a peek at unseen data). The sealed window is
 * never available here.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { latestValidation, runRegistered, UniverseCache } from '../leaderboard/registered.js'
import {
  analyseRun,
  EQUITY_BOOTSTRAP,
  loadBenchmarks,
  type Benchmark,
  type RunAnalysis,
} from '../portfolio/index.js'
import { resolveResultsDir, runTimestamp } from '../report/write.js'
import { getStrategy, listStrategies } from '../strategies/index.js'
import { DEFAULT_COSTS } from '../types.js'
import { STAGE_WINDOWS } from '../validate/constants.js'
import { resolveRegisterPath } from '../validate/register.js'
import { resolveSpecsDir } from '../validate/specs.js'

const USAGE = `Usage: pnpm backtest portfolio [options]

  --stage is|oos     window (default is). oos lists only strategies whose OOS validation already ran.
  --only A,B         only these strategy ids
  --skip A,B         leave these out
  --runs <n>         block-bootstrap paths (default ${EQUITY_BOOTSTRAP.runs})
  --block <days>     mean bootstrap block length (default ${EQUITY_BOOTSTRAP.meanBlock})
  --out <dir>        results root (default <repo>/results)
  --doc <file>       markdown copy (default <repo>/docs/research/PORTFOLIO[-OOS].md)
  --no-doc           do not write the docs copy
  --specs-dir <dir>  pre-registered specs (default <repo>/docs/research/specs)
  -h, --help         this help

The sealed window is never available here.`

const list = (v: string | undefined) =>
  v === undefined
    ? null
    : new Set(
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      )

export interface PortfolioRow {
  strategyId: string
  name: string
  market: string
  trades: number
  expectancyR: number
  riskPct: number
  maxPositions: number
  analysis: RunAnalysis
}

export interface PortfolioReport {
  generatedAt: string
  stage: 'is' | 'oos'
  window: { start: string; end: string }
  bootstrap: { runs: number; seed: number; meanBlock: number }
  benchmarks: Array<Omit<Benchmark, 'returns'>>
  rows: PortfolioRow[]
  skipped: Array<{ strategyId: string; reason: string }>
  command: string
}

const pct = (x: number, d = 1) => `${x >= 0 ? '+' : ''}${x.toFixed(d)}%`
const dd = (x: number) => (x >= 100 ? '100% (ruined)' : `${x.toFixed(1)}%`)
const num = (x: number, d = 2) => x.toFixed(d)

export function portfolioMarkdown(r: PortfolioReport): string {
  const L: string[] = []
  L.push(
    `# Account-level view, ${r.stage === 'is' ? 'in-sample' : 'out-of-sample'} (${r.window.start} → ${r.window.end})`,
  )
  L.push('')
  L.push(
    `Generated ${r.generatedAt} by \`${r.command}\`. Re-runs of registered rules; not a new trial, no REGISTER row.`,
  )
  L.push('')
  L.push('**How to read it**')
  L.push('')
  L.push(
    '- Strategies are fixed-size accounts (1% risk per trade on the starting equity, no compounding): annual return is the mean daily return × 365, as % of the starting equity.',
  )
  L.push(
    '- Max DD is the real peak-to-trough drop of the whole account (open trades marked daily). Bootstrap p95 resamples the account’s daily returns in blocks (mean ' +
      `${r.bootstrap.meanBlock} days, ${r.bootstrap.runs} paths, seed ${r.bootstrap.seed}), so correlated losses on the same days stay together.`,
  )
  L.push(
    '- Sharpe uses daily returns × √365, no risk-free rate. Benchmarks pay the same fees and slippage and fill at the next open.',
  )
  L.push(
    '- “Same-vol” scales a benchmark to the strategy’s volatility: with the same risk, what it would have earned and lost.',
  )
  L.push(
    '- α is the strategy’s return not explained by the benchmark (annual %, Newey–West t in brackets); |t| below 2 is indistinguishable from zero.',
  )
  L.push(
    '- “100% (ruined)”: the fixed-size account reached zero; the engine keeps trading the same size after that, so its annual return and Sharpe are not meaningful.',
  )
  L.push('')
  L.push('## Benchmarks (natural scale, compounded)')
  L.push('')
  L.push('| Benchmark | CAGR | Vol | Sharpe | Max DD | In market | Fills |')
  L.push('| --- | --- | --- | --- | --- | --- | --- |')
  for (const b of r.benchmarks) {
    L.push(
      `| ${b.name} | ${pct(b.stats.annualReturnPct)} | ${b.stats.annualVolPct.toFixed(0)}% | ${num(b.stats.sharpe)} | ${dd(b.stats.maxDrawdownPct)} | ${(b.timeInMarket * 100).toFixed(0)}% | ${b.fills} |`,
    )
  }
  L.push('')
  L.push('## Strategies (account level)')
  L.push('')
  L.push(
    '| Strategy | Trades | R/trade | Annual | Vol | Sharpe | Max DD | Bootstrap p95 DD | Calmar | Longest underwater | Beats best benchmark Sharpe? |',
  )
  L.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  const rows = [...r.rows].sort((a, b) => b.analysis.stats.sharpe - a.analysis.stats.sharpe)
  for (const x of rows) {
    const s = x.analysis.stats
    const beats = s.sharpe > x.analysis.bestBenchmarkSharpe
    L.push(
      `| ${x.strategyId} | ${x.trades} | ${x.expectancyR >= 0 ? '+' : ''}${x.expectancyR.toFixed(2)} | ${pct(s.annualReturnPct)} | ${s.annualVolPct.toFixed(1)}% | ${num(s.sharpe)} | ${dd(s.maxDrawdownPct)} | ${dd(x.analysis.bootstrap.p95)} | ${num(s.calmar)} | ${s.longestUnderwaterDays} d | ${beats ? 'yes' : 'no'} (${num(x.analysis.bestBenchmarkSharpe)}) |`,
    )
  }
  L.push('')
  L.push('## Against each benchmark')
  L.push('')
  const ids = r.benchmarks.map((b) => b.id)
  L.push(
    `| Strategy | ${r.benchmarks.map((b) => `${b.id}: same-vol annual / DD`).join(' | ')} | ${ids.map((id) => `α vs ${id}`).join(' | ')} | β vs BTC | corr BTC |`,
  )
  L.push(
    `| --- | ${ids.map(() => '---').join(' | ')} | ${ids.map(() => '---').join(' | ')} | --- | --- |`,
  )
  for (const x of rows) {
    const byId = new Map(x.analysis.benchmarks.map((b) => [b.id, b]))
    const vm = ids.map((id) => {
      const b = byId.get(id)
      return b ? `${pct(b.volMatched.annualReturnPct)} / ${dd(b.volMatched.maxDrawdownPct)}` : 'n/a'
    })
    const al = ids.map((id) => {
      const b = byId.get(id)
      return b ? `${pct(b.vs.alphaAnnualPct)} (t ${num(b.vs.alphaT, 1)})` : 'n/a'
    })
    const btc = byId.get('btc-hold')
    L.push(
      `| ${x.strategyId} | ${vm.join(' | ')} | ${al.join(' | ')} | ${btc ? num(btc.vs.beta, 3) : 'n/a'} | ${btc ? num(btc.vs.correlation) : 'n/a'} |`,
    )
  }
  if (r.skipped.length) {
    L.push('')
    L.push('## Not shown')
    L.push('')
    for (const s of r.skipped) L.push(`- ${s.strategyId}: ${s.reason}`)
  }
  L.push('')
  return L.join('\n')
}

export async function run(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      stage: { type: 'string' },
      only: { type: 'string' },
      skip: { type: 'string' },
      runs: { type: 'string' },
      block: { type: 'string' },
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
  const stage = values.stage ?? 'is'
  if (stage !== 'is' && stage !== 'oos') {
    throw new Error(`--stage must be is or oos (the sealed window is never available here)`)
  }
  const runs = values.runs === undefined ? EQUITY_BOOTSTRAP.runs : Number(values.runs)
  const meanBlock = values.block === undefined ? EQUITY_BOOTSTRAP.meanBlock : Number(values.block)
  if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be an integer >= 1')
  if (!(meanBlock >= 1)) throw new Error('--block must be >= 1')
  const only = list(values.only)
  const skip = list(values.skip)
  for (const id of [...(only ?? []), ...(skip ?? [])]) getStrategy(id)

  const { start, end } = STAGE_WINDOWS[stage]
  if (end === null) throw new Error(`${stage} window has no end`)
  const specsDir = resolveSpecsDir(values['specs-dir'])
  const resultsDir = resolveResultsDir(values.out)
  const universe = new UniverseCache()
  const generatedAt = new Date().toISOString()

  const benchmarks = await loadBenchmarks({
    start,
    end,
    costs: DEFAULT_COSTS,
    universe: (await universe.get()).doc,
  })
  const rows: PortfolioRow[] = []
  const skipped: PortfolioReport['skipped'] = []
  for (const base of listStrategies()) {
    if (only && !only.has(base.id)) continue
    if (skip?.has(base.id)) {
      skipped.push({ strategyId: base.id, reason: 'left out with --skip' })
      continue
    }
    if (stage === 'oos' && (await latestValidation(resultsDir, base.id, 'oos')) === null) {
      skipped.push({
        strategyId: base.id,
        reason: 'its out-of-sample validation has not run, so its OOS window stays unseen',
      })
      continue
    }
    const outcome = await runRegistered(base, { specsDir, start, end, universe })
    if (outcome.kind === 'skipped') {
      skipped.push({ strategyId: base.id, reason: outcome.reason })
      continue
    }
    const { result, market, config } = outcome.run
    const analysis = analyseRun(result, {
      initialEquity: config.risk.initialEquity,
      start,
      end,
      benchmarks,
      bootstrap: { runs, seed: EQUITY_BOOTSTRAP.seed, meanBlock },
    })
    rows.push({
      strategyId: base.id,
      name: base.name,
      market,
      trades: result.metrics.trades,
      expectancyR: result.metrics.expectancyR,
      riskPct: config.risk.riskPct,
      maxPositions: config.risk.maxConcurrentPositions,
      analysis,
    })
    const s = analysis.stats
    console.warn(
      `${base.id.padEnd(16)} sharpe ${num(s.sharpe).padStart(5)}  annual ${pct(s.annualReturnPct).padStart(7)}  ` +
        `maxDD ${dd(s.maxDrawdownPct).padStart(6)}  boot p95 ${dd(analysis.bootstrap.p95).padStart(6)}`,
    )
  }

  const report: PortfolioReport = {
    generatedAt,
    stage,
    window: { start, end },
    bootstrap: { runs, seed: EQUITY_BOOTSTRAP.seed, meanBlock },
    benchmarks: benchmarks.map(({ returns: _r, ...b }) => b),
    rows,
    skipped,
    command: `pnpm backtest portfolio ${args.join(' ')}`.trim(),
  }
  const md = portfolioMarkdown(report)
  const dir = path.join(resultsDir, 'portfolio', `${stage}-${runTimestamp(generatedAt)}`)
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, 'portfolio.json'), JSON.stringify(report, null, 2) + '\n')
  await writeFile(path.join(dir, 'portfolio.md'), md)
  console.log(`wrote ${path.join(dir, 'portfolio.md')}`)
  if (!values['no-doc']) {
    const doc = values.doc
      ? path.resolve(values.doc)
      : path.join(
          path.dirname(resolveRegisterPath()),
          stage === 'is' ? 'PORTFOLIO.md' : 'PORTFOLIO-OOS.md',
        )
    await writeFile(doc, md)
    console.log(`wrote ${doc}`)
  }
  console.log('')
  for (const b of benchmarks) {
    console.log(
      `  ${b.name.padEnd(56)} sharpe ${num(b.stats.sharpe)}  CAGR ${pct(b.stats.annualReturnPct)}  maxDD ${dd(b.stats.maxDrawdownPct)}`,
    )
  }
}
