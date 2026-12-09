/**
 * Gate evaluation: pure functions from measured results to GateResult, with the plan's pass bars
 * (constants.ts), plus the overall verdict. No I/O here.
 */
import { describeSlotRule, type SlotRule } from '../engine/slot-order.js'
import type { BlockBootstrapSummary } from '../portfolio/bootstrap.js'
import type { RunAnalysis } from '../portfolio/analyse.js'
import { fmtNum, fmtPct, fmtR } from '../report/markdown.js'
import { ruinSentence } from '../report/ruin.js'
import type {
  DeflatedSharpeSummary,
  GateResult,
  JsonValue,
  Metrics,
  MonteCarloSummary,
  PlaceboSummary,
  RuinInfo,
  Side,
  Trade,
  ValidationStage,
} from '../types.js'
import {
  CROSS_FEED,
  MC_MAX_DRAWDOWN_PCT,
  OOS,
  PLACEBO,
  ROBUSTNESS,
  SLOT_ORDER,
  STAGE1,
  VERDICTS,
} from './constants.js'
import type { SlotRunSummary, SlotSeedRun } from './slot-sensitivity.js'
import { median } from './stats.js'

/** PF(R) as a number for the bars: the engine reports 0 for an all-win list; that is +∞ here. */
export function effectiveProfitFactor(
  m: Pick<Metrics, 'profitFactorR' | 'wins' | 'losses'>,
): number {
  return m.losses === 0 && m.wins > 0 ? Number.POSITIVE_INFINITY : m.profitFactorR
}

const pf = (m: Pick<Metrics, 'profitFactorR' | 'wins' | 'losses'>) => {
  const v = effectiveProfitFactor(m)
  return Number.isFinite(v) ? fmtNum(v) : '∞'
}

/** Total R per calendar year of exit (exits at/after `end` count in the window's last year). */
export function totalRByYear(
  trades: readonly Trade[],
  end: number,
): Map<number, { trades: number; totalR: number }> {
  const out = new Map<number, { trades: number; totalR: number }>()
  for (const t of trades) {
    const year = new Date(Math.min(t.exitTime, end - 1)).getUTCFullYear()
    const g = out.get(year) ?? { trades: 0, totalR: 0 }
    g.trades += 1
    g.totalR += t.rMultiple
    out.set(year, g)
  }
  return out
}

/** Largest symbol share of the net total R (null when the total is not positive). */
export function maxSymbolShare(metrics: Metrics): { symbol: string; share: number } | null {
  if (!(metrics.totalR > 0) || metrics.bySymbol.length === 0) return null
  let best = metrics.bySymbol[0]
  for (const s of metrics.bySymbol) if (s.totalR > best.totalR) best = s
  return { symbol: best.symbol, share: best.totalR / metrics.totalR }
}

