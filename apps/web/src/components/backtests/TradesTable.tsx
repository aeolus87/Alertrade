import { useState } from 'react'
import type { Trade } from '@/utils/backtest-api.types'
import { fmtAmount, fmtPrice, fmtR, fmtUtc, rTone } from '@/utils/backtest-format'
import { tableClass, tableRowClass } from '@/utils/ui-classes'
import { Pager, TableHead, tdClass, tdRightClass } from './research-ui'

export const TRADES_PAGE_SIZE = 50

const COLUMNS = [
  { label: 'Symbol' },
  { label: 'Side' },
  { label: 'R', right: true, title: 'Net R-multiple: netPnl / (riskPerUnit × qty)' },
  { label: 'Exit reason' },
  { label: 'Entry time' },
  { label: 'Entry', right: true },
  { label: 'Stop', right: true, title: 'Initial stop' },
  { label: 'Target', right: true },
  { label: 'Exit time' },
  { label: 'Exit', right: true },
  { label: 'MAE R', right: true, title: 'Max adverse excursion' },
  { label: 'MFE R', right: true, title: 'Max favourable excursion' },
  { label: 'Bars', right: true },
  { label: 'Fees', right: true },
  { label: 'Net P&L', right: true, title: 'Quote currency, after fees and slippage' },
  { label: 'Tag' },
]

/** Client-side paginated trade list (trades are shown in the order given). */
export function TradesTable({
  trades,
  testId = 'trades-table',
}: {
  trades: readonly Trade[]
  testId?: string
}) {
  const [page, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(trades.length / TRADES_PAGE_SIZE))
  const current = Math.min(page, pages)
  const rows = trades.slice((current - 1) * TRADES_PAGE_SIZE, current * TRADES_PAGE_SIZE)

  if (trades.length === 0) {
    return <p className="text-xs text-neutral-500 px-3 py-4">No closed trades.</p>
  }

  return (
    <div data-testid={testId}>
      <div className="overflow-x-auto">
        <table className={tableClass}>
          <TableHead columns={COLUMNS} />
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} className={tableRowClass}>
                <td className={`${tdClass} font-medium text-neutral-100`}>{t.symbol}</td>
                <td
                  className={`${tdClass} ${t.side === 'long' ? 'text-emerald-300' : 'text-red-300'}`}
                >
                  {t.side}
                </td>
                <td className={`${tdRightClass} font-semibold ${rTone(t.rMultiple)}`}>
                  {fmtR(t.rMultiple)}
                </td>
                <td className={`${tdClass} text-neutral-400`}>{t.exitReason}</td>
                <td className={`${tdClass} text-neutral-400`}>{fmtUtc(t.entryTime)}</td>
                <td className={tdRightClass}>{fmtPrice(t.entryPrice)}</td>
                <td className={`${tdRightClass} text-neutral-400`}>{fmtPrice(t.initialStop)}</td>
                <td className={`${tdRightClass} text-neutral-400`}>
                  {t.target === undefined ? '—' : fmtPrice(t.target)}
                </td>
                <td className={`${tdClass} text-neutral-400`}>{fmtUtc(t.exitTime)}</td>
                <td className={tdRightClass}>{fmtPrice(t.exitPrice)}</td>
                <td className={`${tdRightClass} text-neutral-400`}>{fmtR(t.maeR)}</td>
                <td className={`${tdRightClass} text-neutral-400`}>{fmtR(t.mfeR)}</td>
                <td className={`${tdRightClass} text-neutral-400`}>{t.barsHeld}</td>
                <td className={`${tdRightClass} text-neutral-500`}>{fmtAmount(t.fees)}</td>
                <td className={`${tdRightClass} ${rTone(t.netPnl)}`}>
                  {fmtAmount(t.netPnl, true)}
                </td>
                <td className={`${tdClass} text-neutral-500`}>{t.tag ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-3 pb-2">
        <Pager
          page={current}
          pageSize={TRADES_PAGE_SIZE}
          total={trades.length}
          noun="trades"
          onPage={setPage}
        />
      </div>
    </div>
  )
}
