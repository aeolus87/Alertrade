/**
 * Validation of a carry strategy (AT-06). It has no stops and no R-multiples, so the plan §3
 * gates are adapted, with the same strictness, as pre-registered in
 * docs/research/specs/AT-06@binance-top30-pit.json:
 *
 * In-sample (gated):
 *  - C1-sample          ≥ 50 positions
 *  - C1-return          annual net return > 0 (fixed-size, % of starting equity)
 *  - C1-years           ≥ 3 of 4 calendar years net positive
 *  - C1-concentration   no listing > 40% of net profit
 *  - C2a-neighbourhood  ±20% on lookbackDays, entryAnnualPct, maxPositions: every neighbour keeps
 *                       ≥ 70% of the base annual return
 *  - C2b-costs-x2       annual net return > 0 with fees and slippage doubled
 *  - 2f-equity-bootstrap p95 max drawdown < 30% (blocks of ~20 days)
 *  - C3-placebo         net P&L above the 95th percentile of 1,000 runs that hold the same carry
 *                       on random eligible coins over the same entry and exit days
 *  - 7-baselines        account Sharpe above the best benchmark's over the same window
 * Out-of-sample / sealed (gated): annual net return > 0 and ≥ 50% of the in-sample one; 2f and 7
 * reported.
 */
import { mulberry32 } from '../engine/prng.js'
import { analyseRun, type Benchmark, type RunAnalysis } from '../portfolio/analyse.js'
import type { GateResult, GateStatus } from '../types.js'
import { VERDICTS } from '../validate/constants.js'
import { baselinesGate, equityBootstrapGate } from '../validate/gates.js'
import { quantileSorted } from '../validate/stats.js'
import {
  DAY_MS,
  eligibleOn,
  positionPath,
  simulateCarry,
  type CarryCosts,
  type CarryInput,
  type CarryMechanics,
  type CarryParams,
  type CarryRun,
  type PlannedPosition,
} from './simulate.js'

export const CARRY_GATES = {
  minPositions: 50,
  minPositiveYears: 3,
  maxListingShare: 0.4,
  neighbourKeep: 0.7,
  placeboRuns: 1000,
  placeboSeed: 42,
  placeboPercentile: 0.95,
  oosKeep: 0.5,
} as const

export type CarryStage = 'is' | 'oos' | 'sealed'

export interface CarrySummary {
  positions: number
  annualReturnPct: number
  totalNet: number
  fundingPnl: number
  basisPnl: number
  fees: number
  avgOpen: number
  timeInMarket: number
  liquidationRiskDays: number
  liquidations: number
  resizeCosts: number
  exitReasons: Record<string, number>
  byYear: Array<{ year: number; net: number; positions: number }>
  byListing: Array<{ key: string; net: number; positions: number; fundingPnl: number }>
}

export function summarise(run: CarryRun, analysis: RunAnalysis): CarrySummary {
  const byYear = new Map<number, { net: number; positions: number }>()
  for (let i = 0; i < run.equity.length; i++) {
    const day = run.startDay + i
    const prev = i === 0 ? run.initialEquity : run.equity[i - 1].equity
    const y = new Date(day * DAY_MS).getUTCFullYear()
    const row = byYear.get(y) ?? { net: 0, positions: 0 }
    row.net += run.equity[i].equity - prev
    byYear.set(y, row)
  }
  for (const p of run.positions) {
    const y = new Date(p.entryDay * DAY_MS).getUTCFullYear()
    const row = byYear.get(y)
    if (row) row.positions++
  }
  const byListing = new Map<string, { net: number; positions: number; fundingPnl: number }>()
  const exitReasons: Record<string, number> = {}
  let funding = 0
  let basis = 0
  let fees = 0
  let liq = 0
  let liquidations = 0
  let resizeCosts = 0
  for (const p of run.positions) {
    const row = byListing.get(p.key) ?? { net: 0, positions: 0, fundingPnl: 0 }
    row.net += p.net
    row.positions++
    row.fundingPnl += p.fundingPnl
    byListing.set(p.key, row)
    exitReasons[p.exitReason] = (exitReasons[p.exitReason] ?? 0) + 1
    funding += p.fundingPnl
    basis += p.spotPnl + p.perpPnl
    fees += p.fees
    liq += p.liquidationRiskDays
    liquidations += p.liquidations
    resizeCosts += p.resizeCosts
  }
  const n = run.openCount.length
  return {
    positions: run.positions.length,
    annualReturnPct: analysis.stats.annualReturnPct,
    totalNet: funding + basis - fees,
    fundingPnl: funding,
    basisPnl: basis,
    fees,
    avgOpen: n ? run.openCount.reduce((a, b) => a + b, 0) / n : 0,
    timeInMarket: n ? run.openCount.filter((c) => c > 0).length / n : 0,
    liquidationRiskDays: liq,
    liquidations,
    resizeCosts,
    exitReasons,
    byYear: [...byYear.entries()]
      .map(([year, r]) => ({ year, ...r }))
      .sort((a, b) => a.year - b.year),
    byListing: [...byListing.entries()]
      .map(([key, r]) => ({ key, ...r }))
      .sort((a, b) => b.net - a.net),
  }
}

