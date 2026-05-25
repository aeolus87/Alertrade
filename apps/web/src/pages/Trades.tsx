import { paperTradePnl, type PaperTradePlan } from '@alertrade/core'
import { PageHeader, PageShell, Panel, EmptyState } from '@/components/ui/page'
import { usePaperTradesStore } from '@/stores/paper-trades.store'
import { fmtUsd } from '@/pages/ladder-format'
import { panelClass } from '@/utils/ui-classes'
import { useEffect } from 'react'
import { Link } from 'react-router-dom'

const STATUS_LABELS: Record<PaperTradePlan['status'], string> = {
  pending: 'Pending',
  active: 'Active',
  stopped: 'SL Hit',
  completed: 'TP Hit',
  cancelled: 'Cancelled',
}

const STATUS_DOT: Record<PaperTradePlan['status'], string> = {
  pending: 'bg-neutral-500',
  active: 'bg-sky-400',
  stopped: 'bg-red-400',
  completed: 'bg-emerald-400',
  cancelled: 'bg-neutral-600',
}

export default function Trades() {
  const trades = usePaperTradesStore((s) => s.trades)
  const loading = usePaperTradesStore((s) => s.loading)
  const fetchTrades = usePaperTradesStore((s) => s.fetchTrades)
  const source = usePaperTradesStore((s) => s.source)

  useEffect(() => {
    void fetchTrades()
  }, [fetchTrades])

  const active = trades.filter((t) => t.status === 'pending' || t.status === 'active')
  const closed = trades.filter((t) => t.status !== 'pending' && t.status !== 'active')

  return (
    <PageShell testId="trades-page">
      <PageHeader
        eyebrow="Paper trading"
        title="Trade plans"
        subtitle={
          source === 'local'
            ? 'Stored locally — sign in to sync'
            : `${trades.length} plan${trades.length === 1 ? '' : 's'}`
        }
      />

      {loading && trades.length === 0 && (
        <Panel>
          <div className="animate-pulse motion-reduce:animate-none space-y-2" aria-busy="true">
            <div className="h-10 rounded-lg bg-neutral-800/60" />
            <div className="h-10 rounded-lg bg-neutral-800/60" />
          </div>
        </Panel>
      )}

      {!loading && trades.length === 0 && (
        <EmptyState>
          No paper plans yet. Use the{' '}
          <Link to="/ladder" className="text-sky-400 hover:text-sky-300 underline-offset-2 hover:underline">
            ladder simulator
          </Link>{' '}
          and save a plan to track fills here.
        </EmptyState>
      )}

      {active.length > 0 && (
        <section>
          <h2 className="text-[10px] uppercase tracking-wide text-neutral-500 mb-2 px-0.5 font-semibold">Active</h2>
          <div className={`${panelClass} overflow-hidden divide-y divide-neutral-800/60`}>
            {active.map((t) => (
              <TradeRow key={t.id} trade={t} />
            ))}
          </div>
        </section>
      )}

      {closed.length > 0 && (
        <section>
          <h2 className="text-[10px] uppercase tracking-wide text-neutral-500 mb-2 px-0.5 font-semibold">Closed</h2>
          <div className={`${panelClass} overflow-hidden divide-y divide-neutral-800/60`}>
            {closed.map((t) => (
              <TradeRow key={t.id} trade={t} />
            ))}
          </div>
        </section>
      )}
    </PageShell>
  )
}

function TradeRow({ trade }: { trade: PaperTradePlan }) {
  const filled = trade.entries.filter((e) => e.filled).length
  const pnl = paperTradePnl(trade, trade.entries.find((e) => e.filled)?.price ?? trade.rangeStart)
  const pnlPositive = pnl.total >= 0

  return (
    <Link
      to={`/trades/${trade.id}`}
      className="flex items-center justify-between gap-3 px-3 py-3 hover:bg-neutral-800/30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500/30 min-h-11"
      data-testid={`trade-row-${trade.id}`}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-neutral-100">{trade.symbol}</span>
          <span
            className={`rounded border px-1.5 py-px text-[10px] uppercase font-medium ${
              trade.mode === 'long'
                ? 'border-emerald-800/50 bg-emerald-950/30 text-emerald-300'
                : 'border-red-800/50 bg-red-950/30 text-red-300'
            }`}
          >
            {trade.mode}
          </span>
        </div>
        <p className="text-[11px] text-neutral-500 mt-0.5 tabular-nums">
          {filled}/{trade.entries.length} entries · P&L{' '}
          <span className={pnlPositive ? 'text-emerald-400' : 'text-red-400'}>{fmtUsd(pnl.total)}</span>
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[trade.status]}`} aria-hidden />
        <span className="text-[10px] font-medium text-neutral-400">{STATUS_LABELS[trade.status]}</span>
        <span className="text-neutral-600" aria-hidden>
          →
        </span>
      </div>
    </Link>
  )
}