export function stage1Gate(metrics: Metrics, trades: readonly Trade[], end: number): GateResult {
  const years = totalRByYear(trades, end)
  const yearRows = STAGE1.isYears.map((y) => ({
    year: y,
    trades: years.get(y)?.trades ?? 0,
    totalR: years.get(y)?.totalR ?? 0,
  }))
  const positiveYears = yearRows.filter((y) => y.totalR > 0).length
  const share = maxSymbolShare(metrics)
  const profitFactor = effectiveProfitFactor(metrics)
  const checks: Array<[string, boolean]> = [
    [`trades ${metrics.trades} (need ≥ ${STAGE1.minTrades})`, metrics.trades >= STAGE1.minTrades],
    [
      `expectancy ${fmtR(metrics.expectancyR)} (need ≥ ${fmtR(STAGE1.minExpectancyR, 2)})`,
      metrics.expectancyR >= STAGE1.minExpectancyR,
    ],
    [
      `PF(R) ${pf(metrics)} (need ≥ ${STAGE1.minProfitFactorR})`,
      profitFactor >= STAGE1.minProfitFactorR,
    ],
    [
      `positive years ${positiveYears} of ${STAGE1.isYears.length} (need ≥ ${STAGE1.minPositiveYears})`,
      positiveYears >= STAGE1.minPositiveYears,
    ],
    [
      share === null
        ? 'symbol concentration: no net profit to share out'
        : `largest symbol share ${fmtPct(share.share * 100)} of net R (${share.symbol}; need ≤ ${fmtPct(STAGE1.maxSymbolProfitShare * 100, 0)})`,
      share !== null && share.share <= STAGE1.maxSymbolProfitShare,
    ],
  ]
  return {
    id: '1-is',
    name: 'IS backtest',
    status: checks.every(([, ok]) => ok) ? 'pass' : 'fail',
    measured: {
      trades: metrics.trades,
      expectancyR: metrics.expectancyR,
      expectancyCI95: [...metrics.expectancyCI95],
      profitFactorR: Number.isFinite(profitFactor) ? profitFactor : null,
      positiveYears,
      years: yearRows,
      maxSymbolShare: share ? share.share : null,
      maxSymbol: share ? share.symbol : null,
    },
    threshold:
      `≥ ${STAGE1.minTrades} trades pooled · expectancy ≥ ${fmtR(STAGE1.minExpectancyR, 2)} net · PF(R) ≥ ${STAGE1.minProfitFactorR} · ` +
      `≥ ${STAGE1.minPositiveYears} of ${STAGE1.isYears.length} years positive · no symbol > ${STAGE1.maxSymbolProfitShare * 100}% of net profit`,
    notes: [
      ...checks.map(([text, ok]) => `${ok ? 'ok' : 'FAIL'}: ${text}`),
      `expectancy 95% CI [${fmtR(metrics.expectancyCI95[0])}, ${fmtR(metrics.expectancyCI95[1])}]`,
    ],
  }
}

export function ruinGate(ruin: RuinInfo): GateResult {
  const sentence = ruinSentence(ruin)
  return {
    id: 'ruin',
    name: 'Ruin (fixed-size account)',
    status: ruin.wipedOut ? 'fail' : 'pass',
    measured: {
      wipedOut: ruin.wipedOut,
      date: ruin.date,
      minEquityPct: ruin.minEquityPct,
      riskPct: ruin.riskPct,
    },
    threshold: `equity stays above 0 at ${ruin.riskPct}% risk/trade`,
    notes: [sentence ?? `lowest equity ${fmtPct(ruin.minEquityPct)} of initial`],
  }
}

export interface NeighbourRow {
  key: string
  direction: -1 | 1
  base: number
  value: number
  integer: boolean
  trades?: number
  expectancyR?: number
  error?: string
}

export function neighbourhoodGate(
  baseExpectancy: number,
  rows: readonly NeighbourRow[],
  skipped: ReadonlyArray<{ key: string; reason: string }>,
): GateResult {
  const valid = rows.filter((r) => r.expectancyR !== undefined)
  const invalid = rows.filter((r) => r.error !== undefined)
  const ratios = valid.map((r) =>
    baseExpectancy !== 0 ? (r.expectancyR as number) / baseExpectancy : 0,
  )
  const bar = ROBUSTNESS.minNeighbourRatio * baseExpectancy
  const below = valid.filter((r) => !((r.expectancyR as number) >= bar))
  const worst = valid.reduce<NeighbourRow | null>(
    (a, r) => (a === null || (r.expectancyR as number) < (a.expectancyR as number) ? r : a),
    null,
  )
  const notes: string[] = []
  let status: GateResult['status']
  if (valid.length === 0) {
    status = 'not-testable'
    notes.push('no numeric parameter could be perturbed')
  } else if (!(baseExpectancy > 0)) {
    status = 'fail'
    notes.push(
      `base expectancy ${fmtR(baseExpectancy)} is not positive: there is no edge for the neighbourhood to keep`,
    )
  } else {
    status = below.length === 0 ? 'pass' : 'fail'
    notes.push(
      below.length === 0
        ? `all ${valid.length} neighbours keep ≥ ${ROBUSTNESS.minNeighbourRatio * 100}% of the base expectancy`
        : `${below.length} of ${valid.length} neighbours fall below ${fmtR(bar)} (${ROBUSTNESS.minNeighbourRatio * 100}% of base): ` +
            below.map((r) => `${r.key}=${r.value} ${fmtR(r.expectancyR as number)}`).join(', '),
    )
  }
  if (worst)
    notes.push(
      `worst neighbour: ${worst.key}=${worst.value} → ${fmtR(worst.expectancyR as number)}`,
    )
  for (const r of invalid)
    notes.push(`invalid neighbour ${r.key}=${r.value} (left out): ${r.error}`)
  for (const s of skipped) notes.push(`not perturbed: ${s.key}: ${s.reason}`)
  return {
    id: '2a-neighbourhood',
    name: 'Robustness: ±20% parameter neighbourhood',
    status,
    measured: {
      baseExpectancyR: baseExpectancy,
      neighbours: valid.length,
      invalid: invalid.length,
      below: below.length,
      minRatio: ratios.length ? Math.min(...ratios) : null,
      meanRatio: ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : null,
      rows: rows.map(
        (r): JsonValue => ({
          key: r.key,
          direction: r.direction,
          base: r.base,
          value: r.value,
          integer: r.integer,
          trades: r.trades ?? null,
          expectancyR: r.expectancyR ?? null,
          error: r.error ?? null,
        }),
      ),
      skipped: skipped.map((s) => s.key),
    },
    threshold: `every valid neighbour (±${ROBUSTNESS.perturbation * 100}% on each numeric parameter, one at a time) keeps ≥ ${ROBUSTNESS.minNeighbourRatio * 100}% of the base expectancy`,
    notes,
  }
}

