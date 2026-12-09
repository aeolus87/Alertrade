import { useMarketStructure } from '@/hooks/use-market-structure'
import { CryptoIcon } from '@/components/CryptoIcon'
import { WatchlistStar } from '@/components/WatchlistStar'
import { FvgRow } from '@/components/FvgRow'
import { ChartIntervalPicker } from '@/components/market-chart/ChartIntervalPicker'
import {
  CHART_INTERVAL_LABELS,
  type ChartInterval,
} from '@/components/market-chart/chart-intervals'
import { MarketChart } from '@/components/market-chart/MarketChart'
import { ZoneRow } from '@/components/ZoneRow'
import { AlertBanner, PageBack, PageShell, Panel, PanelTitle } from '@/components/ui/page'
import { formatPrice } from '@/utils/format'
import { baseAssetFromSymbol } from '@/utils/crypto-icon'
import { trendLabel } from '@/utils/market-ui'
import { TradeThesisPanel } from '@/components/market-detail/TradeThesisPanel'
import { ConfidenceBreakdown } from '@/components/market-detail/ConfidenceBreakdown'
import { NewsRiskBadge } from '@/components/market-detail/NewsRiskBadge'
import { StructureAlertsList } from '@/components/market-detail/StructureAlertsList'
import { createLadderBridgePayload } from '@/utils/ladder-bridge-payload'
import { saveLadderBridge } from '@/utils/ladder-bridge-storage'
import { btnSecondary, btnSky, chipClass, disclosureClass } from '@/utils/ui-classes'
import {
  selectFvgsForDisplay,
  DEFAULT_EXCHANGE,
  EXCHANGE_LABELS,
  suggestStrategyMode,
  recomputeFvgMitigation,
  type FairValueGap,
  type FvgMitigationMode,
} from '@alertrade/core'
import { useNavigate, useParams } from 'react-router-dom'
import { useMemo, useState, useEffect, useRef } from 'react'
import { usePreferencesStore } from '@/stores/preferences.store'
import { useDebouncedValue } from '@/hooks/use-debounced-value'

