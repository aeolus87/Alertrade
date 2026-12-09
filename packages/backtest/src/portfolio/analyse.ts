/**
 * Account-level view of one backtest run, next to the benchmarks of the same window:
 *  - the account's own daily statistics (return, volatility, Sharpe, real drawdown);
 *  - a block bootstrap of its daily returns (how deep the drawdown could have been);
 *  - each benchmark scaled to the strategy's volatility (same risk, which earned more?);
 *  - α and β against each benchmark (does the strategy add anything on top of it?).
 */
import { loadCandles } from '../data/store.js'
import { loadUniverseRunData } from '../runner/index.js'
import type { CostModel, RunResult, Strategy } from '../types.js'
import { MembershipIndex } from '../universe/gate.js'
import type { UniverseDocument } from '../universe/build.js'
import {
  equalWeightReturns,
  holdReturns,
  trendReturns,
  type BenchmarkSeries,
} from './benchmarks.js'
import { blockBootstrapDrawdown, type BlockBootstrapSummary } from './bootstrap.js'
import { alphaBeta, type AlphaBeta } from './regression.js'
import {
  DAY_MS,
  dayOf,
  fixedSizeReturns,
  portfolioStats,
  scaleToVol,
  type PortfolioStats,
} from './stats.js'

/** Fixed before the first account-level run (protocol revision 2026-12-09). */
export const EQUITY_BOOTSTRAP = { runs: 2000, seed: 42, meanBlock: 20 } as const
export const TREND_SMA = 200
export const BENCHMARK_BTC = { exchange: 'binance', symbol: 'BTCUSDT' } as const

export interface Benchmark extends BenchmarkSeries {
  stats: PortfolioStats
}

export interface BenchmarkComparison {
  id: string
  name: string
  sharpe: number
  /** The benchmark scaled to the strategy's volatility, as a fixed-size account. */
  volMatched: { annualReturnPct: number; maxDrawdownPct: number }
  vs: AlphaBeta
}

export interface RunAnalysis {
  stats: PortfolioStats
  bootstrap: BlockBootstrapSummary
  benchmarks: BenchmarkComparison[]
  /** Highest Sharpe among the benchmarks (0 when there are none). */
  bestBenchmarkSharpe: number
  bestBenchmarkId: string | null
}

const ms = (t: string | number): number => (typeof t === 'number' ? t : Date.parse(t))
const dayRange = (start: string | number, end: string | number) => ({
  startDay: dayOf(ms(start)),
  endDay: dayOf(ms(end)),
})

const BENCH_STRATEGY: Strategy = {
  id: 'BENCHMARK',
  name: 'benchmark loader',
  interval: '1d',
  warmupBars: 1,
  defaultParams: {},
  sides: ['long'],
  onBar: () => null,
}

/**
 * The benchmarks of a window: BTC buy-and-hold and BTC above its 200-day average (Binance
 * BTCUSDT), plus equal weight of the universe when `universe` is given.
 */
export async function loadBenchmarks(o: {
  start: string | number
  end: string | number
  costs: CostModel
  universe: UniverseDocument | null
  dataDir?: string
}): Promise<Benchmark[]> {
  const { startDay, endDay } = dayRange(o.start, o.end)
  const btc = await loadCandles({
    ...BENCHMARK_BTC,
    interval: '1d',
    start: (startDay - TREND_SMA - 5) * DAY_MS,
    end: endDay * DAY_MS,
    dataDir: o.dataDir,
  })
  const series: BenchmarkSeries[] = [
    { ...holdReturns(btc, startDay, endDay, o.costs), id: 'btc-hold', name: 'BTC buy and hold' },
    {
      ...trendReturns(btc, startDay, endDay, o.costs, TREND_SMA),
      id: `btc-sma${TREND_SMA}`,
      name: `BTC while above its ${TREND_SMA}-day average`,
    },
  ]
  if (o.universe) {
    const loaded = await loadUniverseRunData({
      strategy: BENCH_STRATEGY,
      universe: o.universe,
      start: o.start,
      end: o.end,
      dataDir: o.dataDir,
      warmupBars: 1,
    })
    const membership = MembershipIndex.fromDocument(o.universe)
    series.push({
      ...equalWeightReturns(
        { data: loaded.data, isMember: (k, t) => membership.isMember(k, t) },
        startDay,
        endDay,
        o.costs,
      ),
      id: 'universe-equal-weight',
      name: `Equal weight of ${o.universe.id} members, rebalanced weekly`,
    })
  }
  return series.map((s) => ({ ...s, stats: portfolioStats(s.returns, 'compounded') }))
}

export function analyseRun(
  result: Pick<RunResult, 'equity'>,
  o: {
    initialEquity: number
    start: string | number
    end: string | number
    benchmarks: readonly Benchmark[]
    bootstrap?: { runs: number; seed: number; meanBlock: number }
  },
): RunAnalysis {
  const { startDay, endDay } = dayRange(o.start, o.end)
  const returns = fixedSizeReturns(result.equity, o.initialEquity, startDay, endDay)
  const stats = portfolioStats(returns, 'fixed-size')
  const bootstrap = blockBootstrapDrawdown(returns, o.bootstrap ?? EQUITY_BOOTSTRAP)
  const benchmarks = o.benchmarks.map((b): BenchmarkComparison => {
    if (b.returns.length !== returns.length) {
      throw new Error(`benchmark ${b.id}: ${b.returns.length} days vs ${returns.length} in the run`)
    }
    const matched = portfolioStats(scaleToVol(b.returns, stats.annualVolPct), 'fixed-size')
    return {
      id: b.id,
      name: b.name,
      sharpe: b.stats.sharpe,
      volMatched: {
        annualReturnPct: matched.annualReturnPct,
        maxDrawdownPct: matched.maxDrawdownPct,
      },
      vs: alphaBeta(returns, b.returns),
    }
  })
  let best: BenchmarkComparison | null = null
  for (const b of benchmarks) if (best === null || b.sharpe > best.sharpe) best = b
  return {
    stats,
    bootstrap,
    benchmarks,
    bestBenchmarkSharpe: best?.sharpe ?? 0,
    bestBenchmarkId: best?.id ?? null,
  }
}
