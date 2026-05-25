import type { ConfidenceLevel, MarketTrend } from '@alertrade/core'

export const trendLabel: Record<MarketTrend, string> = {
  bullish: 'Bullish',
  bearish: 'Bearish',
  ranging: 'Ranging',
}

export const confidenceLabel: Record<ConfidenceLevel, string> = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
}

export const confidenceStyles: Record<ConfidenceLevel, string> = {
  high: 'bg-emerald-950/50 text-emerald-300 border-emerald-800/60',
  medium: 'bg-amber-950/50 text-amber-300 border-amber-800/60',
  low: 'bg-neutral-900 text-neutral-400 border-neutral-700',
}

export const alertStyles = {
  info: 'border-neutral-700 bg-neutral-900/60 text-neutral-300',
  watch: 'border-amber-700/60 bg-amber-950/40 text-amber-200',
  caution: 'border-orange-700/60 bg-orange-950/40 text-orange-200',
} as const
