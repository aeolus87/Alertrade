import { useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  AlertBanner,
  ListRow,
  PageBack,
  PageHeader,
  PageShell,
  Panel,
  PanelTitle,
} from '@/components/ui/page'
import { BreakdownTable } from '@/components/backtests/BreakdownTable'
import { EquityChart } from '@/components/backtests/EquityChart'
import { TradesTable } from '@/components/backtests/TradesTable'
import {
  Disclosure,
  MetricCard,
  TableHead,
  ValidationBadge,
  ValidationSlot,
  tdClass,
  tdRightClass,
} from '@/components/backtests/research-ui'
import { useApiResource } from '@/hooks/use-api-resource'
import { BACKTEST_RUN } from '@/utils/api.routes'
import type { Metrics, RunDetailResponse } from '@/utils/backtest-api.types'
import {
  ciVerdict,
  fmtAmount,
  fmtCI,
  fmtIso,
  fmtNum,
  fmtPct,
  fmtR,
  fmtRatioPct,
  fmtUtc,
  rTone,
} from '@/utils/backtest-format'
import { tableClass, tableRowClass } from '@/utils/ui-classes'

function CiNote({ metrics }: { metrics: Metrics }) {
  const verdict = ciVerdict(metrics.expectancyCI95, metrics.trades)
  const ci = fmtCI(metrics.expectancyCI95)
  const n = `${metrics.trades} trade${metrics.trades === 1 ? '' : 's'}`
  if (verdict === 'no-trades') {
    return (
      <AlertBanner testId="ci-note">
        This run produced no trades, so there is nothing to measure.
      </AlertBanner>
    )
  }
  if (verdict === 'includes-zero') {
    return (
      <AlertBanner testId="ci-note">
        The 95% confidence interval of the expectancy, {ci}, includes 0R. With {n}, this edge is{' '}
        <strong>not statistically distinguishable from zero</strong>: the result could easily be
        luck.
      </AlertBanner>
    )
  }
  if (verdict === 'below-zero') {
    return (
      <AlertBanner testId="ci-note">
        The whole 95% confidence interval of the expectancy, {ci}, is below 0R ({n}): after the
        modelled costs this strategy lost R per trade in this test.
      </AlertBanner>
    )
  }
  return (
    <AlertBanner variant="sky" testId="ci-note">
      The 95% confidence interval of the expectancy, {ci}, is above 0R ({n}). That is in-sample
      only: it still has to survive out-of-sample and walk-forward validation before it means
      anything.
    </AlertBanner>
  )
}

function profitFactorText(m: Metrics): { value: string; sub?: string } {
  if (m.wins > 0 && m.losses === 0) return { value: 'n/a', sub: 'no losing trades' }
  return { value: fmtNum(m.profitFactorR) }
}

