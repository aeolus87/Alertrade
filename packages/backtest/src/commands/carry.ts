/**
 * pnpm backtest carry --id AT-06|AT-07|AT-08 --stage is|oos|sealed [--unseal] [--force] [--placebo-runs n]
 *
 * Validates a pre-registered funding-carry strategy (long spot + short perpetual) on the
 * point-in-time universe. Parameters, mechanics, costs and windows come only from the committed
 * spec docs/research/specs/<id>@binance-top30-pit.json; the run refuses an uncommitted or edited
 * spec unless --force (logged). OOS needs an in-sample pass on file and the sealed window needs
 * an OOS pass plus --unseal, once per parameter set. Every run is appended to REGISTER.md.
 */
import { execFileSync } from 'node:child_process'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { loadCarryInput } from '../carry/data.js'
import {
  DAY_MS,
  NO_MECHANICS,
  type CarryCosts,
  type CarryMechanics,
  type CarryParams,
} from '../carry/simulate.js'
import { validateCarry, type CarryStage, type CarryValidation } from '../carry/validate.js'
import { loadBenchmarks } from '../portfolio/analyse.js'
import { resolveResultsDir, runTimestamp } from '../report/write.js'
import { DEFAULT_COSTS } from '../types.js'
import { UNIVERSE_ID } from '../universe/rules.js'
import { readUniverse } from '../universe/store.js'
import { paramHash } from '../validate/hashes.js'
import { appendToRegister, resolveRegisterPath } from '../validate/register.js'
import { hypothesisRow, today, UNSEALED_MARKER } from '../validate/register-rows.js'
import { assertUnsealAllowed } from '../validate/sealed.js'
import { resolveSpecsDir } from '../validate/specs.js'

const CARRY_IDS = ['AT-06', 'AT-07', 'AT-08']
const USAGE = `Usage: pnpm backtest carry --id ${CARRY_IDS.join('|')} --stage is|oos|sealed [--unseal] [--force]
                           [--placebo-runs <n>] [--out <dir>] [--specs-dir <dir>] [--register <file>]`

export interface CarrySpec {
  id: string
  kind: 'carry'
  registered: string
  family: string
  hypothesis: string
  params: CarryParams
  /** Absent for AT-06 (registered before these existed). */
  mechanics?: CarryMechanics
  /** AT-08 onward: costs ×2, placebo and baselines are gated out of sample too. */
  strictOos?: boolean
  costs: CarryCosts
  initialEquity: number
  windows: { is: [string, string]; oos: [string, string]; sealed: [string, string | null] }
}

const pct = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}%`

function specCommitted(file: string): { ok: boolean; why: string } {
  try {
    const cwd = path.dirname(file)
    const last = execFileSync('git', ['log', '-1', '--format=%h', '--', file], { cwd })
      .toString()
      .trim()
    if (!last) return { ok: false, why: 'spec is not committed' }
    try {
      execFileSync('git', ['diff', '--quiet', 'HEAD', '--', file], { cwd })
    } catch {
      return { ok: false, why: 'spec has uncommitted changes' }
    }
    return { ok: true, why: `spec committed in ${last}` }
  } catch (err) {
    return { ok: false, why: `git check failed: ${(err as Error).message.split('\n')[0]}` }
  }
}

async function latestPass(
  resultsDir: string,
  id: string,
  stage: CarryStage,
  hash: string,
): Promise<string | null> {
  const dir = path.join(resultsDir, id)
  let names: string[]
  try {
    names = (await readdir(dir))
      .filter((n) => n.startsWith(`carry-${stage}-`))
      .sort()
      .reverse()
  } catch {
    return null
  }
  for (const n of names) {
    try {
      const r = JSON.parse(await readFile(path.join(dir, n, 'carry.json'), 'utf8')) as {
        verdict: string
        paramHash: string
      }
      if (r.paramHash === hash && r.verdict.startsWith('PASS')) return path.join(id, n)
    } catch {
      // partial result
    }
  }
  return null
}

export function carryMarkdown(
  spec: CarrySpec,
  v: CarryValidation,
  meta: { window: [string, string]; command: string; notes: string[] },
): string {
  const s = v.summary
  const a = v.analysis.stats
  const L: string[] = []
  L.push(`# ${spec.id} carry validation, ${v.stage} (${meta.window[0]} → ${meta.window[1]})`)
  L.push('')
  L.push(
    `**Verdict: ${v.verdict}**${v.reasons.length ? ` — blocking: ${v.reasons.join('; ')}` : ''}`,
  )
  L.push('')
  L.push(
    `\`${meta.command}\` · params ${JSON.stringify(spec.params)} · mechanics ${JSON.stringify(spec.mechanics ?? NO_MECHANICS)} · costs ${JSON.stringify(spec.costs)}`,
  )
  for (const n of meta.notes) L.push(`- ${n}`)
  L.push('')
  L.push('## Account')
  L.push('')
  L.push(
    '| Annual | Vol | Sharpe | Max DD | Bootstrap p95 DD | Positions | Avg open | Time in market |',
  )
  L.push('| --- | --- | --- | --- | --- | --- | --- | --- |')
  L.push(
    `| ${pct(a.annualReturnPct)} | ${a.annualVolPct.toFixed(1)}% | ${a.sharpe.toFixed(2)} | ${a.maxDrawdownPct.toFixed(1)}% | ${v.analysis.bootstrap.p95.toFixed(1)}% | ${s.positions} | ${s.avgOpen.toFixed(1)} | ${(s.timeInMarket * 100).toFixed(0)}% |`,
  )
  L.push('')
  L.push(
    `Where the money came from ($ on ${spec.initialEquity}): funding ${s.fundingPnl.toFixed(0)}, basis (spot + perp legs) ${s.basisPnl.toFixed(0)}, fees and slippage ${(-s.fees).toFixed(0)}, net ${s.totalNet.toFixed(0)}. Exits: ${Object.entries(
      s.exitReasons,
    )
      .map(([k, n]) => `${k} ${n}`)
      .join(', ')}.`,
  )
  L.push('')
  L.push('## Gates')
  L.push('')
  L.push('| Gate | Status | Threshold | Notes |')
  L.push('| --- | --- | --- | --- |')
  for (const g of v.gates) {
    L.push(`| ${g.id} | ${g.status.toUpperCase()} | ${g.threshold} | ${g.notes.join('<br>')} |`)
  }
  L.push('')
  L.push('## By year')
  L.push('')
  L.push('| Year | Net $ | Entries |')
  L.push('| --- | --- | --- |')
  for (const y of s.byYear) L.push(`| ${y.year} | ${y.net.toFixed(0)} | ${y.positions} |`)
  L.push('')
  L.push('## Listings (best and worst five)')
  L.push('')
  L.push('| Listing | Net $ | Funding $ | Positions |')
  L.push('| --- | --- | --- | --- |')
  const rows =
    s.byListing.length > 10 ? [...s.byListing.slice(0, 5), ...s.byListing.slice(-5)] : s.byListing
  for (const l of rows)
    L.push(`| ${l.key} | ${l.net.toFixed(0)} | ${l.fundingPnl.toFixed(0)} | ${l.positions} |`)
  L.push('')
  return L.join('\n')
}

