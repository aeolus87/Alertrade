/**
 * One validation of one strategy at one stage (BACKTEST-PLAN §3), producing a ValidationReport.
 *
 *  is      stage 1 IS backtest, ruin, stage 2 robustness (neighbourhood, costs ×2, direction
 *          ablation, Monte Carlo, slot-order sensitivity (info)), stage 3 placebo, stage 5
 *          cross-feed, DSR (info)
 *  oos     needs an IS pass with the same configHash in the results (or --force, logged):
 *          stage 4 OOS backtest, ruin, slot-order sensitivity (info), cross-feed on the OOS
 *          window, DSR (info)
 *  sealed  needs --unseal, a first unseal of (strategy id, paramHash), and an OOS pass (or
 *          --force): the sealed-holdout backtest with the OOS bars, ruin, slot-order
 *          sensitivity (info), DSR (info)
 *
 * Earlier data is only ever indicator warm-up (runner/load). Nothing here writes files: the
 * validate command writes the outputs and the REGISTER.md row.
 *
 * On a point-in-time universe (`universe`), the symbols are every listing that is a member in the
 * stage window (runner/load-universe), and every backtest — the main run, neighbours, costs ×2,
 * direction ablation, placebo and cross-feed — runs the strategy wrapped by `withUniverse`, so new
 * entries need membership at the signal bar while open positions are always managed.
 */
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { runBacktest } from '../engine/run.js'
import { resolveSlotRule } from '../engine/slot-order.js'
import { analyseRun, loadBenchmarks, type Benchmark } from '../portfolio/analyse.js'
import { detectRuin } from '../report/ruin.js'
import { findRepoRoot } from '../data/store.js'
import { loadRunData, toRunBacktestOptions, type LoadedRunData } from '../runner/load.js'
import { loadUniverseRunData, type LoadedUniverseRunData } from '../runner/load-universe.js'
import { MembershipIndex, withUniverse, type Membership } from '../universe/gate.js'
import { isLaterSegment } from '../universe/segments.js'
import type { LoadedUniverse } from '../universe/store.js'
import { windowStats } from '../universe/summary.js'
import {
  DEFAULT_COSTS,
  DEFAULT_RISK,
  INTERVAL_MS,
  type EngineConfig,
  type Exchange,
  type GateResult,
  type Interval,
  type Params,
  type PlaceboSummary,
  type Strategy,
  type Trade,
  type ValidationReport,
  type ValidationStage,
  type ValidationUniverse,
} from '../types.js'
import { MC_MAX_DRAWDOWN_PCT, PLACEBO, ROBUSTNESS, STAGE_WINDOWS, VERDICTS } from './constants.js'
import { runCrossFeed } from './cross-feed.js'
import { deflatedSharpeOfTrades, sharpeOf } from './dsr.js'
import {
  computeVerdict,
  costsGate,
  crossFeedGate,
  directionGate,
  dsrGate,
  monteCarloGate,
  equityBootstrapGate,
  baselinesGate,
  neighbourhoodGate,
  oosGate,
  placeboGate,
  ruinGate,
  slotOrderGate,
  stage1Gate,
  type NeighbourRow,
} from './gates.js'
import { configHash, paramHash } from './hashes.js'
import { monteCarloReshuffle } from './monte-carlo.js'
import { perturbationPlan, runNeighbours } from './perturb.js'
import {
  calibrateProbability,
  derivePlaceboMatch,
  describeMatch,
  initialProbability,
  placeboJobs,
} from './placebo.js'
import { createPlaceboRunner, packCandles } from './placebo-pool.js'
import { readRegister, runRowsFor } from './register.js'
import { assertUnsealAllowed } from './sealed.js'
import {
  runSlotSeeds,
  sensitivitySeeds,
  slotSkipReason,
  summarizeSlotRun,
  type SlotSeedRun,
} from './slot-sensitivity.js'
import { checkPreRegistration, specMembership } from './specs.js'
import { percentileRank, summarize } from './stats.js'
import { onlySide, scaleCosts } from './wrappers.js'

