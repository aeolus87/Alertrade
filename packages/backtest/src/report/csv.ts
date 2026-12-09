/** CSV exports of a run's trades and equity curve (RFC 4180 quoting, ISO-8601 UTC times). */
import type { EquityPoint, Trade } from '../types.js'

function cell(value: string | number | undefined): string {
  if (value === undefined) return ''
  const text = typeof value === 'number' ? (Number.isFinite(value) ? String(value) : '') : value
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

const iso = (t: number) => new Date(t).toISOString()

const TRADE_COLUMNS = [
  'id',
  'symbol',
  'side',
  'tag',
  'signalTime',
  'entryTime',
  'entryPrice',
  'qty',
  'initialStop',
  'target',
  'exitTime',
  'exitPrice',
  'exitReason',
  'riskPerUnit',
  'grossPnl',
  'fees',
  'netPnl',
  'rMultiple',
  'barsHeld',
  'maeR',
  'mfeR',
] as const

export function tradesCsv(trades: readonly Trade[]): string {
  const lines = [TRADE_COLUMNS.join(',')]
  for (const t of trades) {
    lines.push(
      [
        t.id,
        t.symbol,
        t.side,
        t.tag,
        iso(t.signalTime),
        iso(t.entryTime),
        t.entryPrice,
        t.qty,
        t.initialStop,
        t.target,
        iso(t.exitTime),
        t.exitPrice,
        t.exitReason,
        t.riskPerUnit,
        t.grossPnl,
        t.fees,
        t.netPnl,
        t.rMultiple,
        t.barsHeld,
        t.maeR,
        t.mfeR,
      ]
        .map(cell)
        .join(','),
    )
  }
  return `${lines.join('\n')}\n`
}

export function equityCsv(equity: readonly EquityPoint[]): string {
  const lines = ['time,equity']
  for (const p of equity) lines.push(`${iso(p.time)},${cell(p.equity)}`)
  return `${lines.join('\n')}\n`
}