export async function run(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      id: { type: 'string' },
      stage: { type: 'string' },
      unseal: { type: 'boolean' },
      force: { type: 'boolean' },
      'placebo-runs': { type: 'string' },
      out: { type: 'string' },
      'specs-dir': { type: 'string' },
      register: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help || !values.stage || !values.id) {
    console.log(USAGE)
    return
  }
  const stage = values.stage as CarryStage
  if (!['is', 'oos', 'sealed'].includes(stage)) throw new Error('--stage must be is, oos or sealed')
  const ID = values.id
  if (!CARRY_IDS.includes(ID)) throw new Error(`--id must be one of ${CARRY_IDS.join(', ')}`)
  const specPath = path.join(resolveSpecsDir(values['specs-dir']), `${ID}@${UNIVERSE_ID}.json`)
  const spec = JSON.parse(await readFile(specPath, 'utf8')) as CarrySpec
  if (spec.id !== ID || spec.kind !== 'carry')
    throw new Error(`${specPath} is not the ${ID} carry spec`)
  const mechanics: CarryMechanics = { ...NO_MECHANICS, ...spec.mechanics }
  const strictOos = spec.strictOos === true
  const notes: string[] = []
  const committed = specCommitted(specPath)
  if (!committed.ok) {
    if (!values.force)
      throw new Error(`Refusing: ${committed.why} (${specPath}); pre-register first`)
    notes.push(`FORCED: ${committed.why}`)
  } else notes.push(committed.why)

  const resultsDir = resolveResultsDir(values.out)
  const registerPath = resolveRegisterPath(values.register)
  // AT-06's hash covers its params only (no mechanics existed when it ran).
  const hash = paramHash(
    spec.mechanics
      ? {
          ...spec.params,
          resizeWeekly: spec.mechanics.resizeWeekly,
          liquidationMultiple: spec.mechanics.liquidationMultiple ?? 'none',
          // Only from AT-08 on, so AT-07's hash is unchanged.
          ...(spec.mechanics.resizeTriggerMultiple === undefined
            ? {}
            : { resizeTriggerMultiple: spec.mechanics.resizeTriggerMultiple ?? 'none' }),
          ...(strictOos ? { strictOos: true } : {}),
        }
      : { ...spec.params },
  )
  if (stage !== 'is') {
    const prev = await latestPass(resultsDir, ID, stage === 'oos' ? 'is' : 'oos', hash)
    if (!prev) {
      if (!values.force) {
        throw new Error(
          `Refusing ${stage}: no ${stage === 'oos' ? 'in-sample' : 'OOS'} pass on file for paramHash=${hash}`,
        )
      }
      notes.push(`FORCED: no earlier pass on file`)
    } else notes.push(`earlier pass: results/${prev}`)
  }
  if (stage === 'sealed') {
    await assertUnsealAllowed({
      strategyId: ID,
      paramHash: hash,
      unseal: values.unseal === true,
      registerPath,
      resultsDir,
    })
  }
  const now = new Date()
  const sealedEnd =
    spec.windows.sealed[1] ??
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10)
  const window: [string, string] =
    stage === 'is'
      ? spec.windows.is
      : stage === 'oos'
        ? spec.windows.oos
        : [spec.windows.sealed[0], sealedEnd]

  const universe = await readUniverse(UNIVERSE_ID)
  const loaded = await loadCarryInput({
    universe: universe.doc,
    start: spec.windows.is[0],
    end: window[1],
    warmupDays: Math.ceil(spec.params.lookbackDays * 1.2) + 2,
  })
  const day = (iso: string) => Math.floor(Date.parse(iso) / DAY_MS)
  let isAnnual: number | undefined
  if (stage !== 'is') {
    const isBench = await loadBenchmarks({
      start: spec.windows.is[0],
      end: spec.windows.is[1],
      costs: DEFAULT_COSTS,
      universe: null,
    })
    isAnnual = validateCarry({
      stage: 'is',
      input: loaded.input,
      params: spec.params,
      costs: spec.costs,
      startDay: day(spec.windows.is[0]),
      endDay: day(spec.windows.is[1]),
      initialEquity: spec.initialEquity,
      benchmarks: isBench,
      placeboRuns: 1,
      mechanics,
    }).summary.annualReturnPct
    notes.push(`in-sample annual return measured now: ${pct(isAnnual)}`)
  }
  const benchmarks = await loadBenchmarks({
    start: window[0],
    end: window[1],
    costs: DEFAULT_COSTS,
    universe: universe.doc,
  })
  const runs = values['placebo-runs'] === undefined ? undefined : Number(values['placebo-runs'])
  const v = validateCarry({
    stage,
    input: loaded.input,
    params: spec.params,
    costs: spec.costs,
    startDay: day(window[0]),
    endDay: day(window[1]),
    initialEquity: spec.initialEquity,
    benchmarks,
    isAnnualReturnPct: isAnnual,
    placeboRuns: runs,
    mechanics,
    strictOos,
  })
  notes.push(loaded.dataNote)
  if (loaded.noPerp.length) notes.push(`no perp data: ${loaded.noPerp.join(', ')}`)

  const command = `pnpm backtest carry ${args.join(' ')}`.trim()
  const generatedAt = new Date().toISOString()
  const dir = path.join(resultsDir, ID, `carry-${stage}-${runTimestamp(generatedAt)}`)
  await mkdir(dir, { recursive: true })
  await writeFile(
    path.join(dir, 'carry.json'),
    JSON.stringify(
      { ...v, id: ID, window, paramHash: hash, generatedAt, command, notes, spec },
      null,
      2,
    ) + '\n',
  )
  const md = carryMarkdown(spec, v, { window, command, notes })
  await writeFile(path.join(dir, 'carry.md'), md)

  const rel = path.relative(path.dirname(path.dirname(dir)), dir)
  const blocking = v.reasons.map((r) => r.split(' ')[0])
  const { runIds } = await appendToRegister(registerPath, {
    hypotheses: [
      hypothesisRow({
        id: ID,
        registered: spec.registered,
        specFile: `specs/${ID}@${UNIVERSE_ID}.json (source own-strategies.md#${ID.toLowerCase()})`,
        family: spec.family,
        hypothesis: spec.hypothesis,
        passBars: 'yes: carry gates, in the spec',
        status: `pre-registered ${spec.registered} before any ${ID} run`,
      }),
    ],
    skipExistingHypotheses: true,
    runs: [
      (runId) => [
        runId,
        today(),
        ID,
        `carry-${stage}`,
        `binance ${UNIVERSE_ID} spot+perp 1d ${window[0]} → ${window[1]} ${loaded.dataNote.split(';')[0]}`,
        String(v.summary.positions),
        `n/a (carry ${pct(v.summary.annualReturnPct)}/yr)`,
        'n/a',
        `${v.analysis.stats.maxDrawdownPct.toFixed(1)}%`,
        v.verdict,
        [
          `paramHash=${hash}`,
          stage === 'sealed' ? `${UNSEALED_MARKER} paramHash=${hash}; sealed window viewed` : null,
          blocking.length ? `blocking: ${blocking.join(', ')}` : null,
          `Sharpe ${v.analysis.stats.sharpe.toFixed(2)} vs best benchmark ${v.analysis.bestBenchmarkSharpe.toFixed(2)}`,
          `results/${rel}`,
        ]
          .filter(Boolean)
          .join('; '),
      ],
    ],
  })
  console.log(md)
  console.log(`→ ${dir} · REGISTER ${runIds[0]}`)
}