export default function MarketDetail() {
  const { symbol = '' } = useParams()
  const upperSymbol = symbol.toUpperCase()
  const prefs = usePreferencesStore((s) => s.prefs)
  const updatePreferences = usePreferencesStore((s) => s.updatePreferences)
  const prefsLoaded = useRef(false)

  const [chartInterval, setChartInterval] = useState<ChartInterval>(prefs.defaultChartInterval)
  const [unmitigatedOnly, setUnmitigatedOnly] = useState(prefs.unmitigatedOnly)
  const [showFvgs, setShowFvgs] = useState(prefs.showFvgs)
  const [showSr, setShowSr] = useState(prefs.showSr)
  const [showHtfFvgs, setShowHtfFvgs] = useState(prefs.showHtfFvgs)
  const [useTouchSpan, setUseTouchSpan] = useState(prefs.useTouchSpan)
  const [showOrderBlocks, setShowOrderBlocks] = useState(prefs.showOrderBlocks)
  const [fvgMitigationMode, setFvgMitigationMode] = useState<FvgMitigationMode>(
    prefs.fvgMitigationMode,
  )
  const [chartOptionsOpen, setChartOptionsOpen] = useState(false)

  useEffect(() => {
    if (prefsLoaded.current) return
    prefsLoaded.current = true
    setChartInterval(prefs.defaultChartInterval)
    setUnmitigatedOnly(prefs.unmitigatedOnly)
    setShowFvgs(prefs.showFvgs)
    setShowSr(prefs.showSr)
    setShowHtfFvgs(prefs.showHtfFvgs)
    setUseTouchSpan(prefs.useTouchSpan)
    setShowOrderBlocks(prefs.showOrderBlocks)
    setFvgMitigationMode(prefs.fvgMitigationMode)
  }, [prefs])

  const prefPatch = useDebouncedValue(
    {
      defaultChartInterval: chartInterval,
      unmitigatedOnly,
      showFvgs,
      showSr,
      showHtfFvgs,
      useTouchSpan,
      showOrderBlocks,
      fvgMitigationMode,
    },
    300,
  )

  useEffect(() => {
    if (!prefsLoaded.current) return
    void updatePreferences(prefPatch)
  }, [prefPatch, updatePreferences])

  const { data, loading, error } = useMarketStructure(upperSymbol, chartInterval)
  const navigate = useNavigate()

  const changePct = data?.ticker.priceChangePercent ?? 0
  const changePositive = changePct >= 0

  const chartFvgs = useMemo((): FairValueGap[] => {
    if (!data) return []
    const fvgsAnalysis =
      fvgMitigationMode === 'ce50'
        ? {
            ...data.fvgs,
            all: recomputeFvgMitigation(data.fvgs.all, data.candles, 'ce50'),
            nearbyUnmitigated: recomputeFvgMitigation(
              data.fvgs.nearbyUnmitigated,
              data.candles,
              'ce50',
            ).filter((f) => f.status === 'unmitigated'),
          }
        : data.fvgs
    const chart = selectFvgsForDisplay(fvgsAnalysis, unmitigatedOnly, data.lastPrice)
    if (!showHtfFvgs) return chart
    const htf = [...data.fvgs.htf['1h'], ...data.fvgs.htf['4h']]
    const merged = [...chart]
    for (const f of htf) {
      if (!merged.some((m) => m.formedAt === f.formedAt && m.timeframe === f.timeframe)) {
        merged.push(f)
      }
    }
    return selectFvgsForDisplay(
      {
        ...fvgsAnalysis,
        all: merged,
        nearbyUnmitigated: merged.filter((f) => f.status === 'unmitigated'),
        actionable: merged,
      },
      unmitigatedOnly,
      data.lastPrice,
    )
  }, [data, unmitigatedOnly, showHtfFvgs, fvgMitigationMode])

  const visibleFvgs = showFvgs ? chartFvgs : []

  const tradeSuggestion = useMemo(() => {
    if (!data) return null
    return suggestStrategyMode(data.structure.trend, data.structure, data.lastPrice)
  }, [data])

  function goToLadder(entryRangeOnly: boolean) {
    if (!data) return
    const payload = createLadderBridgePayload({
      symbol: data.symbol,
      exchange: data.exchange ?? DEFAULT_EXCHANGE,
      lastPrice: data.lastPrice,
      changePct,
      confidence: data.confidence,
      structure: data.structure,
      candles: data.candles,
      chartInterval,
      entryRangeOnly,
    })
    saveLadderBridge(payload)
    navigate('/ladder', { state: payload })
  }

  return (
    <PageShell testId="market-detail-root">
      <div className="flex items-center justify-between gap-3">
        <PageBack />
        <span className="text-[10px] uppercase tracking-wide text-neutral-500">
          {EXCHANGE_LABELS.mexc}
        </span>
      </div>

      {loading && !data && (
        <Panel>
          <div
            className="animate-pulse motion-reduce:animate-none space-y-3"
            data-testid="loading"
            aria-busy="true"
          >
            <div className="h-6 w-32 rounded bg-neutral-800/70" />
            <div className="h-8 w-48 rounded bg-neutral-800/70" />
            <div className="h-64 rounded-lg bg-neutral-800/50" />
          </div>
        </Panel>
      )}

      {error && (
        <p
          className="text-xs text-red-400 rounded-xl border border-red-900/40 bg-red-950/20 px-3 py-2"
          data-testid="error"
          role="alert"
        >
          {error}
        </p>
      )}

      {data && (
        <>
          <Panel flush>
            <div className="px-3 md:px-4 py-3 border-b border-neutral-800/80">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <CryptoIcon baseAsset={baseAssetFromSymbol(data.symbol)} size={28} />
                    <WatchlistStar symbol={data.symbol} />
                    <h1
                      className="text-lg md:text-xl font-semibold tracking-tight text-neutral-50"
                      data-testid="detail-symbol"
                    >
                      {data.symbol.replace('USDT', '')}
                      <span className="text-neutral-500 text-sm font-normal ml-1">/ USDT</span>
                    </h1>
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span
                      className="text-2xl font-semibold tabular-nums text-neutral-50"
                      data-testid="last-price"
                    >
                      ${formatPrice(data.lastPrice)}
                    </span>
                    <span
                      className={`text-sm font-medium tabular-nums ${changePositive ? 'text-emerald-400' : 'text-red-400'}`}
                      data-testid="price-change"
                    >
                      {changePositive ? '+' : ''}
                      {changePct.toFixed(2)}%
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-neutral-500">
                    <span data-testid="trend-1d">
                      1D{' '}
                      <span className="text-neutral-300">
                        {trendLabel[data.structure.trend['1d']]}
                      </span>
                    </span>
                    <span data-testid="trend-4h">
                      4H{' '}
                      <span className="text-neutral-300">
                        {trendLabel[data.structure.trend['4h']]}
                      </span>
                    </span>
                    <span data-testid="trend-1h">
                      1H{' '}
                      <span className="text-neutral-300">
                        {trendLabel[data.structure.trend['1h']]}
                      </span>
                    </span>
                  </div>
                </div>

                <div className="flex flex-col items-end gap-2 shrink-0">
                  <NewsRiskBadge newsRisk={data.newsRisk} />
                  {tradeSuggestion && (
                    <ConfidenceBreakdown
                      confidence={data.confidence}
                      level={data.confidenceLevel}
                      breakdown={data.confidenceBreakdown}
                      updatedAt={data.confidenceUpdatedAt}
                    />
                  )}
                  <div className="flex flex-wrap gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => goToLadder(false)}
                      className={btnSky}
                      data-testid="trade-this-btn"
                    >
                      Trade {tradeSuggestion?.mode === 'short' ? 'Short' : 'Long'}
                    </button>
                    <button
                      type="button"
                      onClick={() => goToLadder(true)}
                      className={btnSecondary}
                      data-testid="set-entry-range-btn"
                    >
                      Set Entry Range
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </Panel>

          {tradeSuggestion && (
            <TradeThesisPanel
              mode={tradeSuggestion.mode}
              conflictingSignals={tradeSuggestion.conflictingSignals}
              setups={data.setups}
              alerts={data.alerts}
            />
          )}

          <Panel flush>
            <div className="px-3 md:px-4 py-2 border-b border-neutral-800/60 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wide">
                Chart · {CHART_INTERVAL_LABELS[chartInterval]}
              </h2>
              <div className="flex items-center gap-2">
                <ChartIntervalPicker value={chartInterval} onChange={setChartInterval} />
                <button
                  type="button"
                  onClick={() => setChartOptionsOpen((v) => !v)}
                  className="rounded-lg border border-neutral-800 px-2.5 py-1.5 text-[11px] text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 min-h-11 sm:min-h-0"
                  aria-expanded={chartOptionsOpen}
                >
                  {chartOptionsOpen ? 'Hide options' : 'Chart options'}
                </button>
              </div>
            </div>

            {chartOptionsOpen && (
              <div className={`mx-3 md:mx-4 mb-3 ${disclosureClass}`}>
                <div className="px-3 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <ChartToggle checked={showSr} onChange={setShowSr} label="S/R zones" />
                  <ChartToggle
                    checked={showFvgs}
                    onChange={setShowFvgs}
                    label="FVGs"
                    testId="show-fvgs-toggle"
                  />
                  <ChartToggle
                    checked={showHtfFvgs}
                    onChange={setShowHtfFvgs}
                    label="+ 1H/4H"
                    disabled={!showFvgs}
                  />
                  <ChartToggle
                    checked={unmitigatedOnly}
                    onChange={setUnmitigatedOnly}
                    label="Unmitigated"
                    disabled={!showFvgs}
                    testId="unmitigated-only-toggle"
                  />
                  <ChartToggle
                    checked={useTouchSpan}
                    onChange={setUseTouchSpan}
                    label="Touch span"
                    disabled={!showSr}
                  />
                  <ChartToggle
                    checked={showOrderBlocks}
                    onChange={setShowOrderBlocks}
                    label="Order blocks"
                    testId="toggle-order-blocks"
                  />
                  <div className="inline-flex items-center gap-1.5">
                    <span className="text-[10px] text-neutral-500 uppercase tracking-wide">
                      FVG mit
                    </span>
                    {(['wick', 'ce50'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setFvgMitigationMode(mode)}
                        className={`rounded-md px-2 py-1 text-[10px] min-h-11 sm:min-h-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 ${chipClass(fvgMitigationMode === mode)}`}
                        data-testid={`fvg-mitigation-${mode}`}
                      >
                        {mode === 'wick' ? 'Wick' : '50% CE'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="px-1 pb-1">
              {loading && data ? (
                <p className="text-[10px] text-neutral-500 px-3 py-1" aria-live="polite">
                  Updating chart…
                </p>
              ) : null}
              <MarketChart
                symbol={upperSymbol}
                candles={data.candles}
                structure={data.structure}
                interval={chartInterval}
                fvgs={visibleFvgs}
                showSr={showSr}
                showFvgs={showFvgs}
                useTouchSpan={useTouchSpan}
                orderBlocks={data.orderBlocks}
                showOrderBlocks={showOrderBlocks}
              />
              <p className="mt-1 px-3 text-[10px] text-neutral-600">
                UTC sessions: London 07–10 · NY 12–15 · Asia 00–03
              </p>
            </div>
          </Panel>

          <div className="grid lg:grid-cols-2 gap-3">
            <StructureAlertsList alerts={data.alerts} />

            <Panel testId="zones-panel">
              <PanelTitle>Support & resistance zones</PanelTitle>
              <ZoneRow
                label="Major support (1D)"
                zone={data.structure.majorSupport}
                testId="major-support"
              />
              <ZoneRow
                label="Major resistance (1D)"
                zone={data.structure.majorResistance}
                testId="major-resistance"
              />
              <ZoneRow
                label="Mid support (4H)"
                zone={data.structure.midSupport}
                testId="mid-support"
              />
              <ZoneRow
                label="Mid resistance (4H)"
                zone={data.structure.midResistance}
                testId="mid-resistance"
              />
              <ZoneRow
                label="Minor support (1H)"
                zone={data.structure.minorSupport}
                testId="minor-support"
              />
              <ZoneRow
                label="Minor resistance (1H)"
                zone={data.structure.minorResistance}
                testId="minor-resistance"
              />
            </Panel>

            <Panel testId="fvg-panel">
              <PanelTitle>Fair value gaps ({CHART_INTERVAL_LABELS[chartInterval]})</PanelTitle>
              {visibleFvgs.length === 0 ? (
                <p className="text-xs text-neutral-500">
                  {showFvgs
                    ? unmitigatedOnly
                      ? 'No actionable unmitigated FVGs near price.'
                      : 'No actionable FVGs near current price on this timeframe.'
                    : 'FVG overlay hidden — enable "FVGs" in chart options.'}
                </p>
              ) : (
                visibleFvgs.map((fvg, i) => (
                  <FvgRow
                    key={`${fvg.formedAt}-${fvg.direction}-${fvg.timeframe}`}
                    fvg={fvg}
                    testId={`fvg-row-${i}`}
                  />
                ))
              )}
            </Panel>
          </div>

          {(data.structureEvents.length > 0 ||
            data.liquidityLevels.length > 0 ||
            data.orderBlocks.length > 0) && (
            <div className="grid lg:grid-cols-3 gap-3">
              {data.structureEvents.length > 0 && (
                <Panel testId="structure-events">
                  <PanelTitle>Structure events</PanelTitle>
                  <ul className="space-y-1.5">
                    {data.structureEvents.map((ev, i) => (
                      <li
                        key={i}
                        className="text-xs text-neutral-400 flex justify-between gap-2 py-0.5"
                      >
                        <span className="truncate min-w-0">{ev.label}</span>
                        <span className="text-neutral-500 uppercase text-[10px] shrink-0">
                          {ev.timeframe}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}

              {data.liquidityLevels.length > 0 && (
                <Panel testId="liquidity-panel">
                  <PanelTitle>Liquidity levels</PanelTitle>
                  <ul className="space-y-1.5">
                    {data.liquidityLevels.map((lv, i) => (
                      <li
                        key={i}
                        className="text-xs text-neutral-400 flex justify-between gap-2 py-0.5"
                      >
                        <span className="truncate min-w-0">{lv.label}</span>
                        <span
                          className={
                            lv.swept ? 'text-amber-400 text-[10px]' : 'text-emerald-400 text-[10px]'
                          }
                        >
                          {lv.swept ? 'Swept' : 'Active'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}

              {data.orderBlocks.length > 0 && (
                <Panel testId="ob-panel">
                  <PanelTitle>Order blocks</PanelTitle>
                  <ul className="space-y-1.5">
                    {data.orderBlocks.map((ob, i) => (
                      <li
                        key={i}
                        className="text-xs text-neutral-400 flex justify-between gap-2 py-0.5"
                      >
                        <span className="truncate min-w-0">{ob.label}</span>
                        <span className="text-neutral-300 tabular-nums shrink-0">
                          ${formatPrice(ob.mid)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
            </div>
          )}

          <AlertBanner testId="disclaimer">
            Zones, FVGs, OBs and liquidity levels are algorithmic — not guaranteed. Verify manually
            before trading.
          </AlertBanner>
        </>
      )}
    </PageShell>
  )
}

function ChartToggle({
  checked,
  onChange,
  label,
  disabled,
  testId,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  disabled?: boolean
  testId?: string
}) {
  return (
    <label className="inline-flex items-center gap-1.5 text-[11px] text-neutral-400 cursor-pointer min-h-11 sm:min-h-0 py-1">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
        className="rounded border-neutral-600 bg-neutral-900 disabled:opacity-40 focus-visible:ring-2 focus-visible:ring-emerald-500/30"
        data-testid={testId}
      />
      {label}
    </label>
  )
}
