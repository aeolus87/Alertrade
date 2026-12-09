/** Plain-text views of a universe file: one line per quarter, and window statistics. */
import type { UniverseDocument, UniverseQuarter } from './build.js'
import { parseSegmentKey } from './segments.js'

export interface UniverseWindowStats {
  quarters: number
  averageMembers: number
  minMembers: number
  maxMembers: number
  /** Distinct listings (segment keys) and distinct tickers that were members in the window. */
  distinctListings: number
  distinctSymbols: number
  /** Member listings whose data ended (delisted or halted > 3 days) inside the window. */
  endedInWindow: Array<{ key: string; lastDate: string; quarters: string[] }>
  /** Every member listing with the quarters it was a member in. */
  memberQuarters: Record<string, string[]>
}

/** { '2019-Q1': 'BTCUSDT ETHUSDT …' } (members by rank) for the quarters overlapping [start, end). */
export function membershipByQuarter(
  doc: UniverseDocument,
  start: number,
  end: number,
): Record<string, string> {
  return Object.fromEntries(
    quartersInWindow(doc, start, end).map((q) => [q.label, q.members.map((m) => m.key).join(' ')]),
  )
}

export function quartersInWindow(
  doc: UniverseDocument,
  start: number,
  end: number,
): UniverseQuarter[] {
  return doc.quarters.filter((q) => q.startMs < end && q.endMs > start)
}

export function windowStats(
  doc: UniverseDocument,
  start: number,
  end: number,
): UniverseWindowStats {
  const quarters = quartersInWindow(doc, start, end)
  const memberQuarters: Record<string, string[]> = {}
  for (const q of quarters) for (const m of q.members) (memberQuarters[m.key] ??= []).push(q.label)
  const keys = Object.keys(memberQuarters).sort()
  const segments = new Map(doc.segments.map((s) => [s.key, s]))
  const endedInWindow = keys
    .map((key) => ({ key, seg: segments.get(key) }))
    .filter(({ seg }) => seg !== undefined && seg.ended && seg.last >= start && seg.last < end)
    .map(({ key, seg }) => ({ key, lastDate: seg?.lastDate ?? '', quarters: memberQuarters[key] }))
  const counts = quarters.map((q) => q.members.length)
  return {
    quarters: quarters.length,
    averageMembers: counts.length ? counts.reduce((a, b) => a + b, 0) / counts.length : 0,
    minMembers: counts.length ? Math.min(...counts) : 0,
    maxMembers: counts.length ? Math.max(...counts) : 0,
    distinctListings: keys.length,
    distinctSymbols: new Set(keys.map((k) => parseSegmentKey(k).symbol)).size,
    endedInWindow,
    memberQuarters,
  }
}

const strip = (k: string) => k.replace(/USDT(#\d+)?$/, (_m, seg: string | undefined) => seg ?? '')

/** One line per quarter: members, eligible, joins, leaves, listings that ended during it. */
export function renderQuarterLines(doc: UniverseDocument, start?: number, end?: number): string[] {
  const quarters =
    start === undefined || end === undefined ? doc.quarters : quartersInWindow(doc, start, end)
  return quarters.map((q) => {
    const parts = [
      `${q.label} (${q.start}): ${q.members.length} members of ${q.eligible} eligible`,
      `top: ${q.members
        .slice(0, 5)
        .map((m) => strip(m.key))
        .join(' ')}`,
      `joins ${q.joins.length}${q.joins.length ? ` [${q.joins.map(strip).join(' ')}]` : ''}`,
      `leaves ${q.leaves.length}${q.leaves.length ? ` [${q.leaves.map(strip).join(' ')}]` : ''}`,
    ]
    if (q.endedDuringQuarter.length)
      parts.push(`listing ended during quarter: ${q.endedDuringQuarter.map(strip).join(' ')}`)
    return parts.join(' · ')
  })
}

export function renderWindowStats(stats: UniverseWindowStats, label: string): string[] {
  return [
    `${label}: ${stats.quarters} quarters · members per quarter avg ${stats.averageMembers.toFixed(1)} (min ${stats.minMembers}, max ${stats.maxMembers}) · ` +
      `${stats.distinctListings} distinct listings (${stats.distinctSymbols} tickers)`,
    `  listings that ended inside the window while or after being members (${stats.endedInWindow.length}): ` +
      (stats.endedInWindow
        .map((e) => `${e.key} (last bar ${e.lastDate}; member ${e.quarters.join(',')})`)
        .join('; ') || 'none'),
  ]
}
