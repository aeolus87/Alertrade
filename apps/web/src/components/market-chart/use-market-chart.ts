import { useEffect, useRef } from 'react'
import type { Candle, FairValueGap, MarketStructure, OrderBlock } from '@alertrade/core'
import { CandlestickSeries, createChart, type IChartApi, type ISeriesApi } from 'lightweight-charts'
import { buildChartBands } from './chart-bands'
import { priceFormatFromCandles } from './chart-price-format'
import { candlestickOptions, chartOptions } from './chart-theme'
import { trackChartViewport } from './chart-viewport'
import type { ChartInterval } from './chart-intervals'
import { candlesToSeriesData, applyLiveCandleUpdate, candlesWithLiveTail } from './to-candles'
import { ZoneBandsPrimitive } from './zone-bands-primitive'

export const CHART_HEIGHT = 420

export function useMarketChart(
  containerRef: React.RefObject<HTMLDivElement | null>,
  symbol: string,
  interval: ChartInterval,
  candles: Candle[],
  structure: MarketStructure,
  fvgs: FairValueGap[],
  showSr: boolean,
  showFvgs: boolean,
  useTouchSpan: boolean,
  liveCandle?: Candle | null,
  orderBlocks: OrderBlock[] = [],
  showOrderBlocks = false,
) {
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const primitiveRef = useRef<ZoneBandsPrimitive | null>(null)
  const viewportRef = useRef<ReturnType<typeof trackChartViewport> | null>(null)
  const userAdjustedRef = useRef(false)
  const viewportSeedRef = useRef<string | null>(null)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    userAdjustedRef.current = false
    viewportSeedRef.current = null

    const chart = createChart(el, {
      ...chartOptions(),
      width: el.clientWidth,
      height: CHART_HEIGHT,
    })
    const series = chart.addSeries(CandlestickSeries, candlestickOptions())
    const primitive = new ZoneBandsPrimitive()
    series.attachPrimitive(primitive)

    chartRef.current = chart
    seriesRef.current = series
    primitiveRef.current = primitive
    viewportRef.current = trackChartViewport(chart, userAdjustedRef)

    const ro = new ResizeObserver(() => {
      chart.applyOptions({ width: el.clientWidth })
    })
    ro.observe(el)

    return () => {
      viewportRef.current?.dispose()
      viewportRef.current = null
      ro.disconnect()
      chart.remove()
      chartRef.current = null
      seriesRef.current = null
      primitiveRef.current = null
    }
  }, [containerRef])

  useEffect(() => {
    const series = seriesRef.current
    const primitive = primitiveRef.current
    const chart = chartRef.current
    const viewport = viewportRef.current
    if (!series || !primitive || !chart || candles.length === 0) return

    const merged = candlesWithLiveTail(candles, liveCandle)
    series.applyOptions({ priceFormat: priceFormatFromCandles(merged) })
    series.setData(candlesToSeriesData(merged))
    primitive.setBands(
      buildChartBands(structure, fvgs, showSr, showFvgs, useTouchSpan, orderBlocks, showOrderBlocks),
    )

    const seed = `${symbol}:${interval}`
    const seedChanged = viewportSeedRef.current !== seed
    if (seedChanged) {
      viewportSeedRef.current = seed
      userAdjustedRef.current = false
    }

    if (!userAdjustedRef.current && seedChanged && viewport) {
      viewport.runProgrammatic(() => {
        chart.timeScale().fitContent()
      })
    }

    requestAnimationFrame(() => {
      primitive.getSeriesParam()?.requestUpdate()
    })
  }, [
    symbol,
    interval,
    candles,
    structure,
    fvgs,
    showSr,
    showFvgs,
    useTouchSpan,
    orderBlocks,
    showOrderBlocks,
  ])

  useEffect(() => {
    const series = seriesRef.current
    if (!series || !liveCandle || candles.length === 0) return
    applyLiveCandleUpdate(series, candles, liveCandle)
  }, [liveCandle, candles])
}