export function costsGate(m: Metrics): GateResult {
  return {
    id: '2b-costs-x2',
    name: `Robustness: costs ×${ROBUSTNESS.costMultiplier}`,
    status: m.expectancyR > 0 ? 'pass' : 'fail',
    measured: {
      trades: m.trades,
      expectancyR: m.expectancyR,
      expectancyCI95: [...m.expectancyCI95],
      profitFactorR: m.profitFactorR,
    },
    threshold: `expectancy > 0 with fees (taker and maker) and both slippages ×${ROBUSTNESS.costMultiplier}`,
    notes: [`expectancy ${fmtR(m.expectancyR)} over ${m.trades} trades, PF ${pf(m)}`],
  }
}

export function directionGate(
  sides: readonly Side[],
  longOnly: Metrics | null,
  shortOnly: Metrics | null,
): GateResult {
  const describe = (label: string, m: Metrics | null) =>
    m === null
      ? `${label}: not applicable (strategy never trades this side)`
      : `${label}: ${m.trades} trades, expectancy ${fmtR(m.expectancyR)}, PF ${pf(m)}`
  const L = longOnly && longOnly.trades > 0 ? longOnly.expectancyR : null
  const S = shortOnly && shortOnly.trades > 0 ? shortOnly.expectancyR : null
  let edge: string
  const own = sides[0] === 'long' ? L : S
  if (sides.length === 1)
    edge = `${sides[0]} only (one-sided strategy); ${own !== null && own > 0 ? 'positive' : 'no positive'} expectancy on that side`
  else if (L !== null && S !== null && L > 0 && S > 0)
    edge = `both sides positive; ${L >= S ? 'long' : 'short'} is stronger`
  else if (L !== null && L > 0) edge = 'long side carries the edge (short side not positive)'
  else if (S !== null && S > 0) edge = 'short side carries the edge (long side not positive)'
  else edge = 'neither side shows positive expectancy'
  return {
    id: '2c-direction',
    name: 'Robustness: direction ablation',
    status: 'info',
    measured: {
      longOnlyTrades: longOnly?.trades ?? null,
      longOnlyExpectancyR: longOnly?.expectancyR ?? null,
      shortOnlyTrades: shortOnly?.trades ?? null,
      shortOnlyExpectancyR: shortOnly?.expectancyR ?? null,
      edge,
    },
    threshold: 'reported, not gated: which side carries the edge',
    notes: [describe('long-only', longOnly), describe('short-only', shortOnly), `edge: ${edge}`],
  }
}

/**
 * `markToMarketDrawdownPct` is the engine's max drawdown of the stage run in its original order,
 * on the mark-to-market curve (open trades marked each bar, concurrent trades overlapping). The
 * reshuffle only sees closed-trade P&L in sequence, so it can read much lower; the note says so.
 */
