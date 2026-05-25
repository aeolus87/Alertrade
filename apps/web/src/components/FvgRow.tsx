import { formatZoneRange, fvgStatusLabel, type FairValueGap } from '@alertrade/core'

export function FvgRow({ fvg, testId }: { fvg: FairValueGap; testId: string }) {
  const dir = fvg.direction === 'bullish' ? 'Bullish' : 'Bearish'
  const open = fvg.status === 'unmitigated'

  return (
    <div
      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 py-1.5 border-b border-neutral-800/50 last:border-0 text-xs"
      data-testid={testId}
    >
      <span className="text-[10px] uppercase tracking-wide text-neutral-500">
        {fvg.timeframe.toUpperCase()} {dir} FVG
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-neutral-100 font-medium tabular-nums">
          {formatZoneRange(fvg.low, fvg.high)}
        </span>
        <span
          className={`text-xs rounded-full border px-2 py-0.5 ${
            open
              ? 'border-violet-600/40 text-violet-300'
              : 'border-neutral-700 text-neutral-500'
          }`}
        >
          {fvgStatusLabel(fvg.status)}
        </span>
        <span className="text-xs text-neutral-500">{fvg.ageBars} bars ago</span>
      </div>
    </div>
  )
}

export function formatFvgSummary(fvg: FairValueGap): string {
  return `${fvg.timeframe.toUpperCase()} ${fvg.direction} ${formatZoneRange(fvg.low, fvg.high)}`
}
