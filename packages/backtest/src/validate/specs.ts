/**
 * Stage 0, pre-registration: docs/research/specs/<ID>.json holds the hypothesis, a rules summary,
 * the parameters, basket, timeframe and pass bars, written (and committed) BEFORE validating.
 * `buildSpecDocument` drafts one from the strategy's own documentation; `checkPreRegistration`
 * compares a validation's setup with the file and lists every difference (never blocking: a
 * mismatch is reported in the verdict notes and the register row).
 *
 * The same strategy on a point-in-time universe keeps its id (so REGISTER's trial count keeps
 * accumulating on it) and gets its own spec file, docs/research/specs/<ID>@<universe>.json, which
 * pins the universe rule, its input data hash and the members of every IS / OOS quarter.
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { findRepoRoot } from '../data/store.js'
import { isDocumented } from '../strategies/doc.js'
import type { EngineConfig, Exchange, Interval, Params, Strategy } from '../types.js'
import {
  CROSS_FEED,
  IS_START,
  MC_MAX_DRAWDOWN_PCT,
  OOS,
  OOS_START,
  PLACEBO,
  ROBUSTNESS,
  SEALED_START,
  STAGE1,
} from './constants.js'
import { canonicalJson, paramHash } from './hashes.js'
import type { LoadedUniverse } from '../universe/store.js'
import { membershipByQuarter } from '../universe/summary.js'

/** The point-in-time universe a spec is registered on (see universe/rules.ts). */
export interface PointInTimeUniverseSpec {
  id: string
  rule: Record<string, unknown>
  exclusions: Record<string, readonly string[]>
  /** Universe file, relative to the repo root. */
  file: string
  builtAt: string
  /** dataHash over every candidate's 1d series the universe was built from. */
  inputsDataHash: string
  /** Members per quarter of the IS and OOS windows: { '2019-Q1': 'BTCUSDT ETHUSDT …' }. */
  membership: Record<string, string>
  /** Plain-language facts about the universe (counts), written before any strategy ran on it. */
  facts: string[]
}

/** The quarters a universe spec pins: those overlapping the IS and OOS windows. */
export const SPEC_UNIVERSE_WINDOW = {
  start: Date.parse(`${IS_START}T00:00:00Z`),
  end: Date.parse(`${SEALED_START}T00:00:00Z`),
} as const

/** Members per quarter of the IS and OOS windows, in the spec's format. */
export function specMembership(universe: LoadedUniverse): Record<string, string> {
  return membershipByQuarter(universe.doc, SPEC_UNIVERSE_WINDOW.start, SPEC_UNIVERSE_WINDOW.end)
}

/** `universe` as a spec section; `file` is made relative to the repo root when inside it. */
export function pointInTimeSpec(
  universe: LoadedUniverse,
  facts: string[],
): PointInTimeUniverseSpec {
  const { doc } = universe
  const root = findRepoRoot(path.dirname(universe.file))
  return {
    id: doc.id,
    rule: { ...doc.rule },
    exclusions: Object.fromEntries(
      Object.entries(doc.exclusions).map(([k, v]) => [k, [...(v as readonly string[])]]),
    ),
    file:
      root && universe.file.startsWith(`${root}${path.sep}`)
        ? path.relative(root, universe.file)
        : universe.file,
    builtAt: doc.builtAt,
    inputsDataHash: doc.inputs.dataHash,
    membership: specMembership(universe),
    facts,
  }
}

export interface SpecDocument {
  id: string
  name: string
  registered: string
  status: string
  source: string | null
  family: string | null
  hypothesis: string
  rules: string
  implementationNotes: string[]
  params: Params
  paramHash: string
  /** Parameters whose default is our interpretation, not the source's number. */
  interpretedParams: string[]
  universe: {
    exchange: Exchange
    basket: string | null
    symbols: string[]
    pointInTime?: PointInTimeUniverseSpec
  }
  timeframe: { interval: Interval; htf: Interval[] }
  engine: EngineConfig
  splits: { inSample: string; outOfSample: string; sealed: string }
  passBars: Record<string, unknown>
  priorRuns: string[]
  caveats: string[]
}

