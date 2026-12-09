/**
 * Impact of the 2026-12-08 engine revision (docs/research/ENGINE-REVISIONS.md) on past runs.
 *
 * For every run row in docs/research/REGISTER.md that points at a results/ directory, reruns only
 * the base backtest with the stored configuration, data window and parameters:
 *
 *  - slotOrder 'symbol' (the legacy rule), which must reproduce the stored metrics exactly (and,
 *    for a `pnpm backtest run` result, the stored trades, blocked signals and equity curve);
 *  - slotOrder 'random' with seeds 1 … --seeds (seed 1 is the new default; 2 … 6 are the seeds
 *    the 2e-slot-order gate uses), reporting trades, expectancy, PF(R), the largest symbol share
 *    and the stage-1 gate under each;
 *  - optionally the pre-revision engine (--baseline-engine <dist dir of a pre-revision build>),
 *    which must also reproduce the stored metrics.
 *
 * Read-only: it writes nothing under results/ and never touches REGISTER.md, so these reruns are
 * not trials (nothing is selected on them). The data hash of every reload is checked against the
 * stored one, and a universe run's universe file against its stored sha256.
 *
 *   node --max-old-space-size=4096 packages/backtest/dist/validate/slot-order-impact.js \
 *     [--only R-0003,R-0020] [--seeds 6] [--baseline-engine <dir>] [--json <file>]
 */
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { findRepoRoot } from '../data/store.js'
import { runBacktest } from '../engine/run.js'
import { loadRunData, toRunBacktestOptions, type LoadedRunData } from '../runner/load.js'
import { loadUniverseRunData } from '../runner/load-universe.js'
import { getStrategy } from '../strategies/index.js'
import type {
  BlockedSignal,
  EngineConfig,
  EquityPoint,
  Exchange,
  Metrics,
  Params,
  RunResult,
  Strategy,
  Trade,
  ValidationReport,
} from '../types.js'
import { MembershipIndex, withUniverse } from '../universe/gate.js'
import { readUniverse } from '../universe/store.js'
import { STAGE_WINDOWS } from './constants.js'
import { maxSymbolShare, stage1Gate } from './gates.js'
import { canonicalJson } from './hashes.js'
import { readRegister, recordRows, resolveRegisterPath } from './register.js'
import { slotContention, withSlotRule, type SlotContention } from './slot-sensitivity.js'

/** One past run, as stored. */
export interface PastRun {
  id: string
  dir: string
  kind: 'validate' | 'run'
  strategyId: string
  params: Params
  exchange: Exchange
  symbols: string[]
  start: string
  end: string
  config: EngineConfig
  universe: { id: string; fileSha256: string } | null
  dataHash: string
  metrics: Metrics
  /** Only a `pnpm backtest run` result stores these. */
  trades: Trade[] | null
  blocked: BlockedSignal[] | null
  equity: EquityPoint[] | null
  verdict: string | null
  /** Gate ids with status 'fail' in the stored validation. */
  failedGates: string[]
  /** The stored validation's 1-is gate (null for a run result). */
  stage1: { status: 'pass' | 'fail'; failures: string[] } | null
}

export interface VariantResult {
  label: string
  trades: number
  expectancyR: number
  profitFactorR: number
  maxSymbolShare: number | null
  maxSymbol: string | null
  contention: SlotContention
  invalidStop: number
  /** null outside the IS window (stage 1 is defined on it only). */
  stage1: 'pass' | 'fail' | null
  stage1Failures: string[]
  /** Exact reproduction of the stored run (metrics; plus trades, blocked, equity when stored). */
  matchesStored: boolean
  mismatches: string[]
}

export interface RunImpact {
  id: string
  strategyId: string
  kind: PastRun['kind']
  scope: string
  symbols: number
  stored: VariantResult
  symbol: VariantResult
  /** The pre-revision engine on the stored config (only with --baseline-engine). */
  baseline: VariantResult | null
  /**
   * Attribution (only with --baseline-engine): the pre-revision engine with the revision's price
   * rule emulated by a strategy wrapper (withPriceRule) must equal the 'symbol' rerun exactly
   * (trades, blocked signals, equity, metrics). Then the slot rule 'symbol' is the old feed order,
   * and every difference between 'symbol' and the stored run comes from the price rule.
   */
  priceRule: { emulatedEqualsSymbol: boolean; mismatches: string[] } | null
  random: VariantResult[]
  verdict: string | null
  failedGates: string[]
  flip: string
}

