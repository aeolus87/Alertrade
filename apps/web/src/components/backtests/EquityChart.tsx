import { useEffect, useRef } from 'react'
import {
  BaselineSeries,
  createChart,
  type BaselineData,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts'
import { chartOptions } from '@/components/market-chart/chart-theme'
import { seriesPriceFormat } from '@/components/market-chart/chart-price-format'
import type { EquityPoint } from '@/utils/backtest-api.types'

export const EQUITY_CHART_HEIGHT = 300

/** Equity points -> strictly ascending per-second series data (last point wins on a tie). */
export function equityToSeriesData(points: readonly EquityPoint[]): BaselineData<Time>[] {
  const out: BaselineData<Time>[] = []
  for (const p of points) {
    if (!Number.isFinite(p.time) || !Number.isFinite(p.equity)) continue
    const time = Math.floor(p.time / 1000) as UTCTimestamp
    const last = out[out.length - 1]
    if (last && (last.time as number) > time) continue
    if (last && last.time === time) out[out.length - 1] = { time, value: p.equity }
    else out.push({ time, value: p.equity })
  }
  return out
}

/** Equity curve, green above and red below the initial equity. */
export function EquityChart({
  points,
  initialEquity,
}: {
  points: readonly EquityPoint[]
  initialEquity: number
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Baseline'> | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const chart = createChart(el, {
      ...chartOptions(),
      width: el.clientWidth,
      height: EQUITY_CHART_HEIGHT,
    })
    const series = chart.addSeries(BaselineSeries, {
      lineWidth: 2,
      priceFormat: seriesPriceFormat(2),
      topLineColor: '#34d399',
      topFillColor1: 'rgba(52, 211, 153, 0.22)',
      topFillColor2: 'rgba(52, 211, 153, 0.02)',
      bottomLineColor: '#f87171',
      bottomFillColor1: 'rgba(248, 113, 113, 0.02)',
      bottomFillColor2: 'rgba(248, 113, 113, 0.22)',
    })
    chartRef.current = chart
    seriesRef.current = series
    const ro = new ResizeObserver(() => chart.applyOptions({ width: el.clientWidth }))
    ro.observe(el)
    return () => {
      ro.disconnect()
      chart.remove()
      chartRef.current = null
      seriesRef.current = null
    }
  }, [])

  useEffect(() => {
    const series = seriesRef.current
    const chart = chartRef.current
    if (!series || !chart) return
    series.applyOptions({ baseValue: { type: 'price', price: initialEquity } })
    series.setData(equityToSeriesData(points))
    chart.timeScale().fitContent()
  }, [points, initialEquity])

  return (
    <div
      ref={containerRef}
      className="w-full"
      style={{ height: EQUITY_CHART_HEIGHT }}
      data-testid="equity-chart"
      role="img"
      aria-label="Equity curve"
    />
  )
}
