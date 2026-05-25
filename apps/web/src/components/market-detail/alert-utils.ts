import type { MarketAlert, MarketAlertLevel } from '@alertrade/core'

const LEVEL_ORDER: Record<MarketAlertLevel, number> = {
  watch: 0,
  caution: 1,
  info: 2,
}

export function sortAlerts(alerts: MarketAlert[]): MarketAlert[] {
  return [...alerts].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
}

export function alertLevelClass(level: MarketAlertLevel): string {
  if (level === 'watch') return 'border-emerald-900/50 bg-emerald-950/20 text-emerald-300/90'
  if (level === 'caution') return 'border-amber-900/50 bg-amber-950/20 text-amber-300/90'
  return 'border-neutral-800/80 bg-neutral-900/40 text-neutral-400'
}

export function alertLevelLabel(level: MarketAlertLevel): string {
  if (level === 'watch') return 'Watch'
  if (level === 'caution') return 'Caution'
  return 'Info'
}