/** JSON round trip, so a fresh result compares like a stored one (NaN → null, -0 → 0). */
const norm = (value: unknown): unknown => JSON.parse(JSON.stringify(value)) as unknown
const same = (a: unknown, b: unknown) => canonicalJson(norm(a)) === canonicalJson(norm(b))

const isWindow = (start: string, end: string) =>
  start === STAGE_WINDOWS.is.start && end === STAGE_WINDOWS.is.end

type Comparable = Pick<RunResult, 'metrics'> & {
  trades?: readonly Trade[] | null
  blocked?: readonly BlockedSignal[] | null
  equity?: readonly EquityPoint[] | null
}

/** Which parts of `run` differ from `ref` (parts `ref` doesn't store are not compared). */
export function runMismatches(run: Comparable, ref: Comparable): string[] {
  const out: string[] = []
  if (!same(run.metrics, ref.metrics)) out.push('metrics')
  for (const key of ['trades', 'blocked', 'equity'] as const) {
    const a = run[key]
    const b = ref[key]
    if (a && b && !same(a, b)) out.push(key)
  }
  return out
}

/**
 * The revision's price rule on a pre-revision engine: a signal whose stop, target or stop/limit
 * price is not a finite price > 0 gets stop NaN (and no target), which the old engine blocks as
 * 'invalid-stop' at the same point of acceptSignal where the new engine blocks it. Trailing and
 * moveStop need no emulation: once no position can open with a stop <= 0, a candidate <= 0 never
 * tightens a long's stop on either engine.
 */
export function withPriceRule(strategy: Strategy): Strategy {
  const ok = (x: number | undefined) => x !== undefined && Number.isFinite(x) && x > 0
  return {
    ...strategy,
    onBar(ctx) {
      const sig = strategy.onBar(ctx)
      if (sig === null) return null
      const bad =
        !ok(sig.stop) ||
        (sig.target !== undefined && !ok(sig.target)) ||
        (sig.entry !== 'market' && Number.isFinite(sig.price) && !ok(sig.price))
      return bad ? { ...sig, stop: Number.NaN, target: undefined } : sig
    },
  }
}

function exitOrdered(trades: readonly Trade[]): Trade[] {
  return trades.slice().sort((a, b) => a.exitTime - b.exitTime)
}

export function summarizeVariant(
  label: string,
  run: Pick<RunResult, 'trades' | 'blocked' | 'metrics'> & { equity?: EquityPoint[] },
  past: PastRun,
  end: number,
): VariantResult {
  const share = maxSymbolShare(run.metrics)
  const gate = isWindow(past.start, past.end)
    ? stage1Gate(run.metrics, exitOrdered(run.trades), end)
    : null
  const mismatches = runMismatches(run, past)
  return {
    label,
    trades: run.metrics.trades,
    expectancyR: run.metrics.expectancyR,
    profitFactorR: run.metrics.profitFactorR,
    maxSymbolShare: share ? share.share : null,
    maxSymbol: share ? share.symbol : null,
    contention: slotContention(run),
    invalidStop: run.blocked.filter((b) => b.reason === 'invalid-stop').length,
    stage1: gate ? (gate.status === 'pass' ? 'pass' : 'fail') : null,
    stage1Failures: gate ? failures(gate.notes) : [],
    matchesStored: mismatches.length === 0,
    mismatches,
  }
}

/**
 * Can the stored verdict change under the revised engine ('symbol' with the price rule, and each
 * random seed), judging by the base run only?
 */
export function flipAssessment(past: PastRun, variants: readonly VariantResult[]): string {
  if (past.kind !== 'validate' || past.verdict === null) return 'n/a (exploratory run, no verdict)'
  const passing = variants.filter((r) => r.stage1 === 'pass').map((r) => r.label)
  if (passing.length === 0) {
    return `no: 1-is fails under all ${variants.length} reruns`
  }
  const others = past.failedGates.filter((g) => g !== '1-is')
  if (others.length === 0) {
    return `possible: 1-is passes under ${passing.join(', ')} and was the only blocking gate; only a new (registered) validation can tell`
  }
  return `1-is passes under ${passing.join(', ')}, but the run also failed ${others.join(', ')} (not rerun); only a new (registered) validation can tell`
}