export function monteCarloGate(
  mc: MonteCarloSummary,
  riskPct: number,
  markToMarketDrawdownPct: number,
): GateResult {
  const ok = mc.trades > 0 && mc.maxDrawdownPct.p95 < MC_MAX_DRAWDOWN_PCT
  return {
    id: '2d-monte-carlo',
    name: `Robustness: Monte Carlo reshuffle (${mc.runs}×)`,
    status: mc.trades === 0 ? 'not-testable' : ok ? 'pass' : 'fail',
    measured: {
      runs: mc.runs,
      seed: mc.seed,
      p95MaxDrawdownPct: mc.maxDrawdownPct.p95,
      p95MaxDrawdownR: mc.maxDrawdownR.p95,
      p95LosingStreak: mc.longestLosingStreak.p95,
      observedMaxDrawdownPct: mc.maxDrawdownPct.observed,
      markToMarketMaxDrawdownPct: markToMarketDrawdownPct,
      ruinShare: mc.ruinShare,
    },
    threshold: `p95 max drawdown < ${MC_MAX_DRAWDOWN_PCT}% at ${riskPct}% risk/trade (trade order reshuffled, seeded)`,
    notes: [
      `p95 max drawdown ${fmtPct(mc.maxDrawdownPct.p95)} (${fmtNum(mc.maxDrawdownR.p95, 1)}R); p95 losing streak ${fmtNum(mc.longestLosingStreak.p95, 0)} trades`,
      `in original order: ${fmtPct(mc.maxDrawdownPct.observed)} (${fmtNum(mc.maxDrawdownR.observed, 1)}R), streak ${mc.longestLosingStreak.observed}`,
      ...(mc.ruinShare > 0
        ? [
            `equity reached zero in ${fmtPct(mc.ruinShare * 100)} of reshuffles (drawdown capped at 100% there)`,
          ]
        : []),
      `reshuffles use closed-trade P&L in sequence (no open-trade marks, no overlap of concurrent trades); the engine's mark-to-market max drawdown in the original order was ${fmtPct(Math.min(markToMarketDrawdownPct, 100))}` +
        (markToMarketDrawdownPct >= MC_MAX_DRAWDOWN_PCT
          ? ` — above the ${MC_MAX_DRAWDOWN_PCT}% bar, read the p95 with that in mind`
          : ''),
    ],
  }
}

/**
 * Block bootstrap of the account's daily fixed-size returns (protocol revision 2026-12-09). Gated
 * in-sample at the same bar as 2d; reported only on later stages.
 */
export function equityBootstrapGate(
  b: BlockBootstrapSummary,
  riskPct: number,
  gated: boolean,
): GateResult {
  const ok = b.days > 0 && b.p95 < MC_MAX_DRAWDOWN_PCT
  return {
    id: '2f-equity-bootstrap',
    name: `Robustness: block bootstrap of daily account returns (${b.runs}×)`,
    status: b.days === 0 ? 'not-testable' : !gated ? 'info' : ok ? 'pass' : 'fail',
    measured: {
      runs: b.runs,
      seed: b.seed,
      meanBlockDays: b.meanBlock,
      days: b.days,
      observedMaxDrawdownPct: b.observedMaxDrawdownPct,
      p50MaxDrawdownPct: b.p50,
      p95MaxDrawdownPct: b.p95,
      p99MaxDrawdownPct: b.p99,
      ruinShare: b.ruinShare,
    },
    threshold: gated
      ? `p95 max drawdown < ${MC_MAX_DRAWDOWN_PCT}% at ${riskPct}% risk/trade (daily account returns resampled in blocks of mean ${b.meanBlock} days, seeded)`
      : 'reported, not gated on this stage',
    notes: [
      `p95 max drawdown ${fmtPct(b.p95)} (median ${fmtPct(b.p50)}); the account's real max drawdown was ${fmtPct(b.observedMaxDrawdownPct)}`,
      'days are resampled with everything that happened on them, so correlated positions that fell together stay together (unlike 2d, which reshuffles closed trades one by one)',
      ...(b.ruinShare > 0 ? [`equity reached zero on ${fmtPct(b.ruinShare * 100)} of paths`] : []),
    ],
  }
}