/** Same entry/exit days and notional, random eligible coins: what does holding carry blindly earn? */
export function placeboNets(
  input: CarryInput,
  run: CarryRun,
  runs: number,
  seed: number,
): Float64Array {
  const rand = mulberry32(seed)
  const pools = new Map<number, ReturnType<typeof eligibleOn>>()
  const notional = (run.params.positionPct / 100) * run.initialEquity
  const out = new Float64Array(runs)
  for (let r = 0; r < runs; r++) {
    let total = 0
    for (const p of run.positions) {
      let pool = pools.get(p.entryDay)
      if (!pool) {
        pool = eligibleOn(input, p.entryDay, run.params.lookbackDays)
        pools.set(p.entryDay, pool)
      }
      if (pool.length === 0) continue
      const coin = pool[Math.floor(rand() * pool.length)].coin
      let exitReason: PlannedPosition['exitReason'] = p.exitReason
      if (p.exitDay !== null && (exitReason === 'signal' || exitReason === 'no-signal')) {
        const ok = coin.spot.get(p.exitDay) && coin.perpBars.get(p.exitDay)
        if (!ok) exitReason = 'stale'
      }
      total += positionPath(
        coin,
        { entryDay: p.entryDay, exitDay: p.exitDay, exitReason, signalPct: 0 },
        notional,
        run.costs,
        run.endDay,
        run.mechanics,
      ).net
    }
    out[r] = total
  }
  return out.sort()
}

const gate = (
  id: string,
  name: string,
  status: GateStatus,
  measured: GateResult['measured'],
  threshold: string,
  notes: string[] = [],
): GateResult => ({ id, name, status, measured, threshold, notes })