const failures = (notes: readonly string[]) =>
  notes.filter((n) => n.startsWith('FAIL: ')).map((n) => n.slice('FAIL: '.length))

function stage1Of(report: ValidationReport): PastRun['stage1'] {
  const gate = report.gates.find((g) => g.id === '1-is')
  if (!gate) return null
  return { status: gate.status === 'pass' ? 'pass' : 'fail', failures: failures(gate.notes) }
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await readFile(file, 'utf8')) as T
}

export async function readPastRun(id: string, dir: string): Promise<PastRun> {
  const validationFile = path.join(dir, 'validation.json')
  if (existsSync(validationFile)) {
    const r = await readJson<ValidationReport>(validationFile)
    const s = r.spec
    const dataHash = r.dataHashes[`${s.exchange}:${r.stage}`]
    if (!dataHash) throw new Error(`${validationFile}: no ${s.exchange}:${r.stage} data hash`)
    return {
      id,
      dir,
      kind: 'validate',
      strategyId: s.strategyId,
      params: s.params,
      exchange: s.exchange,
      symbols: s.symbols,
      start: s.window.start,
      end: s.window.end,
      config: s.config,
      universe: s.universe ? { id: s.universe.id, fileSha256: s.universe.fileSha256 } : null,
      dataHash,
      metrics: r.metrics,
      trades: null,
      blocked: null,
      equity: null,
      verdict: r.verdict,
      failedGates: r.gates.filter((g) => g.status === 'fail').map((g) => g.id),
      stage1: stage1Of(r),
    }
  }
  const resultFile = path.join(dir, 'result.json')
  const r = await readJson<RunResult & { spec: { universe?: { id: string; fileSha256: string } } }>(
    resultFile,
  )
  return {
    id,
    dir,
    kind: 'run',
    strategyId: r.spec.strategyId,
    params: r.spec.params,
    exchange: r.spec.exchange,
    symbols: r.spec.symbols,
    start: r.spec.start,
    end: r.spec.end,
    config: r.spec.config,
    universe: r.spec.universe
      ? { id: r.spec.universe.id, fileSha256: r.spec.universe.fileSha256 }
      : null,
    dataHash: r.dataHash,
    metrics: r.metrics,
    trades: r.trades,
    blocked: r.blocked,
    equity: r.equity,
    verdict: null,
    failedGates: [],
    stage1: null,
  }
}

/** Reload the data exactly as the original run did, and check its hash. */
export async function loadPastRunData(past: PastRun): Promise<LoadedRunData> {
  const base = getStrategy(past.strategyId)
  let loaded: LoadedRunData
  if (past.universe) {
    const u = await readUniverse(past.universe.id)
    if (u.fileSha256 !== past.universe.fileSha256) {
      throw new Error(
        `${past.id}: universe file ${u.file} changed since the run (sha256 ${u.fileSha256.slice(0, 12)} ≠ ${past.universe.fileSha256.slice(0, 12)})`,
      )
    }
    const strategy = withUniverse(base, MembershipIndex.fromDocument(u.doc))
    loaded = await loadUniverseRunData({
      strategy,
      universe: u.doc,
      start: past.start,
      end: past.end,
    })
  } else {
    loaded = await loadRunData({
      strategy: base,
      exchange: past.exchange,
      symbols: past.symbols,
      start: past.start,
      end: past.end,
    })
  }
  if (loaded.dataHash !== past.dataHash) {
    throw new Error(
      `${past.id}: data hash ${loaded.dataHash.slice(0, 12)} ≠ stored ${past.dataHash.slice(0, 12)}; the data changed since the run`,
    )
  }
  return loaded
}

type RunBacktest = typeof runBacktest