/**
 * Plan §4 baselines (protocol revision 2026-12-09): the account's Sharpe must beat every simple
 * benchmark's over the same window. Gated in-sample; reported only on later stages.
 */
export function baselinesGate(a: RunAnalysis | null, gated: boolean, why?: string): GateResult {
  if (a === null || a.benchmarks.length === 0) {
    return {
      id: '7-baselines',
      name: 'Baselines: beat buy-and-hold and a plain trend filter',
      status: 'not-testable',
      measured: {},
      threshold: 'account Sharpe > the best benchmark Sharpe over the same window',
      notes: [why ?? 'no benchmark data'],
    }
  }
  const s = a.stats
  const ok = s.sharpe > a.bestBenchmarkSharpe
  return {
    id: '7-baselines',
    name: 'Baselines: beat buy-and-hold and a plain trend filter',
    status: !gated ? 'info' : ok ? 'pass' : 'fail',
    measured: {
      sharpe: s.sharpe,
      annualReturnPct: s.annualReturnPct,
      annualVolPct: s.annualVolPct,
      maxDrawdownPct: s.maxDrawdownPct,
      bestBenchmark: a.bestBenchmarkId,
      bestBenchmarkSharpe: a.bestBenchmarkSharpe,
      benchmarks: a.benchmarks.map((b) => ({
        id: b.id,
        sharpe: b.sharpe,
        volMatchedAnnualReturnPct: b.volMatched.annualReturnPct,
        volMatchedMaxDrawdownPct: b.volMatched.maxDrawdownPct,
        alphaAnnualPct: b.vs.alphaAnnualPct,
        alphaT: b.vs.alphaT,
        beta: b.vs.beta,
      })),
    },
    threshold: gated
      ? 'account Sharpe (daily, ×√365) > the highest Sharpe among BTC buy-and-hold, BTC above its 200-day average and (universe runs) equal weight of the universe, same window and costs'
      : 'reported, not gated on this stage',
    notes: [
      `account Sharpe ${fmtNum(s.sharpe, 2)} vs best benchmark ${a.bestBenchmarkId ?? 'none'} ${fmtNum(a.bestBenchmarkSharpe, 2)}`,
      ...a.benchmarks.map(
        (b) =>
          `${b.id}: Sharpe ${fmtNum(b.sharpe, 2)}; at the strategy's volatility ${fmtPct(b.volMatched.annualReturnPct)}/yr, max DD ${fmtPct(b.volMatched.maxDrawdownPct)}; α ${fmtPct(b.vs.alphaAnnualPct)}/yr (t ${fmtNum(b.vs.alphaT, 1)}), β ${fmtNum(b.vs.beta, 3)}`,
      ),
    ],
  }
}

export interface SlotOrderGateInput {
  /** Symbols (listings) that ran. */
  symbols: number
  /** Slot rule of the base run. */
  rule: SlotRule
  base: SlotRunSummary
  /** Reruns with other seeds ('random' order), or null when skipped. */
  runs: readonly SlotSeedRun[] | null
  skipReason: string | null
}

function slotRunJson(r: SlotRunSummary & { seed?: number }): JsonValue {
  return {
    ...(r.seed !== undefined ? { seed: r.seed } : {}),
    trades: r.trades,
    expectancyR: r.expectancyR,
    profitFactorR: Number.isFinite(effectiveProfitFactor(r)) ? effectiveProfitFactor(r) : null,
    signals: r.contention.signals,
    maxConcurrent: r.contention.maxConcurrent,
    zeroSize: r.contention.zeroSize,
    slotBlockedShare: r.contention.share,
  }
}

function spread(xs: readonly number[]): { min: number; median: number; max: number } {
  return { min: Math.min(...xs), median: median(xs), max: Math.max(...xs) }
}

/**
 * Gate 2e: slot-order sensitivity. Always 'info': it reports how much the base result moves when
 * contended slots / notional go to other symbols, and never decides the verdict.
 */
