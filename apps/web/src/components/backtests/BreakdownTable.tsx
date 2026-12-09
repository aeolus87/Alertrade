import type { BreakdownRow } from '@/utils/backtest-api.types'
import { fmtR, fmtRatioPct, rTone } from '@/utils/backtest-format'
import { tableClass, tableRowClass } from '@/utils/ui-classes'
import { TableHead, tdClass, tdRightClass } from './research-ui'

/** By-year / by-symbol / by-side table: trades, total R, expectancy R, win rate. */
export function BreakdownTable({
  keyLabel,
  rows,
  testId,
}: {
  keyLabel: string
  rows: Array<BreakdownRow & { key: string }>
  testId?: string
}) {
  if (rows.length === 0) return <p className="text-xs text-neutral-500 px-3 py-4">No trades.</p>
  return (
    <div className="overflow-x-auto" data-testid={testId}>
      <table className={tableClass}>
        <TableHead
          columns={[
            { label: keyLabel },
            { label: 'Trades', right: true },
            { label: 'Expectancy', right: true },
            { label: 'Total R', right: true },
            { label: 'Win rate', right: true },
          ]}
        />
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={tableRowClass}>
              <td className={`${tdClass} font-medium text-neutral-100`}>{r.key}</td>
              <td className={tdRightClass}>{r.trades}</td>
              <td className={`${tdRightClass} ${rTone(r.expectancyR)}`}>{fmtR(r.expectancyR)}</td>
              <td className={`${tdRightClass} ${rTone(r.totalR)}`}>{fmtR(r.totalR)}</td>
              <td className={tdRightClass}>{fmtRatioPct(r.winRate)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
