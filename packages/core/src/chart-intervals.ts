export const CHART_INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d'] as const
export type ChartInterval = (typeof CHART_INTERVALS)[number]

export const CHART_INTERVAL_LABELS: Record<ChartInterval, string> = {
  '1m': '1M',
  '5m': '5M',
  '15m': '15M',
  '1h': '1H',
  '4h': '4H',
  '1d': '1D',
}

/** Candle limits per interval (exchange max 1000) */
export const CHART_LIMITS: Record<ChartInterval, number> = {
  '1m': 1000,
  '5m': 1000,
  '15m': 500,
  '1h': 500,
  '4h': 400,
  '1d': 365,
}

export function isChartInterval(value: string): value is ChartInterval {
  return (CHART_INTERVALS as readonly string[]).includes(value)
}

export function normalizeChartInterval(interval: string): ChartInterval {
  return isChartInterval(interval) ? interval : '1h'
}
