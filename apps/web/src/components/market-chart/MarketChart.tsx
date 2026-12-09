import { useRef } from 'react'
import type { Candle, FairValueGap, MarketStructure, OrderBlock } from '@alertrade/core'
import { useMexcKline } from '@/hooks/use-mexc-kline'
import { CHART_HEIGHT, useMarketChart } from './use-market-chart'
import { structureToBands } from './zone-styles'
import { fvgsToBands } from './fvg-styles'
import type { ChartInterval } from './chart-intervals'
import { CHART_INTERVAL_LABELS } from './chart-intervals'

type Props = {
  symbol: string
  candles: Candle[]
  structure: MarketStructure
  interval: ChartInterval
  fvgs: FairValueGap[]
  showSr: boolean
  showFvgs: boolean
  useTouchSpan: boolean
  orderBlocks?: OrderBlock[]
  showOrderBlocks?: boolean
}

export function MarketChart({
  symbol,
  candles,
  structure,
  interval,
  fvgs,
  showSr,
  showFvgs,
  useTouchSpan,
  orderBlocks = [],
  showOrderBlocks = false,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const { candle: liveCandle, connected } = useMexcKline(symbol, interval, candles.length > 0)

  useMarketChart(
    containerRef,
    symbol,
    interval,
    candles,
    structure,
    fvgs,
    showSr,
    showFvgs,
    useTouchSpan,
    liveCandle,
    orderBlocks,
    showOrderBlocks,
  )

  const srBands = showSr ? structureToBands(structure, useTouchSpan) : []
  const fvgBands = showFvgs ? fvgsToBands(fvgs) : []

  return (
    <div data-testid="market-chart">
      <div ref={containerRef} className="w-full" style={{ height: CHART_HEIGHT }} />
      {(srBands.length > 0 || fvgBands.length > 0) && (
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500">
          {srBands.map((band) => (
            <span key={band.label} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm border"
                style={{ backgroundColor: band.fill, borderColor: band.border }}
              />
              {band.label}
            </span>
          ))}
          {fvgBands.map((band) => (
            <span key={band.label} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm border border-dashed"
                style={{ backgroundColor: band.fill, borderColor: band.border }}
              />
              {band.label}
            </span>
          ))}
          <span className="text-neutral-600">
            · {CHART_INTERVAL_LABELS[interval]} chart · zones scaled to fit
            {connected ? (
              <>
                {' · '}
                <span className="text-emerald-500/90" data-testid="chart-live-badge">
                  Live
                </span>
              </>
            ) : null}
          </span>
        </div>
      )}
      {srBands.length === 0 && fvgBands.length === 0 && connected ? (
        <p className="mt-2 text-[10px] text-emerald-500/90" data-testid="chart-live-badge">
          Live · {CHART_INTERVAL_LABELS[interval]}
        </p>
      ) : null}
    </div>
  )
}
