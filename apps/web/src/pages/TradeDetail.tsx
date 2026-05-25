import { paperTradePnl, type PaperTradePlan } from '@alertrade/core'
import { LadderPriceChart } from '@/components/ladder/LadderPriceChart'
import { PageBack, PageShell, Panel, PanelTitle } from '@/components/ui/page'
import { usePaperTrade } from '@/hooks/use-paper-trade'
import { fmtLadderPrice, fmtUsd } from '@/pages/ladder-format'
import { usePaperTradesStore } from '@/stores/paper-trades.store'
import { btnSecondary } from '@/utils/ui-classes'
import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'

const STATUS_LABELS: Record<PaperTradePlan['status'], string> = {
  pending: 'Pending',
  active: 'Active',
  stopped: 'Stopped (SL)',
  completed: 'Completed (TP)',
  cancelled: 'Cancelled',
}

const STATUS_DOT: Record<PaperTradePlan['status'], string> = {
  pending: 'bg-neutral-500',
  active: 'bg-sky-400',
  stopped: 'bg-red-400',
  completed: 'bg-emerald-400',
  cancelled: 'bg-neutral-600',
}

export default function TradeDetail() {
  const { id = '' } = useParams()
  const fetchTrades = usePaperTradesStore((s) => s.fetchTrades)
  const cancelTrade = usePaperTradesStore((s) => s.cancelTrade)
  const trade = usePaperTradesStore((s) => s.getTrade(id))

  useEffect(() => {
    void fetchTrades()
  }, [fetchTrades])

  const { livePrice } = usePaperTrade(trade)
  const price = livePrice ?? trade?.entries.find((e) => e.filled)?.price ?? trade?.rangeStart ?? 0
  const pnl = trade ? paperTradePnl(trade, price) : null

  if (!trade) {
    return (
      <PageShell testId="trade-detail">
        <PageBack to="/trades" label="Trades" />
        <Panel>
          <p className="text-xs text-neutral-400">Trade not found.</p>
          <Link to="/trades" className="text-xs text-sky-400 mt-3 inline-flex items-center min-h-11 hover:text-sky-300">
            Back to trades
          </Link>
        </Panel>
      </PageShell>
    )
  }

  const ladderEntries = trade.entries.map((e) => ({
    index: e.index,
    price: e.price,
    weight: e.weight,
    entryRisk: 0,
    margin: 0,
    position: 0,
    contracts: 0,
    liqPrice: 0,
    pnlIfSl: 0,
    pnlIfTp: 0,
  }))

  const avgEntry =
    trade.entries.filter((e) => e.filled).reduce((s, e) => s + e.price, 0) /
      Math.max(1, trade.entries.filter((e) => e.filled).length) || trade.rangeStart

  return (
    <PageShell testId="trade-detail">
      <div className="flex items-center justify-between gap-3">
        <PageBack to="/trades" label="Trades" />
        <div
          className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800/80 bg-neutral-900/50 px-2.5 py-1"
          data-testid="trade-status"
        >
          <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[trade.status]}`} aria-hidden />
          <span className="text-[10px] font-medium text-neutral-300">{STATUS_LABELS[trade.status]}</span>
        </div>
      </div>

      <Panel flush>
        <div className="px-3 md:px-4 py-3 border-b border-neutral-800/80">
          <h1 className="text-lg font-semibold text-neutral-50">
            {trade.symbol}{' '}
            <span
              className={`text-xs uppercase font-medium ${
                trade.mode === 'long' ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {trade.mode}
            </span>
          </h1>
          <p className="text-xs text-neutral-400 mt-1 tabular-nums">
            Live{' '}
            <span className="text-neutral-100 font-medium" data-testid="trade-live-price">
              ${fmtLadderPrice(price)}
            </span>
            {pnl && (
              <>
                {' · '}
                P&L{' '}
                <span className={pnl.total >= 0 ? 'text-emerald-400 font-medium' : 'text-red-400 font-medium'}>
                  {fmtUsd(pnl.total)}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="p-1">
          <LadderPriceChart
            bridge={{
              symbol: trade.symbol,
              exchange: 'mexc',
              tradingViewSymbol: `MEXC:${trade.symbol}`,
              chartInterval: trade.chartInterval,
              lastPrice: price,
              changePct: 0,
              confidence: trade.bridgeSnapshot?.confidence ?? 0,
              trends: { '1d': 'ranging', '4h': 'ranging', '1h': 'ranging' },
              sparkline: [],
              prefill: {
                mode: trade.mode,
                rangeStart: trade.rangeStart,
                rangeEnd: trade.rangeEnd,
                stopLoss: trade.stopLoss,
                takeProfit: trade.takeProfit,
              },
              applyFields: 'full',
              conflictingSignals: false,
              structureWarnings: [],
            }}
            mode={trade.mode}
            rangeStart={trade.rangeStart}
            rangeEnd={trade.rangeEnd}
            stopLoss={trade.stopLoss}
            takeProfit={trade.takeProfit}
            entries={ladderEntries}
            avgEntry={avgEntry}
          />
        </div>
      </Panel>

      <Panel testId="entry-checklist">
        <PanelTitle>Entry fills</PanelTitle>
        <ul className="space-y-1.5">
          {trade.entries.map((e) => (
            <li key={e.index} className="text-xs flex justify-between text-neutral-400 py-0.5 tabular-nums">
              <span className={e.filled ? 'text-neutral-200' : ''}>
                {e.filled ? '✓' : '○'} Entry {e.index} @ ${fmtLadderPrice(e.price)}
              </span>
              {e.filledAt && (
                <span className="text-[10px] text-neutral-600">
                  {new Date(e.filledAt).toLocaleTimeString()}
                </span>
              )}
            </li>
          ))}
        </ul>
      </Panel>

      {(trade.status === 'pending' || trade.status === 'active') && (
        <button
          type="button"
          onClick={() => void cancelTrade(trade.id)}
          className={btnSecondary}
          data-testid="cancel-trade-btn"
        >
          Cancel plan
        </button>
      )}
    </PageShell>
  )
}