export function slotOrderGate(input: SlotOrderGateInput): GateResult {
  const { rule, base, runs, skipReason } = input
  const threshold = `reported, not gated: the base run rerun with ${SLOT_ORDER.runs} other slot seeds (which symbol gets a contended slot or the last notional headroom within a time step); no pass bar`
  const blockedText = (r: SlotRunSummary) =>
    `${r.contention.blocked} of ${r.contention.signals} signals blocked for slots or notional (${fmtPct(r.contention.share * 100)}: ${r.contention.maxConcurrent} max-concurrent, ${r.contention.zeroSize} zero-size)`
  const baseNote = `base run, slot order ${describeSlotRule(rule)}: ${base.trades} trades, expectancy ${fmtR(base.expectancyR)}, PF ${pf(base)}; ${blockedText(base)}`
  const common = {
    symbols: input.symbols,
    baseSlotOrder: rule.order,
    baseSeed: rule.order === 'random' ? rule.seed : null,
    base: slotRunJson(base),
  }
  if (runs === null || runs.length === 0) {
    return {
      id: '2e-slot-order',
      name: 'Slot-order sensitivity',
      status: 'info',
      measured: { skipped: true, reason: skipReason ?? 'no reruns', ...common },
      threshold,
      notes: [`skipped: ${skipReason ?? 'no reruns'}`, baseNote],
    }
  }
  const trades = spread(runs.map((r) => r.trades))
  const expectancy = spread(runs.map((r) => r.expectancyR))
  const share = spread(runs.map((r) => r.contention.share))
  const seeds = runs.map((r) => r.seed)
  const inside = base.expectancyR >= expectancy.min && base.expectancyR <= expectancy.max
  return {
    id: '2e-slot-order',
    name: 'Slot-order sensitivity',
    status: 'info',
    measured: {
      skipped: false,
      ...common,
      seeds,
      trades,
      expectancyR: expectancy,
      slotBlockedShare: share,
      runs: runs.map(slotRunJson),
    },
    threshold,
    notes: [
      baseNote,
      `${runs.length} reruns, random order, seeds ${seeds.join(', ')}: trades ${trades.min} / ${trades.median} / ${trades.max} (min / median / max), ` +
        `expectancy ${fmtR(expectancy.min)} / ${fmtR(expectancy.median)} / ${fmtR(expectancy.max)}, ` +
        `blocked for slots or notional ${fmtPct(share.min * 100)} / ${fmtPct(share.median * 100)} / ${fmtPct(share.max * 100)} of signals`,
      `base expectancy ${fmtR(base.expectancyR)} is ${inside ? 'inside' : 'OUTSIDE'} the reruns' range; expectancy spread ${fmtR(expectancy.max - expectancy.min)}`,
      ...(rule.order === 'symbol'
        ? [
            'the base run uses the legacy symbol order (alphabetically first symbol wins); the reruns use the random order',
          ]
        : []),
      `seeds fixed in advance (base seed + 1 … + ${SLOT_ORDER.runs}); same parameters and data, so the reruns are not trials and are not in the DSR trial count`,
    ],
  }
}

export function placeboGate(summary: PlaceboSummary | null, reason?: string): GateResult {
  if (summary === null) {
    return {
      id: '3-placebo',
      name: 'Placebo (random entry)',
      status: 'not-testable',
      measured: {},
      threshold: `strategy expectancy > p${PLACEBO.percentile} of ${PLACEBO.runs} matched random-entry runs`,
      notes: [reason ?? 'no strategy trades to match'],
    }
  }
  const p95 = summary.expectancyR.p95
  const medianTrades = summary.trades.p50
  const target = summary.match.targetTrades
  const matched = Math.abs(medianTrades - target) <= PLACEBO.tradeTolerance * target
  const beat = summary.strategyExpectancyR > p95
  return {
    id: '3-placebo',
    name: 'Placebo (random entry)',
    status: !matched ? 'not-testable' : beat ? 'pass' : 'fail',
    measured: {
      runs: summary.runs,
      strategyExpectancyR: summary.strategyExpectancyR,
      placeboP95: p95,
      placeboMedian: summary.expectancyR.p50,
      percentileRank: summary.percentileRank,
      targetTrades: target,
      placeboMedianTrades: medianTrades,
      withinTradeTolerance: summary.withinTradeTolerance,
    },
    threshold: `strategy expectancy > p${PLACEBO.percentile} of placebo expectancy; placebo median trade count within ±${PLACEBO.tradeTolerance * 100}% of the strategy's`,
    notes: [
      `strategy ${fmtR(summary.strategyExpectancyR)} vs placebo p95 ${fmtR(p95)} (median ${fmtR(summary.expectancyR.p50)}); percentile rank ${fmtNum(summary.percentileRank, 1)}`,
      `placebo trades median ${fmtNum(medianTrades, 0)} vs strategy ${target}; ${fmtPct(summary.withinTradeTolerance * 100)} of runs within ±${PLACEBO.tradeTolerance * 100}%`,
      ...(matched
        ? []
        : [
            'trade count could not be matched within tolerance: the comparison is not valid (blocks the verdict)',
          ]),
    ],
  }
}