export class ValidationRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ValidationRefusedError'
  }
}

export interface ValidateOptions {
  strategy: Strategy
  overrides: Params
  exchange: Exchange
  symbols: string[]
  basket: string | null
  stage: ValidationStage
  placeboRuns: number
  placeboSeed: number
  mcRuns: number
  /** Worker threads for the placebo (0 = in-process). */
  workers: number
  unseal: boolean
  force: boolean
  /** Results root (results/), searched for earlier stage passes. */
  resultsDir: string
  registerPath: string
  specsDir: string
  dataDir?: string
  /** Defaults to the engine defaults (1% risk, 0.1% fees). */
  config?: EngineConfig
  /** Clock for the sealed window's end (default Date.now()). */
  now?: number
  command?: string | null
  log?: (line: string) => void
  /**
   * Point-in-time universe: symbols are its members in the stage window (`symbols` is ignored)
   * and entries are gated by membership. Exchange must be the universe's (binance).
   */
  universe?: LoadedUniverse | null
}

/** Stage window; the sealed window ends at the open of the still-forming bar (exclusive). */
export function stageWindow(
  stage: ValidationStage,
  interval: Interval,
  now: number = Date.now(),
): { start: string; end: string } {
  const w = STAGE_WINDOWS[stage]
  if (w.end !== null) return { start: w.start, end: w.end }
  const ms = INTERVAL_MS[interval]
  const end = Math.floor(now / ms) * ms
  const iso = new Date(end).toISOString()
  return { start: w.start, end: end % 86_400_000 === 0 ? iso.slice(0, 10) : `${iso.slice(0, 19)}Z` }
}

/** Latest earlier validation of `stage` with this configHash and a PASS verdict, if any. */
export async function findStagePass(
  resultsDir: string,
  strategyId: string,
  stage: ValidationStage,
  hash: string,
): Promise<{ dir: string; report: ValidationReport } | null> {
  const dir = path.join(resultsDir, strategyId)
  const names = (await readdir(dir).catch(() => [] as string[]))
    .filter((n) => n.startsWith(`validate-${stage}-`))
    .sort()
    .reverse()
  for (const name of names) {
    try {
      const report = JSON.parse(
        await readFile(path.join(dir, name, 'validation.json'), 'utf8'),
      ) as ValidationReport
      if (report.spec?.configHash === hash && report.verdict === VERDICTS[stage])
        return { dir: path.join(dir, name), report }
    } catch {
      // unreadable report: not a pass
    }
  }
  return null
}

function ordered(trades: readonly Trade[]): Trade[] {
  return trades.slice().sort((a, b) => a.exitTime - b.exitTime)
}

/** Bars in the window, or only those at whose close the symbol is a universe member. */
function barsInWindow(loaded: LoadedRunData, membership: Membership | null = null): number {
  let n = 0
  const ms = INTERVAL_MS[loaded.strategy.interval]
  for (const symbol of loaded.symbols) {
    const candles = loaded.data[symbol]
    if (membership === null) {
      n += candles.length - loaded.warmup[symbol]
      continue
    }
    for (let i = loaded.warmup[symbol]; i < candles.length; i++)
      if (membership.isMember(symbol, candles[i].openTime + ms)) n++
  }
  return n
}

function repoRelative(file: string): string {
  const root = findRepoRoot(path.dirname(file))
  return root && file.startsWith(`${root}${path.sep}`) ? path.relative(root, file) : file
}