/** The plan's default pass bars (BACKTEST-PLAN §3), as written into every spec. */
export function defaultPassBars(): Record<string, unknown> {
  return {
    stage1: {
      minTrades: STAGE1.minTrades,
      minExpectancyR: STAGE1.minExpectancyR,
      minProfitFactorR: STAGE1.minProfitFactorR,
      minPositiveYears: `${STAGE1.minPositiveYears} of ${STAGE1.isYears.length} (${STAGE1.isYears.join(', ')})`,
      maxSymbolProfitShare: STAGE1.maxSymbolProfitShare,
    },
    robustness: {
      perturbation: `±${ROBUSTNESS.perturbation * 100}% per numeric parameter, one at a time`,
      minNeighbourRatio: ROBUSTNESS.minNeighbourRatio,
      costMultiplier: ROBUSTNESS.costMultiplier,
      costsX2: 'expectancy > 0',
      monteCarloRuns: ROBUSTNESS.monteCarloRuns,
      monteCarloP95MaxDrawdownPct: `< ${MC_MAX_DRAWDOWN_PCT}`,
    },
    placebo: {
      runs: PLACEBO.runs,
      beat: `expectancy > p${PLACEBO.percentile} of placebo expectancy`,
      tradeTolerance: PLACEBO.tradeTolerance,
    },
    oos: {
      expectancyR: `> ${OOS.minExpectancyR}`,
      minRatioToIs: OOS.minRatioToIs,
      minProfitFactorR: OOS.minProfitFactorR,
    },
    crossFeed: { sameSign: true, maxRatio: CROSS_FEED.maxRatio },
    deflatedSharpe: 'informational until the portfolio stage (stage 7)',
  }
}

export function buildSpecDocument(options: {
  strategy: Strategy
  hypothesis: string
  registered: string
  exchange: Exchange
  basket: string | null
  symbols: string[]
  engine: EngineConfig
  params?: Params
  priorRuns?: string[]
  caveats?: string[]
  /** Register the spec on a point-in-time universe instead of a fixed symbol list. */
  pointInTime?: PointInTimeUniverseSpec
}): SpecDocument {
  const s = options.strategy
  const params = { ...s.defaultParams, ...(options.params ?? {}) }
  const doc = isDocumented(s) ? s : null
  return {
    id: s.id,
    name: s.name,
    registered: options.registered,
    status: 'pre-registered (stage 0); commit this file before validating',
    source: s.source ? `docs/research/${s.source}` : null,
    family: s.family ?? null,
    hypothesis: options.hypothesis,
    rules: doc?.description ?? s.name,
    implementationNotes: doc ? [...doc.notes] : [],
    params,
    paramHash: paramHash(params),
    interpretedParams: doc
      ? Object.keys(doc.paramDocs).filter((k) => doc.paramDocs[k].interpretation)
      : [],
    universe: options.pointInTime
      ? {
          exchange: options.exchange,
          basket: options.pointInTime.id,
          symbols: [],
          pointInTime: options.pointInTime,
        }
      : { exchange: options.exchange, basket: options.basket, symbols: options.symbols },
    timeframe: { interval: s.interval, htf: s.htfIntervals ?? [] },
    engine: options.engine,
    splits: {
      inSample: `${IS_START} → ${OOS_START} (exclusive); earlier bars only as indicator warm-up`,
      outOfSample: `${OOS_START} → ${SEALED_START} (exclusive)`,
      sealed: `${SEALED_START} → last closed bar, opened once`,
    },
    passBars: defaultPassBars(),
    priorRuns: options.priorRuns ?? [],
    caveats: options.caveats ?? [],
  }
}

/** Explicit dir > <repo root>/docs/research/specs. */
export function resolveSpecsDir(explicit?: string): string {
  if (explicit) return path.resolve(explicit)
  const root =
    findRepoRoot(process.cwd()) ?? findRepoRoot(path.dirname(fileURLToPath(import.meta.url)))
  if (!root)
    throw new Error('Cannot locate the repo root (pnpm-workspace.yaml); pass --specs-dir <dir>')
  return path.join(root, 'docs', 'research', 'specs')
}

/** '<ID>.json', or '<ID>@<universe>.json' for a point-in-time universe. */
export function specFileName(strategyId: string, universe?: string | null): string {
  return universe ? `${strategyId}@${universe}.json` : `${strategyId}.json`
}

/** What a validation on a universe compares with the spec's `universe.pointInTime`. */
export interface UniverseIdentity {
  id: string
  inputsDataHash: string
  /** Members per quarter, same format as PointInTimeUniverseSpec.membership. */
  membership: Record<string, string>
}

