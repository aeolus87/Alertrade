import { useRef, useState } from 'react'
import type { Candle, LadderBridgePayload, LadderEntryResult, StrategyMode } from '@alertrade/core'
import {
  EXCHANGE_LABELS,
  normalizeChartInterval,
  normalizeExchange,
  toTradingViewSymbol,
} from '@alertrade/core'
import { ChartIntervalPicker } from '@/components/market-chart/ChartIntervalPicker'
import { CHART_INTERVAL_LABELS, type ChartInterval } from '@/components/market-chart/chart-intervals'
import { useMarketStructure } from '@/hooks/use-market-structure'
import { useMexcKline } from '@/hooks/use-mexc-kline'
import { TradingViewAdvancedChart } from './TradingViewAdvancedChart'
import { LADDER_CHART_HEIGHT, useLadderChart, type LadderChartStyle } from './use-ladder-chart'

type Props = {
  bridge: LadderBridgePayload
  mode: StrategyMode
  rangeStart: number
  rangeEnd: number
  stopLoss: number
  takeProfit: number
  entries: LadderEntryResult[]
  avgEntry: number
}

const LEGEND = [
  { label: 'Stop loss zone', color: 'rgba(248, 113, 113, 0.45)', dashed: false },
  { label: 'Take profit zone', color: 'rgba(52, 211, 153, 0.45)', dashed: false },
  { label: 'Open Short/Long entries', color: '#94a3b8', dashed: true },
  { label: 'Avg entry', color: '#fbbf24', dashed: true },
  { label: 'Current price', color: '#e5e5e5', dashed: true },
] as const

function chipClass(active: boolean) {
  return active
    ? 'bg-white text-neutral-950 shadow-sm'
    : 'bg-neutral-900/80 text-neutral-400 border border-neutral-800 hover:text-neutral-200'
}

function resolveTradingViewSymbol(bridge: LadderBridgePayload): string {
  if (bridge.tradingViewSymbol) return bridge.tradingViewSymbol
  return toTradingViewSymbol(normalizeExchange(bridge.exchange), bridge.symbol)
}

function resolveChartInterval(bridge: LadderBridgePayload): ChartInterval {
  return normalizeChartInterval(bridge.chartInterval ?? '1h')
}

type LadderChartCanvasProps = {
  candles: Candle[]
  chartStyle: LadderChartStyle
  mode: StrategyMode
  rangeStart: number
  rangeEnd: number
  stopLoss: number
  takeProfit: number
  entries: LadderEntryResult[]
  avgEntry: number
  currentPrice: number
  structure?: LadderBridgePayload['structure']
  liveCandle?: Candle | null
}

function LadderChartCanvas({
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
}: LadderChartCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)

  useLadderChart(
    containerRef,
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
  )

  return <div ref={containerRef} className="w-full" style={{ height: LADDER_CHART_HEIGHT }} />
}

export function LadderPriceChart({
  bridge,
  mode,
  rangeStart,
  rangeEnd,
  stopLoss,
  takeProfit,
  entries,
  avgEntry,
}: Props) {
  const tradingViewSymbol = resolveTradingViewSymbol(bridge)
  const [interval, setInterval] = useState<ChartInterval>(() => resolveChartInterval(bridge))
  const [chartStyle, setChartStyle] = useState<LadderChartStyle>('candle')
  const [view, setView] = useState<'ladder' | 'tradingview'>('ladder')

  const { data, loading, error } = useMarketStructure(bridge.symbol, interval)
  const { candle: liveCandle, connected } = useMexcKline(
    bridge.symbol,
    interval,
    view === 'ladder' && !loading,
  )
  const candles = data?.candles ?? []
  const restPrice = data?.lastPrice ?? bridge.lastPrice

  const exchangeLabel = EXCHANGE_LABELS.mexc

  return (
    <div
      className="rounded-2xl border border-neutral-800 bg-neutral-900/30 overflow-hidden"
      data-testid="ladder-price-chart"
    >
      <div className="flex flex-col gap-3 px-4 py-3 border-b border-neutral-800/80">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-neutral-500">Ladder map</p>
            <p className="text-sm text-neutral-200 mt-0.5 font-medium">{tradingViewSymbol}</p>
            <p className="text-xs text-neutral-500 mt-0.5">
              <span className={mode === 'long' ? 'text-emerald-400' : 'text-red-400'}>
                {mode.toUpperCase()}
              </span>
              {' · '}
              {exchangeLabel} · {bridge.symbol}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setView('ladder')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${chipClass(view === 'ladder')}`}
              data-testid="ladder-view-ladder"
            >
              Ladder + lines
            </button>
            <button
              type="button"
              onClick={() => setView('tradingview')}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${chipClass(view === 'tradingview')}`}
              data-testid="ladder-view-tradingview"
            >
              TradingView
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <ChartIntervalPicker value={interval} onChange={setInterval} />
          {view === 'ladder' && (
            <div className="flex gap-2">
              {(['candle', 'line'] as const).map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => setChartStyle(style)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize ${chipClass(chartStyle === style)}`}
                  data-testid={`ladder-chart-style-${style}`}
                >
                  {style}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {view === 'tradingview' ? (
        <TradingViewAdvancedChart symbol={tradingViewSymbol} interval={interval} />
      ) : loading && candles.length === 0 ? (
        <div
          className="flex items-center justify-center text-sm text-neutral-500"
          style={{ height: LADDER_CHART_HEIGHT }}
        >
          Loading {CHART_INTERVAL_LABELS[interval]} candles for {bridge.symbol}…
        </div>
      ) : error && candles.length === 0 ? (
        <div
          className="flex items-center justify-center text-sm text-red-400 px-4 text-center"
          style={{ height: LADDER_CHART_HEIGHT }}
        >
          {error}
        </div>
      ) : candles.length === 0 ? (
        <div
          className="flex items-center justify-center text-sm text-neutral-500 px-4 text-center"
          style={{ height: LADDER_CHART_HEIGHT }}
        >
          No candle data for {bridge.symbol} on {exchangeLabel}.
        </div>
      ) : (
        <LadderChartCanvas
          key={`${bridge.symbol}-${interval}-${chartStyle}`}
          candles={candles}
          chartStyle={chartStyle}
          mode={mode}
          rangeStart={rangeStart}
          rangeEnd={rangeEnd}
          stopLoss={stopLoss}
          takeProfit={takeProfit}
          entries={entries}
          avgEntry={avgEntry}
          currentPrice={restPrice}
          structure={bridge.structure ?? data?.structure}
          liveCandle={liveCandle}
        />
      )}

      {view === 'ladder' && (
        <div className="px-4 py-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-neutral-500 border-t border-neutral-800/80">
          {LEGEND.map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1.5">
              <span
                className={`inline-block h-0 w-5 border-t-2 ${item.dashed ? 'border-dashed' : ''}`}
                style={{ borderColor: item.color }}
              />
              {item.label}
            </span>
          ))}
          <span className="text-neutral-600">
            · {CHART_INTERVAL_LABELS[interval]} · {exchangeLabel}
            {connected ? (
              <>
                {' · '}
                <span className="text-emerald-500/90" data-testid="ladder-live-badge">
                  Live
                </span>
              </>
            ) : null}
          </span>
        </div>
      )}
    </div>
  )
}
