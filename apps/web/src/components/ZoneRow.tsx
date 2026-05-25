import { formatPrice } from '@/utils/format'
import { zoneStrengthLabel, type SrZone } from '@alertrade/core'

export function formatZoneRange(low: number, high: number): string {
  if (Math.abs(low - high) / low < 0.002) return `$${formatPrice(low)}`
  return `$${formatPrice(low)} – $${formatPrice(high)}`
}

export function ZoneRow({
  label,
  zone,
  testId,
}: {
  label: string
  zone: SrZone | null
  testId: string
}) {
  if (!zone) return null

  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 py-1.5 border-b border-neutral-800/50 last:border-0 text-xs" data-testid={testId}>
      <span className="text-[10px] uppercase tracking-wide text-neutral-500">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-neutral-100 font-medium tabular-nums">
          {formatZoneRange(zone.low, zone.high)}
        </span>
        <span className="text-[10px] text-neutral-500">
          {zone.touchCount} touches · {zoneStrengthLabel(zone.strength)}
        </span>
        <span className="text-[10px] rounded border border-neutral-700 px-1.5 py-px text-neutral-400">
          {zone.strength}% strength
        </span>
      </div>
    </div>
  )
}
