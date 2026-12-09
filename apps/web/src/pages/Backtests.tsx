import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertBanner, EmptyState, PageHeader, PageShell, Panel } from '@/components/ui/page'
import { CommandBlock, ValidationBadge } from '@/components/backtests/research-ui'
import { useApiResource } from '@/hooks/use-api-resource'
import { BACKTESTS } from '@/utils/api.routes'
import type { RunListResponse } from '@/utils/backtest-api.types'
import {
  BACKTEST_RUN_COMMAND,
  ciVerdict,
  defaultSortDir,
  fmtCI,
  fmtIso,
  fmtNum,
  fmtPct,
  fmtR,
  fmtRatioPct,
  fmtSymbols,
  rTone,
  runPath,
  sortRuns,
  type RunSortKey,
  type SortDir,
} from '@/utils/backtest-format'
import { btnSecondary, tableClass, tableHeadClass, tableRowClass } from '@/utils/ui-classes'

const th = 'px-2 py-1.5 font-medium whitespace-nowrap'
const td = 'px-2 py-1.5 tabular-nums whitespace-nowrap'

function SortHeader({
  label,
  sortKey,
  active,
  dir,
  onSort,
  title,
}: {
  label: string
  sortKey: RunSortKey
  active: boolean
  dir: SortDir
  onSort: (key: RunSortKey) => void
  title?: string
}) {
  return (
    <th
      className={`${th} text-right`}
      scope="col"
      aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      title={title}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 uppercase tracking-wide hover:text-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 rounded ${
          active ? 'text-neutral-100' : ''
        }`}
        data-testid={`sort-${sortKey}`}
      >
        {label}
        <span aria-hidden className="text-[9px] w-2">
          {active ? (dir === 'asc' ? '▲' : '▼') : ''}
        </span>
      </button>
    </th>
  )
}

export default function Backtests() {
  const { data, error, loading, refresh } = useApiResource<RunListResponse>(BACKTESTS(), {
    errorFallback: 'Failed to load backtests',
  })
  const [sort, setSort] = useState<{ key: RunSortKey; dir: SortDir }>({
    key: 'startedAt',
    dir: 'desc',
  })

  const runs = useMemo(
    () => sortRuns(data?.runs ?? [], sort.key, sort.dir),
    [data?.runs, sort.key, sort.dir],
  )

  const onSort = (key: RunSortKey) =>
    setSort((s) =>
      s.key === key
        ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: defaultSortDir(key) },
    )

  const header = (key: RunSortKey, label: string, title?: string) => (
    <SortHeader
      label={label}
      sortKey={key}
      active={sort.key === key}
      dir={sort.dir}
      onSort={onSort}
      title={title}
    />
  )

  return (
    <PageShell testId="backtests-page">
      <PageHeader
        eyebrow="Research"
        title="Backtests"
        subtitle={
          data
            ? `${data.runs.length} run${data.runs.length === 1 ? '' : 's'} · read-only view of results/ on the API server`
            : 'Read-only view of results/ on the API server'
        }
        aside={
          <button type="button" className={btnSecondary} onClick={refresh} disabled={loading}>
            Refresh
          </button>
        }
      />

      <AlertBanner testId="backtests-disclaimer">
        A run is <strong>Not validated</strong> until its strategy has been through{' '}
        <code>pnpm backtest validate</code> (out-of-sample, robustness, placebo, cost checks); the
        Validation column shows the strategy&apos;s latest verdict otherwise. Results are in R
        (multiples of the risk per trade), net of the modelled fees and slippage. Read expectancy
        together with its 95% CI and the trade count.
      </AlertBanner>

      {error && (
        <AlertBanner testId="backtests-error">
          {error}{' '}
          <button type="button" className="underline underline-offset-2" onClick={refresh}>
            Retry
          </button>
        </AlertBanner>
      )}

      {loading && !data && (
        <Panel>
          <div className="animate-pulse motion-reduce:animate-none space-y-2" aria-busy="true">
            <div className="h-8 rounded-lg bg-neutral-800/60" />
            <div className="h-8 rounded-lg bg-neutral-800/60" />
            <div className="h-8 rounded-lg bg-neutral-800/60" />
          </div>
        </Panel>
      )}

      {data && data.unreadable.length > 0 && (
        <AlertBanner testId="backtests-unreadable">
          {data.unreadable.length} run folder{data.unreadable.length === 1 ? '' : 's'} could not be
          read: {data.unreadable.map((u) => `${u.strategyId}/${u.runId} (${u.error})`).join('; ')}
        </AlertBanner>
      )}

      {data && data.runs.length === 0 && (
        <Panel>
          <EmptyState
            testId="backtests-empty"
            action={<CommandBlock command={BACKTEST_RUN_COMMAND} />}
          >
            No backtest runs yet. Create one from the repo root (see{' '}
            <code className="text-neutral-300">pnpm backtest run --help</code> for every flag). The
            server reads <code className="text-neutral-300">results/</code> or{' '}
            <code className="text-neutral-300">$ALERTRADE_RESULTS_DIR</code>.
          </EmptyState>
        </Panel>
      )}

      {runs.length > 0 && (
        <Panel flush>
          <div className="overflow-x-auto">
            <table className={tableClass} data-testid="backtests-table">
              <thead className={tableHeadClass}>
                <tr className="border-b border-neutral-800">
                  <th className={`${th} text-left`} scope="col">
                    Strategy
                  </th>
                  <th className={`${th} text-left`} scope="col">
                    <button
                      type="button"
                      onClick={() => onSort('startedAt')}
                      className={`uppercase tracking-wide hover:text-neutral-200 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 ${
                        sort.key === 'startedAt' ? 'text-neutral-100' : ''
                      }`}
                      data-testid="sort-startedAt"
                    >
                      Run {sort.key === 'startedAt' ? (sort.dir === 'asc' ? '▲' : '▼') : ''}
                    </button>
                  </th>
                  <th className={`${th} text-left`} scope="col">
                    Universe
                  </th>
                  <th className={`${th} text-left`} scope="col">
                    Window
                  </th>
                  <th className={`${th} text-right`} scope="col">
                    Trades
                  </th>
                  {header('expectancyR', 'Expectancy', 'Mean R per trade, net of costs')}
                  <th className={`${th} text-right`} scope="col" title="95% bootstrap CI">
                    95% CI
                  </th>
                  {header('totalR', 'Total R')}
                  {header('maxDrawdownPct', 'Max DD', 'Max drawdown of the equity curve')}
                  <th className={`${th} text-right`} scope="col" title="Profit factor in R">
                    PF
                  </th>
                  <th className={`${th} text-right`} scope="col">
                    Win rate
                  </th>
                  <th
                    className={`${th} text-left`}
                    scope="col"
                    title="Latest pnpm backtest validate verdict for the strategy"
                  >
                    Validation
                  </th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => {
                  const verdict = ciVerdict(r.expectancyCI95, r.trades)
                  return (
                    <tr
                      key={`${r.strategyId}/${r.runId}`}
                      className={tableRowClass}
                      data-testid={`run-row-${r.strategyId}-${r.runId}`}
                    >
                      <td className={td}>
                        <Link
                          to={runPath(r)}
                          className="font-semibold text-neutral-100 hover:text-emerald-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 rounded"
                        >
                          {r.strategyId}
                        </Link>
                      </td>
                      <td className={`${td} text-neutral-400`}>
                        <Link to={runPath(r)} className="hover:text-neutral-200">
                          {fmtIso(r.startedAt)}
                        </Link>
                        <span className="block text-[10px] text-neutral-600">{r.runId}</span>
                      </td>
                      <td className={`${td} text-neutral-400`}>
                        <span className="text-neutral-300">
                          {r.exchange} · {r.interval}
                        </span>
                        <span
                          className="block text-[10px] text-neutral-600"
                          title={r.symbols.join(', ')}
                        >
                          {fmtSymbols(r.symbols)}
                        </span>
                      </td>
                      <td className={`${td} text-neutral-400`}>
                        {r.start} → {r.end}
                      </td>
                      <td className={`${td} text-right`}>{r.trades}</td>
                      <td className={`${td} text-right font-semibold ${rTone(r.expectancyR)}`}>
                        {fmtR(r.expectancyR)}
                      </td>
                      <td
                        className={`${td} text-right text-[10px] ${
                          verdict === 'includes-zero' ? 'text-amber-300/90' : 'text-neutral-500'
                        }`}
                        title={
                          verdict === 'includes-zero'
                            ? 'CI includes 0R: not distinguishable from zero'
                            : undefined
                        }
                      >
                        {fmtCI(r.expectancyCI95)}
                      </td>
                      <td className={`${td} text-right ${rTone(r.totalR)}`}>{fmtR(r.totalR)}</td>
                      <td className={`${td} text-right text-red-300/90`}>
                        {fmtPct(r.maxDrawdownPct)}
                      </td>
                      <td className={`${td} text-right`}>{fmtNum(r.profitFactorR)}</td>
                      <td className={`${td} text-right`}>{fmtRatioPct(r.winRate)}</td>
                      <td className={td}>
                        <ValidationBadge validation={r.validation} compact />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </PageShell>
  )
}
