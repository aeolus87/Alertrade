import type { LadderEntryResult, StrategyMode } from '@alertrade/core'
import type { ChartZoneBand } from '@/components/market-chart/zone-styles'
import type { LadderBandTimeWindow } from './ladder-band-window'

export type LadderChartLevelKind = 'sl' | 'tp' | 'avg' | 'entry' | 'price'

export type LadderChartLevel = {
  kind: LadderChartLevelKind
  price: number
  title: string
  color: string
  lineStyle: 0 | 1 | 2 | 3 | 4
  lineWidth: 1 | 2 | 3 | 4
  axisLabelVisible: boolean
}

/** Min vertical gap between right-axis labels as a fraction of the visible price span. */
const AXIS_LABEL_MIN_GAP_RATIO = 0.04

function priceSpan(prices: number[]): number {
  if (prices.length === 0) return 1
  const lo = Math.min(...prices)
  const hi = Math.max(...prices)
  return hi - lo || lo * 0.01 || 1
}

/** Keep SL/TP/avg labels readable — entry lines stay on chart without axis tags. */
export function resolveAxisLabels(
  levels: LadderChartLevel[],
  currentPrice?: number,
): LadderChartLevel[] {
  const minGap = priceSpan([
    ...levels.map((l) => l.price),
    ...(currentPrice != null && currentPrice > 0 ? [currentPrice] : []),
  ]) * AXIS_LABEL_MIN_GAP_RATIO

  const priority: LadderChartLevelKind[] = ['sl', 'tp', 'price', 'avg']
  const byKind = new Map(levels.map((l) => [l.kind, l]))
  const placed: number[] = []

  if (currentPrice != null && currentPrice > 0) {
    placed.push(currentPrice)
  }

  const visible = new Set<LadderChartLevelKind>()

  for (const kind of priority) {
    const level = byKind.get(kind)
    if (!level || kind === 'entry') continue

    const crowded = placed.some((p) => Math.abs(p - level.price) < minGap)
    if (!crowded) {
      visible.add(kind)
      placed.push(level.price)
    }
  }

  return levels.map((level) => ({
    ...level,
    axisLabelVisible: level.kind === 'entry' ? false : visible.has(level.kind),
  }))
}

function withWindow(band: ChartZoneBand, window: LadderBandTimeWindow): ChartZoneBand {
  return { ...band, timeFrom: window.timeFrom, timeTo: window.timeTo }
}

export function buildEntryRangeBand(
  rangeStart: number,
  rangeEnd: number,
  window: LadderBandTimeWindow,
): ChartZoneBand {
  return withWindow(
    {
      low: Math.min(rangeStart, rangeEnd),
      high: Math.max(rangeStart, rangeEnd),
      label: 'Entry range',
      fill: 'rgba(56, 189, 248, 0.06)',
      border: 'rgba(56, 189, 248, 0.28)',
    },
    window,
  )
}

/** Red SL / green TP zones from avg entry — TradingView position tool style. */
export function buildSlTpBands(
  mode: StrategyMode,
  avgEntry: number,
  stopLoss: number,
  takeProfit: number,
  window: LadderBandTimeWindow,
): ChartZoneBand[] {
  if (mode === 'short') {
    return [
      withWindow(
        {
          low: avgEntry,
          high: stopLoss,
          label: 'Stop loss',
          fill: 'rgba(248, 113, 113, 0.22)',
          border: 'rgba(248, 113, 113, 0.45)',
        },
        window,
      ),
      withWindow(
        {
          low: takeProfit,
          high: avgEntry,
          label: 'Take profit',
          fill: 'rgba(52, 211, 153, 0.22)',
          border: 'rgba(52, 211, 153, 0.45)',
        },
        window,
      ),
    ]
  }

  return [
    withWindow(
      {
        low: stopLoss,
        high: avgEntry,
        label: 'Stop loss',
        fill: 'rgba(248, 113, 113, 0.22)',
        border: 'rgba(248, 113, 113, 0.45)',
      },
      window,
    ),
    withWindow(
      {
        low: avgEntry,
        high: takeProfit,
        label: 'Take profit',
        fill: 'rgba(52, 211, 153, 0.22)',
        border: 'rgba(52, 211, 153, 0.45)',
      },
      window,
    ),
  ]
}

export function buildLadderChartLevels(
  mode: StrategyMode,
  stopLoss: number,
  takeProfit: number,
  entries: LadderEntryResult[],
  avgEntry: number,
  currentPrice?: number,
): LadderChartLevel[] {
  const side = mode === 'short' ? 'Short' : 'Long'

  const levels: LadderChartLevel[] = [
    {
      kind: 'sl',
      price: stopLoss,
      title: 'SL',
      color: '#f87171',
      lineStyle: 0,
      lineWidth: 2,
      axisLabelVisible: true,
    },
    {
      kind: 'tp',
      price: takeProfit,
      title: 'TP',
      color: '#34d399',
      lineStyle: 0,
      lineWidth: 2,
      axisLabelVisible: true,
    },
    {
      kind: 'avg',
      price: avgEntry,
      title: 'Avg',
      color: '#fbbf24',
      lineStyle: 2,
      lineWidth: 1,
      axisLabelVisible: true,
    },
  ]

  for (const entry of entries) {
    levels.push({
      kind: 'entry',
      price: entry.price,
      title: `${side} ${entry.index}`,
      color: '#94a3b8',
      lineStyle: 2,
      lineWidth: 1,
      axisLabelVisible: false,
    })
  }

  if (currentPrice != null && currentPrice > 0) {
    levels.push({
      kind: 'price',
      price: currentPrice,
      title: 'Now',
      color: '#e5e5e5',
      lineStyle: 1,
      lineWidth: 1,
      axisLabelVisible: true,
    })
  }

  return resolveAxisLabels(levels, currentPrice)
}