function describeUniverse(
  universe: LoadedUniverse,
  loaded: LoadedUniverseRunData,
): ValidationUniverse {
  const { doc } = universe
  const stats = windowStats(doc, loaded.start, loaded.end)
  return {
    id: doc.id,
    file: repoRelative(universe.file),
    fileSha256: universe.fileSha256,
    builtAt: doc.builtAt,
    inputsDataHash: doc.inputs.dataHash,
    rule: { ...doc.rule },
    exclusions: Object.fromEntries(
      Object.entries(doc.exclusions).map(([k, v]) => [k, [...(v as readonly string[])]]),
    ),
    quarters: doc.quarters
      .filter((q) => q.startMs < loaded.end && q.endMs > loaded.start)
      .map((q) => ({ label: q.label, eligible: q.eligible, members: q.members.length })),
    listings: stats.distinctListings,
    distinctSymbols: stats.distinctSymbols,
    endedInWindow: loaded.endedInWindow.map((e) => ({
      key: e.key,
      lastBar: new Date(e.lastBar).toISOString().slice(0, 10),
    })),
    gate:
      'new entries only while the listing is a member at the signal bar close (= when the order can first fill); ' +
      'open positions are always managed and exited; the placebo and cross-feed runs are gated the same way; ' +
      'a listing whose data ends (delisting, or a halt > 3 days) keeps any open position at its last close until the run ends',
  }
}