export interface PreRegistrationCheck {
  specPath: string | null
  found: boolean
  matches: boolean
  differences: string[]
  spec: SpecDocument | null
}

export async function checkPreRegistration(options: {
  specsDir: string
  strategyId: string
  params: Params
  exchange: Exchange
  symbols: readonly string[]
  interval: Interval
  engine: EngineConfig
  universe?: UniverseIdentity | null
}): Promise<PreRegistrationCheck> {
  const universe = options.universe ?? null
  const specPath = path.join(options.specsDir, specFileName(options.strategyId, universe?.id))
  let spec: SpecDocument
  try {
    spec = JSON.parse(await readFile(specPath, 'utf8')) as SpecDocument
  } catch (err) {
    const missing = (err as NodeJS.ErrnoException).code === 'ENOENT'
    return {
      specPath: missing ? null : specPath,
      found: false,
      matches: false,
      differences: [
        missing
          ? `no pre-registered spec at ${specPath}`
          : `unreadable spec ${specPath}: ${String(err)}`,
      ],
      spec: null,
    }
  }
  const differences: string[] = []
  const keys = new Set([...Object.keys(spec.params ?? {}), ...Object.keys(options.params)])
  for (const key of [...keys].sort()) {
    const a = spec.params?.[key]
    const b = options.params[key]
    if (a !== b) differences.push(`param ${key}: spec ${String(a)} vs run ${String(b)}`)
  }
  if (spec.timeframe?.interval !== options.interval) {
    differences.push(
      `interval: spec ${String(spec.timeframe?.interval)} vs run ${options.interval}`,
    )
  }
  if (spec.universe?.exchange !== options.exchange) {
    differences.push(`exchange: spec ${String(spec.universe?.exchange)} vs run ${options.exchange}`)
  }
  const pit = spec.universe?.pointInTime
  if (universe) {
    if (!pit || pit.id !== universe.id) {
      differences.push(
        `universe: spec ${pit?.id ?? spec.universe?.basket ?? '(none)'} vs run ${universe.id}`,
      )
    } else {
      if (pit.inputsDataHash !== universe.inputsDataHash) {
        differences.push(
          `universe input data: spec ${pit.inputsDataHash.slice(0, 12)} vs run ${universe.inputsDataHash.slice(0, 12)}`,
        )
      }
      const specQuarters = pit.membership ?? {}
      for (const quarter of [
        ...new Set([...Object.keys(specQuarters), ...Object.keys(universe.membership)]),
      ].sort()) {
        const registered = specQuarters[quarter]
        const now = universe.membership[quarter]
        if (registered === undefined)
          differences.push(`universe quarter ${quarter} is not in the spec`)
        else if (now === undefined)
          differences.push(
            `universe quarter ${quarter} of the spec is missing from the run's universe`,
          )
        else if (now !== registered)
          differences.push(`universe members of ${quarter} differ from the spec`)
      }
    }
  } else {
    if (pit) differences.push(`spec is registered on universe ${pit.id}, the run on fixed symbols`)
    const specSymbols = (spec.universe?.symbols ?? []).slice().sort().join(',')
    if (specSymbols !== options.symbols.slice().sort().join(',')) {
      differences.push(
        `symbols: spec ${specSymbols || '(none)'} vs run ${options.symbols.slice().sort().join(',')}`,
      )
    }
  }
  if (spec.engine && canonicalJson(spec.engine) !== canonicalJson(options.engine)) {
    differences.push('engine config (costs/risk) differs from the spec')
  }
  if (canonicalJson(spec.passBars ?? null) !== canonicalJson(defaultPassBars())) {
    differences.push(
      "pass bars in the spec differ from the plan's defaults; the plan's defaults were applied",
    )
  }
  return { specPath, found: true, matches: differences.length === 0, differences, spec }
}

/** The pre-registered spec for `strategyId` (on `universe`), or null when there is none (or it is unreadable). */
export async function readSpecDocument(
  specsDir: string,
  strategyId: string,
  universe?: string | null,
): Promise<SpecDocument | null> {
  try {
    return JSON.parse(
      await readFile(path.join(specsDir, specFileName(strategyId, universe)), 'utf8'),
    ) as SpecDocument
  } catch {
    return null
  }
}
