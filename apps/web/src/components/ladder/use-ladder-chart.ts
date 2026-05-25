import { useEffect, useRef } from 'react'
import type { Candle, LadderEntryResult, MarketStructure, StrategyMode } from '@alertrade/core'
import { findLadderConfirmationTime } from '@alertrade/core'
import {
  CandlestickSeries,
  LineSeries,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type LineData,
  type Time,
} from 'lightweight-charts'
import { chartOptions, candlestickOptions } from '@/components/market-chart/chart-theme'
import {
  applyLiveCandleUpdate,
  applyLiveLineUpdate,
  candlesToSeriesData,
  candlesWithLiveTail,
  liveClosePrice,
} from '@/components/market-chart/to-candles'
import { ZoneBandsPrimitive } from '@/components/market-chart/zone-bands-primitive'
import { buildEntryRangeBand, buildLadderChartLevels, buildSlTpBands, type LadderChartLevel } from './ladder-chart-levels'
import { ladderBandTimeWindow } from './ladder-band-window'

export const LADDER_CHART_HEIGHT = 340

export type LadderChartStyle = 'candle' | 'line'

function candlesToLineData(candles: Candle[]): LineData<Time>[] {
  return candlesToSeriesData(candles).map((c) => ({
    time: c.time,
    value: c.close,
  }))
}

function applyPriceLines(
  series: ISeriesApi<'Candlestick'> | ISeriesApi<'Line'>,
  levels: LadderChartLevel[],
  refs: IPriceLine[],
) {
  for (const line of refs) {
    series.removePriceLine(line)
  }
  refs.length = 0
  for (const level of levels) {
    refs.push(
      series.createPriceLine({
        price: level.price,
        color: level.color,
        lineWidth: level.lineWidth,
        lineStyle: level.lineStyle,
        axisLabelVisible: level.axisLabelVisible,
        title: level.title,
      }),
    )
  }
}

export function useLadderChart(
  containerRef: React.RefObject<HTMLDivElement | null>,
  candles: Candle[],
  chartStyle: LadderChartStyle,
  mode: StrategyMode,
  rangeStart: number,
  rangeEnd: number,
  stopLoss: number,
  takeProfit: number,
  entries: LadderEntryResult[],
  avgEntry: number,
  currentPrice: number | undefined,
  structure?: MarketStructure,
  liveCandle?: Candle | null,
) {
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | ISeriesApi<'Line'> | null>(null)
  const primitiveRef = useRef<ZoneBandsPrimitive | null>(null)
  const priceLineRefs = useRef<IPriceLine[]>([])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const width = el.clientWidth || el.parentElement?.clientWidth || 600
    const chart = createChart(el, {
      ...chartOptions(),
      width,
      height: LADDER_CHART_HEIGHT,
    })

    const series =
      chartStyle === 'candle'
        ? chart.addSeries(CandlestickSeries, {
            ...candlestickOptions(),
            priceLineVisible: false,
            lastValueVisible: false,
          })
        : chart.addSeries(LineSeries, {
            color: '#737373',
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: false,
          })

    const primitive = new ZoneBandsPrimitive()
    series.attachPrimitive(primitive)

    chartRef.current = chart
    seriesRef.current = series
    primitiveRef.current = primitive

    const ro = new ResizeObserver(() => {
      chart.applyOptions({ width: el.clientWidth })
    })
    ro.observe(el)

    return () => {
      ro.disconnect()
      chart.remove()
      chartRef.current = null
      seriesRef.current = null
      primitiveRef.current = null
      priceLineRefs.current = []
    }
  }, [containerRef, chartStyle])

  useEffect(() => {
    const series = seriesRef.current
    const primitive = primitiveRef.current
    const chart = chartRef.current
    if (!series || !primitive || !chart || candles.length === 0 || entries.length === 0) return

    const merged = candlesWithLiveTail(candles, liveCandle)

    if (chartStyle === 'candle') {
      ;(series as ISeriesApi<'Candlestick'>).setData(candlesToSeriesData(merged))
    } else {
      ;(series as ISeriesApi<'Line'>).setData(candlesToLineData(merged))
    }

    const price = liveClosePrice(candles, liveCandle) ?? currentPrice ?? merged[merged.length - 1].close
    const confirmationMs =
      structure != null
        ? findLadderConfirmationTime(candles, mode, structure, price)
        : null
    const bandWindow = ladderBandTimeWindow(candles, confirmationMs)

    primitive.setBands([
      ...buildSlTpBands(mode, avgEntry, stopLoss, takeProfit, bandWindow),
      buildEntryRangeBand(rangeStart, rangeEnd, bandWindow),
    ])

    const levels = buildLadderChartLevels(
      mode,
      stopLoss,
      takeProfit,
      entries,
      avgEntry,
      currentPrice,
    )
    applyPriceLines(series, levels, priceLineRefs.current)

    const barMs =
      candles.length >= 2
        ? Math.max(candles[candles.length - 1].openTime - candles[candles.length - 2].openTime, 60_000)
        : 3_600_000
    const contextFrom = bandWindow.timeFrom - Math.floor((barMs * 2) / 1000)

    chart.timeScale().setVisibleRange({
      from: contextFrom as Time,
      to: bandWindow.timeTo as Time,
    })

    const levelPrices = [
      rangeStart,
      rangeEnd,
      stopLoss,
      takeProfit,
      avgEntry,
      ...(currentPrice != null ? [currentPrice] : []),
      ...entries.map((e) => e.price),
    ].filter((p): p is number => Number.isFinite(p) && p > 0)
    const candleMin = Math.min(...candles.map((c) => c.low))
    const candleMax = Math.max(...candles.map((c) => c.high))
    const visibleMin = levelPrices.length > 0 ? Math.min(candleMin, ...levelPrices) : candleMin
    const visibleMax = levelPrices.length > 0 ? Math.max(candleMax, ...levelPrices) : candleMax
    const pad = (visibleMax - visibleMin) * 0.06 || visibleMin * 0.01
    chart.priceScale('right').setVisibleRange({
      from: visibleMin - pad,
      to: visibleMax + pad,
    })

    requestAnimationFrame(() => {
      chart.timeScale().setVisibleRange({
        from: contextFrom as Time,
        to: bandWindow.timeTo as Time,
      })
      primitive.getSeriesParam()?.requestUpdate()
    })
  }, [
    candles,
    chartStyle,
    mode,
    rangeStart,
    rangeEnd,
    stopLoss,
    takeProfit,
    entries,
    avgEntry,
    currentPrice,
    structure,
    liveCandle,
  ])

  useEffect(() => {
    const series = seriesRef.current
    if (!series || !liveCandle || candles.length === 0) return

    if (chartStyle === 'candle') {
      applyLiveCandleUpdate(series as ISeriesApi<'Candlestick'>, candles, liveCandle)
    } else {
      applyLiveLineUpdate(series as ISeriesApi<'Line'>, candles, liveCandle)
    }

    if (!liveClosePrice(candles, liveCandle)) return

    const levels = buildLadderChartLevels(
      mode,
      stopLoss,
      takeProfit,
      entries,
      avgEntry,
      liveCandle.close,
    )
    applyPriceLines(series, levels, priceLineRefs.current)
  }, [liveCandle, candles, chartStyle, mode, stopLoss, takeProfit, entries, avgEntry])
}