export async function measureImpact(
  past: PastRun,
  options: { seeds: number; baseline: RunBacktest | null },
): Promise<RunImpact> {
  const loaded = await loadPastRunData(past)
  const params = past.params
  const opts = (config: EngineConfig) => toRunBacktestOptions(loaded, config, params)
  const summarize = (label: string, run: RunResult) =>
    summarizeVariant(label, run, past, loaded.end)

  const stored = summarizeVariant(
    'stored',
    { trades: past.trades ?? [], blocked: past.blocked ?? [], metrics: past.metrics },
    past,
    loaded.end,
  )
  const symbolRun = runBacktest(opts(withSlotRule(past.config, 'symbol')))
  const symbol = summarize('symbol', symbolRun)
  // A validation stores no trades or blocked list: its stage 1 is the recorded gate, and its
  // contention is not stored (the 'symbol' rerun's is the same when it reproduces the run).
  if (past.trades === null) {
    stored.contention = symbol.contention
    stored.invalidStop = symbol.invalidStop
    stored.stage1 = past.stage1?.status ?? null
    stored.stage1Failures = past.stage1?.failures ?? []
  }
  let baseline: VariantResult | null = null
  let priceRule: RunImpact['priceRule'] = null
  if (options.baseline) {
    baseline = summarize('baseline', options.baseline(opts(past.config)))
    const emulated = options.baseline({
      ...opts(past.config),
      strategy: withPriceRule(loaded.strategy),
    })
    const mismatches = runMismatches(symbolRun, emulated)
    priceRule = { emulatedEqualsSymbol: mismatches.length === 0, mismatches }
  }
  const random: VariantResult[] = []
  for (let seed = 1; seed <= options.seeds; seed++) {
    random.push(
      summarize(`seed ${seed}`, runBacktest(opts(withSlotRule(past.config, 'random', seed)))),
    )
  }
  return {
    id: past.id,
    strategyId: past.strategyId,
    kind: past.kind,
    scope: past.universe
      ? `${past.exchange} ${past.universe.id} ${loaded.symbols.length} listings`
      : `${past.exchange} ${past.symbols.length === 1 ? past.symbols[0] : `${past.symbols.length} symbols`}`,
    symbols: loaded.symbols.length,
    stored,
    symbol,
    baseline,
    priceRule,
    random,
    verdict: past.verdict,
    failedGates: past.failedGates,
    flip: flipAssessment(past, [symbol, ...random]),
  }
}