export default function BacktestDetail() {
  const { strategyId = '', runId = '' } = useParams()
  const { data, error, notFound, loading } = useApiResource<RunDetailResponse>(
    BACKTEST_RUN(strategyId, runId),
    { errorFallback: 'Failed to load run' },
  )

  const breakdowns = useMemo(() => {
    const m = data?.result.metrics
    if (!m) return null
    return {
      year: m.byYear.map((r) => ({ ...r, key: String(r.year) })),
      symbol: m.bySymbol.map((r) => ({ ...r, key: r.symbol })),
      side: m.bySide.map((r) => ({ ...r, key: r.side })),
    }
  }, [data])

  const tradesNewestFirst = useMemo(
    () => (data ? data.result.trades.slice().sort((a, b) => b.exitTime - a.exitTime) : []),
    [data],
  )

  const back = <PageBack to="/backtests" label="Backtests" />

  if (!data) {
    return (
      <PageShell testId="backtest-detail">
        {back}
        {loading && (
          <Panel>
            <div className="animate-pulse motion-reduce:animate-none space-y-2" aria-busy="true">
              <div className="h-10 rounded-lg bg-neutral-800/60" />
              <div className="h-40 rounded-lg bg-neutral-800/60" />
            </div>
          </Panel>
        )}
        {!loading && (
          <Panel>
            <p className="text-xs text-neutral-400" data-testid="backtest-detail-error">
              {notFound ? `Run ${strategyId}/${runId} not found.` : (error ?? 'Run not available.')}
            </p>
            <Link
              to="/backtests"
              className="text-xs text-sky-400 mt-3 inline-flex items-center min-h-11 hover:text-sky-300"
            >
              Back to backtests
            </Link>
          </Panel>
        )}
      </PageShell>
    )
  }

  const { result, equitySampling, blockedSampling } = data
  const m = result.metrics
  const { costs, risk } = result.spec.config
  const pf = profitFactorText(m)
  const blockedReasons = Object.entries(blockedSampling.byReason).sort((a, b) => b[1] - a[1])

  return (
    <PageShell testId="backtest-detail">
      <PageHeader
        back={back}
        eyebrow={`Backtest · ${result.spec.exchange} · ${result.spec.interval}`}
        title={data.strategyId}
        titleTestId="backtest-title"
        subtitle={`Run ${data.runId} · started ${fmtIso(result.startedAt)} · ${result.spec.start} → ${result.spec.end} (end exclusive) · ${result.spec.symbols.length} symbol${result.spec.symbols.length === 1 ? '' : 's'}`}
        aside={
          <ValidationBadge
            validation={
              data.validation
                ? { ...data.validation, paramsMatch: data.validation.matchesRun.params }
                : null
            }
          />
        }
      />

      <ValidationSlot validation={data.validation} strategyId={data.strategyId} />
      <CiNote metrics={m} />

      <div
        className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3"
        data-testid="headline-metrics"
      >
        <MetricCard
          label="Expectancy (net)"
          value={fmtR(m.expectancyR)}
          sub={`95% CI ${fmtCI(m.expectancyCI95)}`}
          tone={rTone(m.expectancyR)}
          testId="metric-expectancy"
        />
        <MetricCard
          label="Total R"
          value={fmtR(m.totalR)}
          sub={`over ${m.trades} trades`}
          tone={rTone(m.totalR)}
        />
        <MetricCard
          label="Max drawdown"
          value={fmtPct(m.maxDrawdownPct)}
          sub={`${fmtNum(m.maxDrawdownR)}R peak to trough`}
          tone="text-red-300"
        />
        <MetricCard
          label="Worst 20 trades"
          value={fmtR(m.worst20TradeR)}
          sub={`longest losing streak ${m.longestLosingStreak}`}
          tone={rTone(m.worst20TradeR)}
        />
        <MetricCard
          label="Trades"
          value={String(m.trades)}
          sub={`${m.wins} wins · ${m.losses} losses`}
        />
        <MetricCard
          label="Win rate"
          value={fmtRatioPct(m.winRate)}
          sub={`avg win ${fmtR(m.avgWinR)} · avg loss ${fmtR(m.avgLossR)}`}
        />
        <MetricCard
          label="Profit factor (R)"
          value={pf.value}
          sub={pf.sub ?? `payoff ${fmtNum(m.payoffRatio)}`}
        />
        <MetricCard
          label="Sharpe / Sortino"
          value={`${fmtNum(m.sharpe)} / ${fmtNum(m.sortino)}`}
          sub={`exposure ${fmtRatioPct(m.exposure)} · avg ${fmtNum(m.avgBarsHeld, 1)} bars held`}
        />
      </div>
      <p className="text-[10px] text-neutral-500 -mt-2 px-0.5 tabular-nums">
        Net return on the {fmtAmount(risk.initialEquity)} simulated account:{' '}
        {fmtPct(m.returnPct, true)} ({fmtAmount(m.netPnl, true)}) at {fmtNum(risk.riskPct)}% risk
        per trade, {risk.compounding ? 'compounding' : 'not compounding'}. Hypothetical; costs are
        modelled, not measured.
      </p>

      <Panel>
        <PanelTitle
          aside={
            equitySampling.downsampled ? (
              <span className="text-[10px] text-neutral-500" data-testid="equity-sampling-note">
                {equitySampling.note}
              </span>
            ) : (
              <span className="text-[10px] text-neutral-500 tabular-nums">
                {equitySampling.originalPoints} points
              </span>
            )
          }
        >
          Equity curve (simulated account)
        </PanelTitle>
        {result.equity.length >= 2 ? (
          <EquityChart points={result.equity} initialEquity={risk.initialEquity} />
        ) : (
          <p className="text-xs text-neutral-500">Not enough equity points to draw a curve.</p>
        )}
      </Panel>

      {breakdowns && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 md:gap-4">
          <Panel flush>
            <div className="px-3 pt-3 md:px-4">
              <PanelTitle>By year</PanelTitle>
            </div>
            <BreakdownTable keyLabel="Year" rows={breakdowns.year} testId="by-year" />
          </Panel>
          <Panel flush>
            <div className="px-3 pt-3 md:px-4">
              <PanelTitle>By symbol</PanelTitle>
            </div>
            <BreakdownTable keyLabel="Symbol" rows={breakdowns.symbol} testId="by-symbol" />
          </Panel>
          <Panel flush>
            <div className="px-3 pt-3 md:px-4">
              <PanelTitle>By side</PanelTitle>
            </div>
            <BreakdownTable keyLabel="Side" rows={breakdowns.side} testId="by-side" />
          </Panel>
        </div>
      )}

      <Panel flush>
        <div className="px-3 pt-3 md:px-4">
          <PanelTitle
            aside={<span className="text-[10px] text-neutral-500">newest exit first</span>}
          >
            Trades
          </PanelTitle>
        </div>
        <TradesTable trades={tradesNewestFirst} />
      </Panel>

      <Panel>
        <PanelTitle
          aside={
            blockedSampling.truncated ? (
              <span className="text-[10px] text-neutral-500 tabular-nums">
                last {blockedSampling.returned} of {blockedSampling.total} rows sent; counts cover
                all
              </span>
            ) : undefined
          }
        >
          Blocked signals ({blockedSampling.total})
        </PanelTitle>
        {blockedReasons.length === 0 ? (
          <p className="text-xs text-neutral-500">No signals were blocked.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5" data-testid="blocked-reasons">
            {blockedReasons.map(([reason, count]) => (
              <span
                key={reason}
                className="rounded-md border border-neutral-800 bg-neutral-950/60 px-2 py-1 text-[11px] text-neutral-300 tabular-nums"
              >
                {reason} <span className="text-neutral-500">×{count}</span>
              </span>
            ))}
          </div>
        )}
      </Panel>

      <Panel flush>
        <div className="px-3 pt-3 md:px-4">
          <PanelTitle
            aside={
              <span className="text-[10px] text-neutral-500 font-mono">
                data hash {result.dataHash.slice(0, 12)}…
              </span>
            }
          >
            Data quality
          </PanelTitle>
        </div>
        {result.dataQuality.length === 0 ? (
          <p className="text-xs text-neutral-500 px-3 pb-3 md:px-4">
            No data-quality report stored with this run.
          </p>
        ) : (
          <div className="overflow-x-auto" data-testid="data-quality">
            <table className={tableClass}>
              <TableHead
                columns={[
                  { label: 'Check' },
                  { label: 'Series' },
                  { label: 'First bar' },
                  { label: 'Last bar' },
                  { label: 'Bars', right: true },
                  { label: 'Missing', right: true },
                  { label: 'Gaps', right: true },
                  { label: 'Dupes', right: true },
                  { label: 'Out of order', right: true },
                  { label: 'Zero vol', right: true },
                  { label: 'Problems' },
                ]}
              />
              <tbody>
                {result.dataQuality.map((q) => (
                  <tr key={`${q.exchange}-${q.symbol}-${q.interval}`} className={tableRowClass}>
                    <td
                      className={`${tdClass} font-semibold ${q.ok ? 'text-emerald-400' : 'text-red-400'}`}
                    >
                      {q.ok ? 'OK' : 'FAIL'}
                    </td>
                    <td className={`${tdClass} text-neutral-200`}>
                      {q.exchange} {q.symbol} {q.interval}
                    </td>
                    <td className={`${tdClass} text-neutral-400`}>{fmtUtc(q.firstOpenTime)}</td>
                    <td className={`${tdClass} text-neutral-400`}>{fmtUtc(q.lastOpenTime)}</td>
                    <td className={tdRightClass}>{q.bars}</td>
                    <td className={tdRightClass}>{q.missingBars}</td>
                    <td className={tdRightClass}>{q.gaps.length}</td>
                    <td className={tdRightClass}>{q.duplicates}</td>
                    <td className={tdRightClass}>{q.outOfOrder}</td>
                    <td className={tdRightClass}>{q.zeroVolumeBars}</td>
                    <td className={`${tdClass} whitespace-normal min-w-[12rem] text-neutral-400`}>
                      {q.problems.length ? q.problems.join('; ') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4" data-testid="run-config">
        <Panel>
          <PanelTitle>Costs</PanelTitle>
          <ListRow label="Taker fee / side">{fmtNum(costs.takerFeePct, 3)}%</ListRow>
          <ListRow label="Maker fee / side">{fmtNum(costs.makerFeePct, 3)}%</ListRow>
          <ListRow label="Entry slippage">{fmtNum(costs.slippageBps, 1)} bps</ListRow>
          <ListRow label="Stop-exit slippage">{fmtNum(costs.stopSlippageBps, 1)} bps</ListRow>
        </Panel>
        <Panel>
          <PanelTitle>Risk</PanelTitle>
          <ListRow label="Initial equity">{fmtAmount(risk.initialEquity)}</ListRow>
          <ListRow label="Risk per trade">{fmtNum(risk.riskPct)}%</ListRow>
          <ListRow label="Compounding">{risk.compounding ? 'yes' : 'no'}</ListRow>
          <ListRow label="Max concurrent">{risk.maxConcurrentPositions}</ListRow>
          <ListRow label="Losses / day limit">{risk.maxLossesPerDay || 'off'}</ListRow>
          <ListRow label="Cooldown after loss">{risk.cooldownBarsAfterLoss} bars</ListRow>
          <ListRow label="Shorts">{risk.allowShorts ? 'allowed' : 'blocked (signal only)'}</ListRow>
          <ListRow label="Max notional">{fmtNum(risk.maxNotionalPct, 0)}% of equity</ListRow>
        </Panel>
        <Panel>
          <PanelTitle>Strategy parameters</PanelTitle>
          {Object.keys(result.spec.params).length === 0 ? (
            <p className="text-xs text-neutral-500">No parameters.</p>
          ) : (
            Object.entries(result.spec.params).map(([k, v]) => (
              <ListRow key={k} label={k}>
                <span className="font-mono text-neutral-200">{String(v)}</span>
              </ListRow>
            ))
          )}
          <ListRow label="Symbols">
            <span className="text-neutral-300 whitespace-normal text-right">
              {result.spec.symbols.join(', ')}
            </span>
          </ListRow>
          <ListRow label="Run time">{fmtNum(result.durationMs / 1000, 1)} s</ListRow>
        </Panel>
      </div>

      <Disclosure
        title={`Raw report.md${data.reportTruncated ? ' (truncated)' : ''}`}
        testId="raw-report"
      >
        {data.report === null ? (
          <p className="text-xs text-neutral-500 px-3 py-3 md:px-4">This run has no report.md.</p>
        ) : (
          <pre className="max-h-[32rem] overflow-auto px-3 py-3 md:px-4 text-[11px] leading-relaxed text-neutral-300 whitespace-pre-wrap font-mono">
            {data.report}
          </pre>
        )}
      </Disclosure>
    </PageShell>
  )
}
