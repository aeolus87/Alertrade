import type { NewsRisk } from '@/hooks/use-market-structure'

function hoursAway(time: number): string {
  const diffMs = time - Date.now()
  if (diffMs <= 0) return 'now'
  const hours = diffMs / 3_600_000
  if (hours < 1) return `${Math.round(hours * 60)}m`
  return `${Math.round(hours)}h`
}

export function NewsRiskBadge({ newsRisk }: { newsRisk?: NewsRisk }) {
  if (!newsRisk || !newsRisk.available || newsRisk.level === 'none') return null

  const high = newsRisk.level === 'high'
  const tone = high
    ? 'border-red-900/50 bg-red-950/30 text-red-300'
    : 'border-amber-900/50 bg-amber-950/25 text-amber-300/90'
  const next = newsRisk.nextHighImpact

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-medium ${tone}`}
      data-testid="news-risk-badge"
      title={next ? `${next.title} (${next.country})` : 'High-impact event window'}
    >
      <span className="uppercase tracking-wide">{high ? 'News risk' : 'News watch'}</span>
      {next && (
        <span className="text-neutral-400">
          {next.country} · {hoursAway(next.time)}
        </span>
      )}
    </span>
  )
}