/** Run rows of the register whose notes point at a results/ directory. */
export async function registerRuns(
  registerPath: string,
): Promise<Array<{ id: string; rel: string }>> {
  const doc = await readRegister(registerPath)
  const out: Array<{ id: string; rel: string }> = []
  for (const row of recordRows(doc.runs)) {
    const rel = /results\/[^\s;|`]+/.exec(row.join(' '))?.[0]
    if (rel) out.push({ id: row[0].trim(), rel: rel.replace(/[.,)]+$/, '') })
  }
  return out
}

const r3 = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(3)}R`
const pct = (x: number | null) => (x === null ? '–' : `${(x * 100).toFixed(1)}%`)
const pf = (x: number) => x.toFixed(2)

function range(values: number[], fmt: (x: number) => string): string {
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  return lo === hi ? fmt(lo) : `${fmt(lo)} … ${fmt(hi)}`
}

const stage1Text = (v: VariantResult) => v.stage1 ?? 'n/a'

/** Reproduction and the price rule: one row per run. */
export function renderReproductionTable(rows: readonly RunImpact[]): string[] {
  const lines = [
    "| Run | Strategy | Scope | Pre-revision engine = stored | 'symbol' = stored | Brackets <= 0 now blocked | 'symbol' = pre-revision + price rule | 'symbol': trades, expectancy, PF(R), 1-is (stored) |",
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const r of rows) {
    const s = r.stored
    const v = r.symbol
    const yesNo = (ok: boolean, mismatches: readonly string[]) =>
      ok ? 'yes' : `no (${mismatches.join(', ')})`
    const newlyBlocked = r.baseline ? String(v.invalidStop - r.baseline.invalidStop) : '?'
    const changed = v.matchesStored
      ? 'unchanged'
      : `${v.trades}, ${r3(v.expectancyR)}, ${pf(v.profitFactorR)}, ${stage1Text(v)} (${s.trades}, ${r3(s.expectancyR)}, ${pf(s.profitFactorR)}, ${s.stage1 ?? 'n/a'})`
    lines.push(
      `| ${r.id} | ${r.strategyId} | ${r.scope} | ${r.baseline ? yesNo(r.baseline.matchesStored, r.baseline.mismatches) : '?'} | ${yesNo(v.matchesStored, v.mismatches)} | ${newlyBlocked} | ${r.priceRule ? yesNo(r.priceRule.emulatedEqualsSymbol, r.priceRule.mismatches) : '?'} | ${changed} |`,
    )
  }
  return lines
}

/** The random slot order against the stored run: one row per run. */
export function renderRandomTable(rows: readonly RunImpact[]): string[] {
  const k = rows[0]?.random.length ?? 0
  const lines = [
    `| Run | Strategy | Slot/notional blocks (share of signals) | Trades: stored → seed 1 [seeds 1–${k}] | Expectancy: stored → seed 1 [range] | PF(R): stored → seed 1 [range] | Top symbol share: stored → seed 1 [range] | 1-is passes | Verdict could flip? |`,
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const r of rows) {
    const s = r.stored
    const one = r.random[0]
    const c = r.symbol.contention
    const shares = r.random.map((x) => x.maxSymbolShare)
    const shareRange = shares.every((x): x is number => x !== null)
      ? range(shares, pct)
      : shares.map(pct).join('/')
    const stage1 =
      one.stage1 === null
        ? 'n/a (not the IS window)'
        : `${r.random.filter((x) => x.stage1 === 'pass').length}/${k} seeds (stored ${s.stage1 ?? '?'})`
    lines.push(
      `| ${r.id} | ${r.strategyId} | ${c.maxConcurrent} + ${c.zeroSize} (${pct(c.share)}) | ${s.trades} → ${one.trades} [${range(
        r.random.map((x) => x.trades),
        String,
      )}] | ${r3(s.expectancyR)} → ${r3(one.expectancyR)} [${range(
        r.random.map((x) => x.expectancyR),
        r3,
      )}] | ${pf(s.profitFactorR)} → ${pf(one.profitFactorR)} [${range(
        r.random.map((x) => x.profitFactorR),
        pf,
      )}] | ${pct(s.maxSymbolShare)} → ${pct(one.maxSymbolShare)} [${shareRange}] | ${stage1} | ${r.flip} |`,
    )
  }
  return lines
}

async function main(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      only: { type: 'string' },
      seeds: { type: 'string', default: '6' },
      'baseline-engine': { type: 'string' },
      json: { type: 'string' },
    },
  })
  const seeds = Number(values.seeds)
  if (!Number.isInteger(seeds) || seeds < 1) throw new Error('--seeds must be an integer ≥ 1')
  const root =
    findRepoRoot(process.cwd()) ?? findRepoRoot(path.dirname(fileURLToPath(import.meta.url)))
  if (!root) throw new Error('Cannot locate the repo root (pnpm-workspace.yaml)')
  let baseline: RunBacktest | null = null
  if (values['baseline-engine']) {
    const file = path.resolve(values['baseline-engine'], 'engine', 'run.js')
    baseline = ((await import(pathToFileURL(file).href)) as { runBacktest: RunBacktest })
      .runBacktest
  }
  const only = values.only ? new Set(values.only.split(',').map((s) => s.trim())) : null
  const runs = (await registerRuns(resolveRegisterPath())).filter((r) => !only || only.has(r.id))
  const rows: RunImpact[] = []
  for (const { id, rel } of runs) {
    const t0 = performance.now()
    const past = await readPastRun(id, path.join(root, rel))
    const impact = await measureImpact(past, { seeds, baseline })
    rows.push(impact)
    console.error(
      `${id} ${past.strategyId}: symbol ${impact.symbol.matchesStored ? 'reproduces' : `DIFFERS (${impact.symbol.mismatches.join(', ')})`}` +
        (impact.baseline
          ? `, pre-revision ${impact.baseline.matchesStored ? 'reproduces' : 'DIFFERS'}`
          : '') +
        (impact.priceRule
          ? `, symbol ${impact.priceRule.emulatedEqualsSymbol ? '=' : 'DIFFERS FROM'} pre-revision + price rule`
          : '') +
        `; ${impact.random.filter((x) => x.matchesStored).length}/${impact.random.length} random seeds reproduce the stored run` +
        `; ${Math.round(performance.now() - t0)} ms`,
    )
  }
  if (values.json) await writeFile(values.json, `${JSON.stringify(rows, null, 2)}\n`)
  console.log([...renderReproductionTable(rows), '', ...renderRandomTable(rows)].join('\n'))
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err: unknown) => {
    console.error(err instanceof Error ? (err.stack ?? err.message) : err)
    process.exitCode = 1
  })
}