const pct = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}%`

/** The shared 2f gate, worded for a carry book (size is notional per leg, not risk per trade). */
const carryBootstrapGate = (a: RunAnalysis, positionPct: number, gated: boolean): GateResult => {
  const g = equityBootstrapGate(a.bootstrap, positionPct, gated)
  return {
    ...g,
    threshold: g.threshold.replace(/at [\d.]+% risk\/trade/, `at ${positionPct}% notional per leg`),
  }
}

export interface CarryValidation {
  stage: CarryStage
  gates: GateResult[]
  verdict: string
  reasons: string[]
  summary: CarrySummary
  analysis: RunAnalysis
  placebo: { runs: number; seed: number; p50: number; p95: number; strategy: number } | null
  neighbours: Array<{ key: string; value: number; annualReturnPct: number }>
  isAnnualReturnPct: number | null
}

export function validateCarry(o: {
  stage: CarryStage
  input: CarryInput
  params: CarryParams
  costs: CarryCosts
  startDay: number
  endDay: number
  initialEquity: number
  benchmarks: readonly Benchmark[]
  /** In-sample annual return of the same params (required for oos / sealed). */
  isAnnualReturnPct?: number
  placeboRuns?: number
  /** Position management (AT-07 onward); AT-06 ran without. */
  mechanics?: CarryMechanics
  /** Gate costs ×2, the placebo and the baselines out of sample too (AT-08 onward). */
  strictOos?: boolean
}): CarryValidation {
  const base = simulateCarry(o.input, o.params, o.costs, o)
  const analysisOf = (r: CarryRun) =>
    analyseRun(r, {
      initialEquity: o.initialEquity,
      start: o.startDay * DAY_MS,
      end: o.endDay * DAY_MS,
      benchmarks: o.benchmarks,
    })
  const analysis = analysisOf(base)
  const summary = summarise(base, analysis)
  const gates: GateResult[] = []
  const annual = summary.annualReturnPct
  let placebo: CarryValidation['placebo'] = null
  const neighbours: CarryValidation['neighbours'] = []

  const pushCostsX2 = () => {
    const doubled: CarryCosts = {
      spotFeePct: o.costs.spotFeePct * 2,
      perpFeePct: o.costs.perpFeePct * 2,
      slippageBps: o.costs.slippageBps * 2,
    }
    const costly = analysisOf(simulateCarry(o.input, o.params, doubled, o)).stats.annualReturnPct
    gates.push(
      gate(
        'C2b-costs-x2',
        'Robustness: costs ×2',
        costly > 0 ? 'pass' : 'fail',
        { annualReturnPct: costly },
        'annual net return > 0 with fees and slippage doubled',
        [`${pct(costly)} per year at double costs`],
      ),
    )
  }
  const pushPlacebo = () => {
    const runs = o.placeboRuns ?? CARRY_GATES.placeboRuns
    const nets = placeboNets(o.input, base, runs, CARRY_GATES.placeboSeed)
    placebo = {
      runs,
      seed: CARRY_GATES.placeboSeed,
      p50: quantileSorted(nets, 0.5),
      p95: quantileSorted(nets, CARRY_GATES.placeboPercentile),
      strategy: summary.totalNet,
    }
    gates.push(
      gate(
        'C3-placebo',
        `Placebo: same days, random coins (${runs}×)`,
        summary.totalNet > placebo.p95 ? 'pass' : 'fail',
        { ...placebo },
        'net P&L above the 95th percentile of random-coin carry over the same entry and exit days',
        [
          `strategy ${summary.totalNet.toFixed(0)} $ vs placebo median ${placebo.p50.toFixed(0)} $, p95 ${placebo.p95.toFixed(0)} $`,
        ],
      ),
    )
  }

  if (o.stage === 'is') {
    gates.push(
      gate(
        'C1-sample',
        'Sample: positions',
        summary.positions >= CARRY_GATES.minPositions ? 'pass' : 'fail',
        { positions: summary.positions },
        `≥ ${CARRY_GATES.minPositions} positions`,
      ),
    )
    gates.push(
      gate(
        'C1-return',
        'Net annual return',
        annual > 0 ? 'pass' : 'fail',
        {
          annualReturnPct: annual,
          fundingPnl: summary.fundingPnl,
          basisPnl: summary.basisPnl,
          fees: summary.fees,
        },
        'annual net return > 0 (fixed size, % of starting equity)',
        [
          `funding ${summary.fundingPnl.toFixed(0)}, basis ${summary.basisPnl.toFixed(0)}, fees ${(-summary.fees).toFixed(0)} ($ on ${o.initialEquity})`,
        ],
      ),
    )
    const positiveYears = summary.byYear.filter((y) => y.net > 0).length
    gates.push(
      gate(
        'C1-years',
        'Calendar years net positive',
        positiveYears >= CARRY_GATES.minPositiveYears ? 'pass' : 'fail',
        { positiveYears, years: summary.byYear.length },
        `≥ ${CARRY_GATES.minPositiveYears} of ${summary.byYear.length} years positive`,
        summary.byYear.map((y) => `${y.year}: ${y.net.toFixed(0)} $ (${y.positions} entries)`),
      ),
    )
    const top = summary.byListing[0]
    const share = summary.totalNet > 0 && top ? top.net / summary.totalNet : 1
    gates.push(
      gate(
        'C1-concentration',
        'No single listing dominates',
        summary.totalNet > 0 && share <= CARRY_GATES.maxListingShare ? 'pass' : 'fail',
        { topListing: top?.key ?? null, share },
        `top listing ≤ ${CARRY_GATES.maxListingShare * 100}% of net profit`,
        summary.byListing
          .slice(0, 5)
          .map((l) => `${l.key}: ${l.net.toFixed(0)} $ over ${l.positions} positions`),
      ),
    )
    const variants: Array<[keyof CarryParams, number]> = []
    for (const k of ['lookbackDays', 'entryAnnualPct', 'maxPositions'] as const) {
      const v = o.params[k]
      const lo = Number.isInteger(v) && k !== 'entryAnnualPct' ? Math.round(v * 0.8) : v * 0.8
      const hi = Number.isInteger(v) && k !== 'entryAnnualPct' ? Math.round(v * 1.2) : v * 1.2
      variants.push([k, lo], [k, hi])
    }
    for (const [k, value] of variants) {
      const r = simulateCarry(o.input, { ...o.params, [k]: value }, o.costs, o)
      neighbours.push({ key: k, value, annualReturnPct: analysisOf(r).stats.annualReturnPct })
    }
    const keepsAll =
      annual > 0 && neighbours.every((n) => n.annualReturnPct >= CARRY_GATES.neighbourKeep * annual)
    gates.push(
      gate(
        'C2a-neighbourhood',
        'Robustness: ±20% on parameters',
        keepsAll ? 'pass' : 'fail',
        { base: annual, neighbours: neighbours.map((n) => ({ ...n })) },
        `every neighbour keeps ≥ ${CARRY_GATES.neighbourKeep * 100}% of the base annual return (exitAnnualPct is 0 and positionPct only scales the size: not perturbed)`,
        neighbours.map((n) => `${n.key}=${n.value}: ${pct(n.annualReturnPct)}`),
      ),
    )
    pushCostsX2()
    gates.push(carryBootstrapGate(analysis, o.params.positionPct, true))
    pushPlacebo()
    gates.push(baselinesGate(o.benchmarks.length ? analysis : null, true))
  } else {
    const isAnnual = o.isAnnualReturnPct
    if (isAnnual === undefined)
      throw new Error(`${o.stage}: the in-sample annual return is required`)
    const ok = annual > 0 && annual >= CARRY_GATES.oosKeep * isAnnual
    gates.push(
      gate(
        o.stage === 'oos' ? 'C4-oos' : 'C6-sealed',
        o.stage === 'oos' ? 'Out-of-sample' : 'Sealed holdout',
        ok ? 'pass' : 'fail',
        {
          annualReturnPct: annual,
          isAnnualReturnPct: isAnnual,
          ratio: isAnnual > 0 ? annual / isAnnual : 0,
        },
        `annual net return > 0 and ≥ ${CARRY_GATES.oosKeep * 100}% of in-sample (${pct(isAnnual)})`,
        [`${pct(annual)} per year vs in-sample ${pct(isAnnual)}`],
      ),
    )
    gates.push(carryBootstrapGate(analysis, o.params.positionPct, false))
    if (o.strictOos) {
      // AT-08: its in-sample was seen before registration, so the evidence must come from here.
      pushCostsX2()
      pushPlacebo()
      gates.push(baselinesGate(o.benchmarks.length ? analysis : null, true))
    } else {
      gates.push(baselinesGate(o.benchmarks.length ? analysis : null, false))
    }
  }
  const mech = base.mechanics
  if (mech.liquidationMultiple !== null) {
    gates.push(
      gate(
        'C5-liquidation',
        'No perp short liquidated (1× margin)',
        summary.liquidations === 0 ? 'pass' : 'fail',
        { liquidations: summary.liquidations, multiple: mech.liquidationMultiple },
        `no position-day with the perp high ≥ ${mech.liquidationMultiple}× its last entry or weekly-resize price (gated at every stage)`,
        [
          summary.liquidations === 0
            ? 'none'
            : `${summary.liquidations} position-days at or past the liquidation price`,
          mech.resizeWeekly
            ? `weekly resizes cost ${summary.resizeCosts.toFixed(0)} $ (in the fees)`
            : 'no resizing',
        ],
      ),
    )
  }
  if (mech.liquidationMultiple === null)
    gates.push(
      gate(
        'info-liquidation',
        'Perp short near liquidation (1× margin)',
        'info',
        { days: summary.liquidationRiskDays },
        'reported: days a held perp traded at ≥ 1.8× its entry (or last resize) price',
        [
          summary.liquidationRiskDays === 0
            ? 'none'
            : `${summary.liquidationRiskDays} position-days; a 1× short would need more margin there`,
        ],
      ),
    )
  const reasons = gates
    .filter((g) => g.status === 'fail' || (g.status === 'not-testable' && g.id !== '7-baselines'))
    .map((g) => `${g.id} ${g.name}: ${g.status}`)
  const verdict = reasons.length ? VERDICTS.fail : VERDICTS[o.stage]
  return {
    stage: o.stage,
    gates,
    verdict,
    reasons,
    summary,
    analysis,
    placebo,
    neighbours,
    isAnnualReturnPct: o.isAnnualReturnPct ?? null,
  }
}