export function oosGate(
  m: Metrics,
  isExpectancy: number | null,
  label: 'OOS' | 'Sealed holdout',
  id: '4-oos' | 'sealed',
): GateResult {
  const ratio = isExpectancy !== null && isExpectancy > 0 ? m.expectancyR / isExpectancy : null
  const profitFactor = effectiveProfitFactor(m)
  const checks: Array<[string, boolean]> = [
    [
      `expectancy ${fmtR(m.expectancyR)} (need > ${fmtR(OOS.minExpectancyR, 2)})`,
      m.expectancyR > OOS.minExpectancyR,
    ],
    [
      ratio === null
        ? `IS expectancy ${isExpectancy === null ? 'unknown' : fmtR(isExpectancy)}: ratio not computable`
        : `${fmtPct(ratio * 100)} of IS expectancy ${fmtR(isExpectancy as number)} (need ≥ ${OOS.minRatioToIs * 100}%)`,
      ratio !== null && ratio >= OOS.minRatioToIs,
    ],
    [`PF(R) ${pf(m)} (need ≥ ${OOS.minProfitFactorR})`, profitFactor >= OOS.minProfitFactorR],
  ]
  return {
    id,
    name: `${label} backtest (frozen parameters)`,
    status: checks.every(([, ok]) => ok) ? 'pass' : 'fail',
    measured: {
      trades: m.trades,
      expectancyR: m.expectancyR,
      expectancyCI95: [...m.expectancyCI95],
      profitFactorR: Number.isFinite(profitFactor) ? profitFactor : null,
      isExpectancyR: isExpectancy,
      ratioToIs: ratio,
    },
    threshold: `expectancy > 0 · ≥ ${OOS.minRatioToIs * 100}% of IS expectancy · PF(R) ≥ ${OOS.minProfitFactorR}`,
    notes: checks.map(([text, ok]) => `${ok ? 'ok' : 'FAIL'}: ${text}`),
  }
}

export interface CrossFeedRow {
  exchange: string
  /** 'tested' or 'not-testable'. */
  status: 'tested' | 'not-testable'
  reason?: string
  symbols: Array<{ primary: string; feed: string }>
  primary?: { trades: number; expectancyR: number; dataHash: string }
  feed?: { trades: number; expectancyR: number; dataHash: string }
}

export function crossFeedRowPass(row: CrossFeedRow): {
  sameSign: boolean
  ratio: number | null
  pass: boolean
} {
  if (row.status !== 'tested' || !row.primary || !row.feed)
    return { sameSign: false, ratio: null, pass: false }
  const a = row.primary.expectancyR
  const b = row.feed.expectancyR
  const sameSign = a !== 0 && b !== 0 && Math.sign(a) === Math.sign(b)
  const ratio = a !== 0 ? b / a : null
  const pass =
    sameSign && ratio !== null && ratio >= 1 / CROSS_FEED.maxRatio && ratio <= CROSS_FEED.maxRatio
  return { sameSign, ratio, pass }
}