export async function runValidation(o: ValidateOptions): Promise<ValidationReport> {
  const startedAt = new Date().toISOString()
  const clock0 = performance.now()
  const log = o.log ?? (() => {})
  const timings: Record<string, number> = {}
  const timed = async <T>(label: string, fn: () => T | Promise<T>): Promise<T> => {
    const t = performance.now()
    try {
      return await fn()
    } finally {
      timings[label] = Math.round(performance.now() - t)
    }
  }
  const { stage } = o
  const universe = o.universe ?? null
  if (universe && o.exchange !== universe.doc.rule.exchange) {
    throw new Error(
      `Universe ${universe.doc.id} is defined on ${universe.doc.rule.exchange}, not ${o.exchange}`,
    )
  }
  const membership = universe ? MembershipIndex.fromDocument(universe.doc) : null
  // Same id, params and manage(): only new entries are gated.
  const strategy = membership ? withUniverse(o.strategy, membership) : o.strategy
  const load = (start: string, end: string): Promise<LoadedRunData | LoadedUniverseRunData> =>
    universe
      ? loadUniverseRunData({ strategy, universe: universe.doc, start, end, dataDir: o.dataDir })
      : loadRunData({
          strategy,
          exchange: o.exchange,
          symbols: o.symbols,
          start,
          end,
          dataDir: o.dataDir,
        })
  const config: EngineConfig = o.config ?? {
    costs: { ...DEFAULT_COSTS },
    risk: { ...DEFAULT_RISK },
  }
  const params: Params = { ...strategy.defaultParams, ...o.overrides }
  const pHash = paramHash(params)
  const cHash = configHash({
    strategyId: strategy.id,
    params,
    exchange: o.exchange,
    symbols: o.symbols,
    interval: strategy.interval,
    config,
    universe: universe?.doc.id ?? null,
  })
  const window = stageWindow(stage, strategy.interval, o.now)
  const notes: string[] = []
  const gates: GateResult[] = []
  const dataHashes: Record<string, string> = {}
  let forced = false

  // --- Preconditions -------------------------------------------------------------
  let isExpectancy: number | null = null
  if (stage === 'oos' || stage === 'sealed') {
    const isPass = await findStagePass(o.resultsDir, strategy.id, 'is', cHash)
    if (isPass) isExpectancy = isPass.report.metrics.expectancyR
    const needed: ValidationStage = stage === 'oos' ? 'is' : 'oos'
    const pass =
      needed === 'is' ? isPass : await findStagePass(o.resultsDir, strategy.id, 'oos', cHash)
    if (pass) notes.push(`precondition: ${needed.toUpperCase()} pass found in ${pass.dir}`)
    else if (!o.force) {
      throw new ValidationRefusedError(
        `Refusing --stage ${stage}: no ${needed.toUpperCase()} validation pass for ${strategy.id} configHash=${cHash} in ${path.join(o.resultsDir, strategy.id)}.\n` +
          `Run --stage ${needed} first (same params, symbols, exchange and costs), or pass --force to run anyway (the run is logged as FORCED).`,
      )
    } else {
      forced = true
      notes.push(
        `FORCED: no ${needed.toUpperCase()} pass for configHash=${cHash}; run anyway with --force`,
      )
      log(
        `WARNING: --force: no ${needed.toUpperCase()} pass for configHash ${cHash}; this run is logged as FORCED`,
      )
    }
  }
  if (stage === 'sealed') {
    const prior = await assertUnsealAllowed({
      strategyId: strategy.id,
      paramHash: pHash,
      unseal: o.unseal,
      registerPath: o.registerPath,
      resultsDir: o.resultsDir,
    })
    for (const v of prior.viewed)
      notes.push(
        `the sealed window was already viewed with these parameters before the guard existed: ${v}`,
      )
    notes.push(
      `UNSEALED: one-shot sealed-holdout run for paramHash=${pHash}; no re-run or re-tuning afterwards`,
    )
  }

  const prereg = await checkPreRegistration({
    specsDir: o.specsDir,
    strategyId: strategy.id,
    params,
    exchange: o.exchange,
    symbols: o.symbols,
    interval: strategy.interval,
    engine: config,
    universe: universe
      ? {
          id: universe.doc.id,
          inputsDataHash: universe.doc.inputs.dataHash,
          membership: specMembership(universe),
        }
      : null,
  })
  if (!prereg.found) notes.push(`NOT PRE-REGISTERED (stage 0): ${prereg.differences.join('; ')}`)
  else if (!prereg.matches)
    notes.push(
      `differs from the pre-registered spec ${prereg.specPath}: ${prereg.differences.join('; ')}`,
    )

  // --- Stage backtest ----------------------------------------------------------------
  log(
    `${strategy.id} ${stage}: loading ${o.exchange} ${universe ? `universe ${universe.doc.id}` : `${o.symbols.length} symbol(s)`} ${strategy.interval} ${window.start} → ${window.end}`,
  )
  const loaded = await timed('load', () => load(window.start, window.end))
  let universeInfo: ValidationUniverse | null = null
  if (universe) {
    universeInfo = describeUniverse(universe, loaded as LoadedUniverseRunData)
    notes.push(
      `universe ${universeInfo.id}: ${loaded.symbols.length} listings (${universeInfo.distinctSymbols} tickers) were members in the window; ` +
        `${universeInfo.quarters.length} quarters, ${universeInfo.quarters.map((q) => q.members).join('/')} members; ` +
        `built ${universeInfo.builtAt} from data ${universeInfo.inputsDataHash.slice(0, 12)} (${universeInfo.file}, sha256 ${universeInfo.fileSha256.slice(0, 12)})`,
    )
    if (universeInfo.endedInWindow.length) {
      notes.push(
        `listings whose data ends inside the window (delisted or halted > 3 days; an open position stays at the last close until the run ends): ` +
          universeInfo.endedInWindow.map((e) => `${e.key} ${e.lastBar}`).join(', '),
      )
    }
    log(`${strategy.id} ${stage}: ${loaded.symbols.length} listings loaded`)
  }
  dataHashes[`${o.exchange}:${stage}`] = loaded.dataHash
  const skipped = loaded.skipped.map((s) => ({
    exchange: o.exchange,
    symbol: s.symbol,
    reason: s.reason,
  }))
  const base = await timed('baseRun', () =>
    runBacktest(toRunBacktestOptions(loaded, config, params)),
  )
  const trades = ordered(base.trades)
  const rs = trades.map((t) => t.rMultiple)
  const ruin = detectRuin(base.equity, config.risk.initialEquity, config.risk.riskPct)
  log(
    `${strategy.id} ${stage}: ${base.metrics.trades} trades, expectancy ${base.metrics.expectancyR.toFixed(3)}R`,
  )

  // Slot-order sensitivity (info): the base run with other slot seeds, when slots were contended.
  const slotBase = summarizeSlotRun(base)
  const slotSkip = slotSkipReason(loaded.symbols.length, slotBase.contention)
  let slotRuns: SlotSeedRun[] | null = null
  if (slotSkip === null) {
    slotRuns = await timed('slotOrder', () =>
      runSlotSeeds(toRunBacktestOptions(loaded, config, params), sensitivitySeeds(config)),
    )
  }
  const slotGate = slotOrderGate({
    symbols: loaded.symbols.length,
    rule: resolveSlotRule(config.risk),
    base: slotBase,
    runs: slotRuns,
    skipReason: slotSkip,
  })

  let neighboursRun = 0
  const trialSharpes = [sharpeOf(rs)]
  let monteCarlo: ValidationReport['monteCarlo'] = null
  let placebo: PlaceboSummary | null = null

  if (stage === 'is') {
    gates.push(stage1Gate(base.metrics, trades, loaded.end))
    gates.push(ruinGate(ruin))

    // Robustness: ±20% neighbours.
    const plan = perturbationPlan(params)
    const outcomes = await timed('neighbours', () =>
      runNeighbours(params, plan, (p) => {
        const r = runBacktest(toRunBacktestOptions(loaded, config, p))
        return {
          trades: r.metrics.trades,
          expectancyR: r.metrics.expectancyR,
          sharpe: sharpeOf(r.trades.map((t) => t.rMultiple)),
        }
      }),
    )
    const rows: NeighbourRow[] = outcomes.map((x) => ({
      key: x.neighbour.key,
      direction: x.neighbour.direction,
      base: x.neighbour.base,
      value: x.neighbour.value,
      integer: x.neighbour.integer,
      ...(x.result ? { trades: x.result.trades, expectancyR: x.result.expectancyR } : {}),
      ...(x.error !== undefined ? { error: x.error } : {}),
    }))
    for (const x of outcomes) if (x.result) trialSharpes.push(x.result.sharpe)
    neighboursRun = outcomes.filter((x) => x.result).length
    gates.push(neighbourhoodGate(base.metrics.expectancyR, rows, plan.skipped))
    log(`${strategy.id} is: ${neighboursRun} neighbours in ${timings.neighbours} ms`)

    // Costs ×2.
    const costly = await timed('costsX2', () =>
      runBacktest(
        toRunBacktestOptions(loaded, scaleCosts(config, ROBUSTNESS.costMultiplier), params),
      ),
    )
    gates.push(costsGate(costly.metrics))

    // Direction ablation.
    const sideRun = (side: 'long' | 'short') =>
      strategy.sides.includes(side)
        ? runBacktest({
            ...toRunBacktestOptions(loaded, config, params),
            strategy: onlySide(strategy, side),
          }).metrics
        : null
    const [longOnly, shortOnly] = await timed(
      'direction',
      () => [sideRun('long'), sideRun('short')] as const,
    )
    gates.push(directionGate(strategy.sides, longOnly, shortOnly))

    // Monte Carlo reshuffle.
    monteCarlo = await timed('monteCarlo', () =>
      monteCarloReshuffle(trades, {
        runs: o.mcRuns,
        seed: ROBUSTNESS.monteCarloSeed,
        initialEquity: config.risk.initialEquity,
        thresholdPct: MC_MAX_DRAWDOWN_PCT,
      }),
    )
    gates.push(monteCarloGate(monteCarlo, config.risk.riskPct, base.metrics.maxDrawdownPct))
    gates.push(slotGate)

    // Placebo.
    const match = derivePlaceboMatch(base.trades, loaded.data, strategy.interval, strategy.sides)
    if (match === null || o.placeboRuns <= 0) {
      gates.push(
        placeboGate(
          null,
          match === null
            ? 'the strategy made no trades to match'
            : 'placebo disabled (--placebo-runs 0)',
        ),
      )
    } else {
      const runner = await createPlaceboRunner(
        {
          shape: match.shape,
          interval: strategy.interval,
          config,
          start: loaded.start,
          end: loaded.end,
          packed: packCandles(loaded.data),
          ...(membership ? { universe: membership.intervals } : {}),
        },
        o.workers,
      )
      try {
        log(`${strategy.id} is: placebo calibration (${runner.workers || 'in-process'} worker(s))`)
        const calibration = await timed('placeboCalibration', () =>
          calibrateProbability(
            runner,
            match.targetTrades,
            initialProbability(
              match.targetTrades,
              barsInWindow(loaded, membership),
              match.shape.timeStopBars,
            ),
            {
              seeds: Array.from(
                { length: PLACEBO.calibrationSeeds },
                (_, i) => PLACEBO.calibrationSeedBase + o.placeboSeed + i,
              ),
              tolerance: PLACEBO.calibrationTolerance,
              maxIterations: PLACEBO.calibrationMaxIterations,
            },
          ),
        )
        log(
          `${strategy.id} is: ${o.placeboRuns} placebo runs at p=${calibration.probability.toPrecision(4)}`,
        )
        const runs = await timed('placeboRuns', () =>
          runner.run(placeboJobs(o.placeboRuns, o.placeboSeed, calibration.probability)),
        )
        const target = match.targetTrades
        const exps = runs.map((r) => r.expectancyR)
        placebo = {
          runs: runs.length,
          seeds: [o.placeboSeed, o.placeboSeed + runs.length - 1],
          workers: runner.workers,
          match: describeMatch(match, calibration, {
            universe: universe
              ? `${o.exchange} universe ${universe.doc.id} (${loaded.symbols.length} listings; placebo entries gated by the same quarterly membership) ${strategy.interval}`
              : `${o.exchange} ${loaded.symbols.join(',')} ${strategy.interval}`,
            window: `${window.start} → ${window.end}`,
            costs: `taker ${config.costs.takerFeePct}% / maker ${config.costs.makerFeePct}%, slippage ${config.costs.slippageBps} bps, stop slippage ${config.costs.stopSlippageBps} bps`,
            runs,
          }),
          calibration: calibration.iterations,
          expectancyR: summarize(exps),
          trades: summarize(runs.map((r) => r.trades)),
          medianBarsHeld: summarize(runs.map((r) => r.medianBarsHeld)),
          longShare: summarize(runs.map((r) => r.longShare)),
          withinTradeTolerance:
            runs.filter((r) => Math.abs(r.trades - target) <= PLACEBO.tradeTolerance * target)
              .length / Math.max(1, runs.length),
          strategyExpectancyR: base.metrics.expectancyR,
          percentileRank: percentileRank(base.metrics.expectancyR, exps),
          durationMs: (timings.placeboCalibration ?? 0) + (timings.placeboRuns ?? 0),
          msPerRun: runs.length ? (timings.placeboRuns ?? 0) / runs.length : 0,
        }
        gates.push(placeboGate(placebo))
        log(
          `${strategy.id} is: placebo done in ${timings.placeboRuns} ms (${placebo.msPerRun.toFixed(1)} ms/run wall)`,
        )
      } finally {
        await runner.close()
      }
    }
  } else {
    if (isExpectancy === null) {
      // Forced without an IS pass on file: measure the IS expectancy now for the ratio bar.
      const isWindow = stageWindow('is', strategy.interval)
      const isRun = await timed('isReference', async () => {
        const isLoaded = await load(isWindow.start, isWindow.end)
        dataHashes[`${o.exchange}:is-reference`] = isLoaded.dataHash
        return runBacktest(toRunBacktestOptions(isLoaded, config, params))
      })
      isExpectancy = isRun.metrics.expectancyR
      notes.push(`IS expectancy ${isExpectancy.toFixed(4)}R measured now (no IS pass on file)`)
    }
    gates.push(
      oosGate(
        base.metrics,
        isExpectancy,
        stage === 'oos' ? 'OOS' : 'Sealed holdout',
        stage === 'oos' ? '4-oos' : 'sealed',
      ),
    )
    gates.push(ruinGate(ruin))
    gates.push(slotGate)
  }

  // --- Cross-feed (IS and OOS windows) --------------------------------------------------
  if (stage !== 'sealed') {
    const xf = await timed('crossFeed', () =>
      runCrossFeed({
        // On a universe: the ungated strategy plus the membership, so both feeds are gated by the
        // primary symbol's membership; later listings of reused tickers (SYMBOL#n) have no
        // counterpart on other feeds.
        strategy: membership ? o.strategy : strategy,
        membership: membership ?? undefined,
        params,
        config,
        primary: o.exchange,
        symbols: membership ? loaded.symbols.filter((k) => !isLaterSegment(k)) : loaded.symbols,
        start: loaded.start,
        end: loaded.end,
        dataDir: o.dataDir,
      }),
    )
    Object.assign(dataHashes, xf.dataHashes)
    gates.push(crossFeedGate(xf.rows, o.exchange))
  }

  // --- Account level: block bootstrap and plan §4 baselines (revision 2026-12-09) -------
  {
    const gated = stage === 'is'
    let benchmarks: Benchmark[] = []
    let why: string | undefined
    try {
      benchmarks = await timed('benchmarks', () =>
        loadBenchmarks({
          start: loaded.start,
          end: loaded.end,
          costs: config.costs,
          universe: universe ? universe.doc : null,
          dataDir: o.dataDir,
        }),
      )
    } catch (err) {
      why = `benchmarks unavailable: ${(err as Error).message.split('\n')[0]}`
    }
    const account = analyseRun(base, {
      initialEquity: config.risk.initialEquity,
      start: loaded.start,
      end: loaded.end,
      benchmarks,
    })
    gates.push(equityBootstrapGate(account.bootstrap, config.risk.riskPct, gated))
    gates.push(baselinesGate(benchmarks.length ? account : null, gated, why))
  }

  // --- Deflated Sharpe (informational) -------------------------------------------------
  const registerRows = runRowsFor(await readRegister(o.registerPath), strategy.id).length
  const trialCount = {
    registerRows,
    neighbours: neighboursRun,
    current: 1,
    total: registerRows + neighboursRun + 1,
  }
  const dsr = deflatedSharpeOfTrades(rs, trialCount.total, trialSharpes)
  gates.push(dsrGate(dsr))

  const { verdict, reasons } = computeVerdict(stage, gates)
  timings.total = Math.round(performance.now() - clock0)
  return {
    schemaVersion: 1,
    kind: 'validation',
    spec: {
      strategyId: strategy.id,
      strategyName: strategy.name,
      family: strategy.family ?? null,
      source: strategy.source ?? null,
      params,
      overrides: { ...o.overrides },
      paramHash: pHash,
      configHash: cHash,
      exchange: o.exchange,
      basket: universe ? universe.doc.id : o.basket,
      symbols: universe ? [...loaded.symbols] : [...o.symbols],
      interval: strategy.interval,
      htfIntervals: [...(strategy.htfIntervals ?? [])],
      window,
      config,
      preRegistration: {
        specPath: prereg.specPath,
        found: prereg.found,
        matches: prereg.matches,
        differences: prereg.differences,
      },
      universe: universeInfo,
    },
    stage,
    verdict,
    verdictReasons: reasons,
    gates,
    metrics: base.metrics,
    ruin,
    placebo,
    monteCarlo,
    dsr,
    trialCount,
    dataHashes,
    skipped,
    timings,
    forced,
    unsealed: stage === 'sealed',
    notes,
    command: o.command ?? null,
    startedAt,
    outputDir: null,
    registerRunId: null,
  }
}