export function crossFeedGate(rows: readonly CrossFeedRow[], primaryExchange: string): GateResult {
  const tested = rows.filter((r) => r.status === 'tested')
  const verdicts = rows.map((r) => ({ row: r, ...crossFeedRowPass(r) }))
  const notes: string[] = []
  for (const v of verdicts) {
    const map = v.row.symbols
      .map((s) => (s.primary === s.feed ? s.primary : `${s.primary}→${s.feed}`))
      .join(', ')
    if (v.row.status !== 'tested') {
      notes.push(`${v.row.exchange}: not testable: ${v.row.reason ?? 'no data'}`)
      continue
    }
    const p = v.row.primary as { trades: number; expectancyR: number }
    const f = v.row.feed as { trades: number; expectancyR: number }
    notes.push(
      `${v.row.exchange} (${map}): ${primaryExchange} ${fmtR(p.expectancyR)} over ${p.trades} trades vs ${v.row.exchange} ${fmtR(f.expectancyR)} over ${f.trades}; ` +
        `ratio ${v.ratio === null ? '–' : fmtNum(v.ratio)}${v.pass || !v.sameSign ? '' : ` (outside [1/${CROSS_FEED.maxRatio}, ${CROSS_FEED.maxRatio}])`}, ${v.sameSign ? 'same sign' : 'sign differs'} → ${v.pass ? 'pass' : 'FAIL'}` +
        (Math.min(p.trades, f.trades) < CROSS_FEED.smallSample
          ? ` (small sample: < ${CROSS_FEED.smallSample} trades)`
          : ''),
    )
  }
  return {
    id: '5-cross-feed',
    name: 'Cross-feed',
    status:
      tested.length === 0
        ? 'not-testable'
        : verdicts.filter((v) => v.row.status === 'tested').every((v) => v.pass)
          ? 'pass'
          : 'fail',
    measured: {
      feeds: verdicts.map(
        (v): JsonValue => ({
          exchange: v.row.exchange,
          status: v.row.status,
          reason: v.row.reason ?? null,
          symbols: v.row.symbols.map((s) => `${s.primary}→${s.feed}`),
          primaryTrades: v.row.primary?.trades ?? null,
          primaryExpectancyR: v.row.primary?.expectancyR ?? null,
          feedTrades: v.row.feed?.trades ?? null,
          feedExpectancyR: v.row.feed?.expectancyR ?? null,
          ratio: v.ratio,
          sameSign: v.sameSign,
          pass: v.row.status === 'tested' ? v.pass : null,
        }),
      ),
    },
    threshold: `on the overlapping symbols and window: same expectancy sign and ratio within [1/${CROSS_FEED.maxRatio}, ${CROSS_FEED.maxRatio}] on every testable feed`,
    notes,
  }
}

export function dsrGate(dsr: DeflatedSharpeSummary): GateResult {
  return {
    id: '6-dsr',
    name: 'Deflated Sharpe ratio',
    status: 'info',
    measured: {
      dsr: dsr.dsr,
      sharpe: dsr.sharpe,
      benchmarkSharpe: dsr.benchmarkSharpe,
      trials: dsr.trials,
      observations: dsr.observations,
      skewness: dsr.skewness,
      kurtosis: dsr.kurtosis,
    },
    threshold: 'informational until the portfolio stage (BACKTEST-PLAN §3 stage 7)',
    notes: [
      `DSR ${dsr.dsr === null ? 'not computable' : fmtNum(dsr.dsr, 3)}: per-trade Sharpe ${fmtNum(dsr.sharpe, 4)} vs SR* ${fmtNum(dsr.benchmarkSharpe, 4)} expected from ${dsr.trials} trials`,
      `skewness ${fmtNum(dsr.skewness)}, kurtosis ${fmtNum(dsr.kurtosis)}, T = ${dsr.observations} trades; V[SR]: ${dsr.sharpeVarianceSource}`,
    ],
  }
}

/** Gates that may be 'not-testable' without blocking the verdict. */
const OPTIONAL_GATES = new Set(['5-cross-feed', '7-baselines'])

export function computeVerdict(
  stage: ValidationStage,
  gates: readonly GateResult[],
): { verdict: string; reasons: string[] } {
  const reasons: string[] = []
  for (const g of gates) {
    if (g.status === 'info' || g.status === 'pass') continue
    if (g.status === 'not-testable' && OPTIONAL_GATES.has(g.id)) continue
    reasons.push(`${g.id} ${g.name}: ${g.status}`)
  }
  if (reasons.length > 0) return { verdict: VERDICTS.fail, reasons }
  return { verdict: VERDICTS[stage], reasons }
}
