import { calculateLadder, buildLadderPrefillForMode, computeLadderWarnings, createPaperTradeFromLadder, distributeEntryPrices, slDistancePct, suggestStrategyMode, type LadderBridgePayload, type LadderEntryCount, type StrategyMode } from '@alertrade/core'
import { AlternateSetupCard } from '@/components/ladder/AlternateSetupCard'
import { LadderBridgePanel } from '@/components/ladder/LadderBridgePanel'
import { LadderPriceChart } from '@/components/ladder/LadderPriceChart'
import { MiniSparkline } from '@/components/ladder/MiniSparkline'
import { AlertBanner, PageBack, PageHeader, PageShell, Panel, StatCard, StatGrid } from '@/components/ui/page'
import { fmt, fmtAdaptive, fmtLadderPrice, fmtUsd } from '@/pages/ladder-format'
import { ladderFieldLabels } from '@/pages/ladder-field-labels'
import { loadLadderBridge, normalizeBridgePayload, priceToInput, saveLadderBridge } from '@/utils/ladder-bridge-storage'
import { chipClass, inputClass, panelClass, btnSky, tableCellClass, tableHeadClass, tableRowClass } from '@/utils/ui-classes'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { usePreferencesStore } from '@/stores/preferences.store'
import { usePaperTradesStore } from '@/stores/paper-trades.store'

const ENTRY_COUNTS: LadderEntryCount[] = [2, 3, 4, 5]

export default function LadderSimulator() {
  const location = useLocation()
  const navigate = useNavigate()
  const appliedRef = useRef(false)
  const prefsApplied = useRef(false)
  const ladderPrefs = usePreferencesStore((s) => s.prefs)
  const createTrade = usePaperTradesStore((s) => s.createTrade)
  const [bridge, setBridge] = useState<LadderBridgePayload | null>(null)
  const [saving, setSaving] = useState(false)

  const [mode, setMode] = useState<StrategyMode>('short')
  const [rangeStart, setRangeStart] = useState('100')
  const [rangeEnd, setRangeEnd] = useState('110')
  const [stopLoss, setStopLoss] = useState('115')
  const [takeProfit, setTakeProfit] = useState('90')
  const [riskBudget, setRiskBudget] = useState('5')
  const [leverage, setLeverage] = useState('200')
  const [numEntries, setNumEntries] = useState<LadderEntryCount>(3)

  useEffect(() => {
    if (prefsApplied.current) return
    prefsApplied.current = true
    setRiskBudget(String(ladderPrefs.defaultRiskBudget))
    setLeverage(String(ladderPrefs.defaultLeverage))
    setNumEntries(ladderPrefs.defaultLadderEntries)
  }, [ladderPrefs])

  useEffect(() => {
    if (appliedRef.current) return
    const fromState = location.state as LadderBridgePayload | undefined
    const raw = fromState?.prefill ? fromState : loadLadderBridge()
    if (!raw?.prefill) return

    appliedRef.current = true
    const payload = normalizeBridgePayload(raw)
    setBridge(payload)
    saveLadderBridge(payload)

    setMode(payload.prefill.mode)
    setRangeStart(priceToInput(payload.prefill.rangeStart))
    setRangeEnd(priceToInput(payload.prefill.rangeEnd))
    if (payload.applyFields === 'full') {
      setStopLoss(priceToInput(payload.prefill.stopLoss))
      setTakeProfit(priceToInput(payload.prefill.takeProfit))
      setNumEntries(5)
    } else if (payload.structure) {
      const { prefill } = buildLadderPrefillForMode(
        payload.structure,
        payload.lastPrice,
        payload.prefill.mode,
      )
      setStopLoss(priceToInput(prefill.stopLoss))
      setTakeProfit(priceToInput(prefill.takeProfit))
    }
  }, [location.state])

  const suggestedPrefill = useMemo(() => {
    if (!bridge?.structure || !bridge.suggestedMode) return undefined
    return buildLadderPrefillForMode(bridge.structure, bridge.lastPrice, bridge.suggestedMode).prefill
  }, [bridge?.structure, bridge?.lastPrice, bridge?.suggestedMode])

  const prefillContext = (forMode: StrategyMode) => {
    if (!bridge?.suggestedMode || bridge.suggestedMode === forMode || !suggestedPrefill) {
      return undefined
    }
    return { suggestedMode: bridge.suggestedMode, suggestedPrefill }
  }

  const applyModePrefill = (nextMode: StrategyMode) => {
    if (!bridge?.structure) {
      setMode(nextMode)
      return
    }

    const { prefill, structureWarnings: modeWarnings } = buildLadderPrefillForMode(
      bridge.structure,
      bridge.lastPrice,
      nextMode,
      prefillContext(nextMode),
    )
    const { conflictingSignals } = suggestStrategyMode(bridge.trends, bridge.structure, bridge.lastPrice)
    const structureWarnings = conflictingSignals
      ? ['1D and 4H trends conflict — verify direction manually.', ...modeWarnings]
      : modeWarnings

    setMode(nextMode)
    setRangeStart(priceToInput(prefill.rangeStart))
    setRangeEnd(priceToInput(prefill.rangeEnd))
    setStopLoss(priceToInput(prefill.stopLoss))
    setTakeProfit(priceToInput(prefill.takeProfit))
    setBridge({ ...bridge, prefill, structureWarnings })
  }

  const alternateMode: StrategyMode = mode === 'short' ? 'long' : 'short'

  const alternateSetup = useMemo(() => {
    if (!bridge?.structure) return null
    const { prefill, structureWarnings } = buildLadderPrefillForMode(
      bridge.structure,
      bridge.lastPrice,
      alternateMode,
      prefillContext(alternateMode),
    )
    return { prefill, structureWarnings }
  }, [bridge, alternateMode, suggestedPrefill])

  const modeOrder = useMemo((): StrategyMode[] => {
    const suggested = bridge?.suggestedMode ?? mode
    return suggested === 'long' ? ['long', 'short'] : ['short', 'long']
  }, [bridge?.suggestedMode, mode])

  const fieldLabels = useMemo(() => ladderFieldLabels(mode), [mode])

  const parsed = useMemo(() => {
    const input = {
      mode,
      rangeStart: Number(rangeStart),
      rangeEnd: Number(rangeEnd),
      stopLoss: Number(stopLoss),
      takeProfit: Number(takeProfit),
      riskBudget: Number(riskBudget),
      leverage: Number(leverage),
      numEntries,
    }
    const valid =
      input.rangeStart > 0 &&
      input.rangeEnd > 0 &&
      input.stopLoss > 0 &&
      input.takeProfit > 0 &&
      input.riskBudget > 0 &&
      input.leverage > 0 &&
      distributeEntryPrices(input.rangeStart, input.rangeEnd, input.numEntries).every(
        (p) => slDistancePct(input.mode, p, input.stopLoss) > 0,
      )
    if (!valid) return null
    return calculateLadder(input)
  }, [mode, rangeStart, rangeEnd, stopLoss, takeProfit, riskBudget, leverage, numEntries])

  const liveWarnings = useMemo(() => {
    if (!bridge) return []
    return computeLadderWarnings(
      mode,
      bridge.lastPrice,
      Number(rangeStart),
      Number(rangeEnd),
      Number(stopLoss),
      bridge.trends,
    )
  }, [bridge, mode, rangeStart, rangeEnd, stopLoss])

  const chartLink = bridge ? `/market/${bridge.symbol}` : null

  async function savePaperPlan() {
    if (!parsed || !bridge) return
    setSaving(true)
    try {
      const plan = createPaperTradeFromLadder({
        symbol: bridge.symbol,
        mode,
        chartInterval: bridge.chartInterval,
        rangeStart: Number(rangeStart),
        rangeEnd: Number(rangeEnd),
        stopLoss: Number(stopLoss),
        takeProfit: Number(takeProfit),
        entries: parsed.entries,
        riskBudget: Number(riskBudget),
        leverage: Number(leverage),
        bridgeSnapshot: {
          confidence: bridge.confidence,
          suggestedMode: bridge.suggestedMode,
        },
      })
      const created = await createTrade(plan)
      navigate(`/trades/${created.id}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <PageShell testId="ladder-simulator">
      <PageHeader
        back={
          <div className="flex items-center gap-3 mb-1">
            <PageBack />
            {chartLink && (
              <Link to={chartLink} className="text-xs text-sky-400/90 hover:text-sky-300 min-h-11 inline-flex items-center">
                View chart
              </Link>
            )}
          </div>
        }
        eyebrow="Position sizing"
        title="Smart Ladder Entry Simulator"
        subtitle="Geometric scaling · evenly spaced entries · risk-budget allocation"
        aside={modeOrder.map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => applyModePrefill(m)}
            className={`rounded-lg px-3 py-2 text-xs font-medium capitalize transition-colors min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 ${chipClass(mode === m)}`}
            data-testid={`mode-${m}`}
          >
            {m}
            {bridge?.suggestedMode === m ? ' · suggested' : ''}
          </button>
        ))}
      />

      {bridge && (
        <div className="grid md:grid-cols-[1fr_auto] gap-3 items-start">
          <div className="space-y-3">
            <LadderBridgePanel
              bridge={bridge}
              rangeStart={Number(rangeStart)}
              rangeEnd={Number(rangeEnd)}
              stopLoss={Number(stopLoss)}
              mode={mode}
              warnings={liveWarnings}
            />
            {alternateSetup && (
              <AlternateSetupCard
                mode={alternateMode}
                prefill={alternateSetup.prefill}
                warnings={alternateSetup.structureWarnings}
                suggested={bridge.suggestedMode === alternateMode}
                onApply={() => applyModePrefill(alternateMode)}
              />
            )}
          </div>
          <Panel className="w-full md:w-52">
            <p className="text-[10px] uppercase tracking-wide text-neutral-500 mb-2 font-medium">Recent price</p>
            <MiniSparkline closes={bridge.sparkline} />
          </Panel>
        </div>
      )}

      {parsed && bridge && (
        <LadderPriceChart
          bridge={bridge}
          mode={mode}
          rangeStart={Number(rangeStart)}
          rangeEnd={Number(rangeEnd)}
          stopLoss={Number(stopLoss)}
          takeProfit={Number(takeProfit)}
          entries={parsed.entries}
          avgEntry={parsed.summary.weightedAvgEntry}
        />
      )}

      <AlertBanner>Educational simulator only — not financial advice. Verify sizing on your exchange before trading.</AlertBanner>

      <Panel>
        <p className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wide mb-3">Parameters</p>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <InputField label={fieldLabels.rangeStart} value={rangeStart} onChange={setRangeStart} />
          <InputField label={fieldLabels.rangeEnd} value={rangeEnd} onChange={setRangeEnd} />
          <InputField label={fieldLabels.stopLoss} value={stopLoss} onChange={setStopLoss} />
          <InputField label={fieldLabels.takeProfit} value={takeProfit} onChange={setTakeProfit} />
          <InputField
            label="Total risk if all SL hit (USDT)"
            value={riskBudget}
            onChange={setRiskBudget}
          />
          <InputField label="Leverage" value={leverage} onChange={setLeverage} />
        </div>

        <div className="mt-4 pt-3 border-t border-neutral-800/60">
          <p className="text-[10px] text-neutral-500 uppercase tracking-wide mb-2 font-medium">Number of entries</p>
          <div className="flex flex-wrap gap-1.5">
            {ENTRY_COUNTS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setNumEntries(n)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium min-h-11 sm:min-h-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 ${chipClass(numEntries === n)}`}
                data-testid={`entries-${n}`}
              >
                {n} entries
              </button>
            ))}
          </div>
          <p className="text-[10px] text-neutral-600 mt-2 tabular-nums">
            Weights: {Array.from({ length: numEntries }, (_, i) => 3 ** i).join(' · ')}
          </p>
        </div>
      </Panel>

      {!parsed && (
        <p className="text-xs text-red-400 rounded-xl border border-red-900/40 bg-red-950/20 px-3 py-2" role="alert">
          Enter valid positive numbers. For SHORT, SL must be above all entries; for LONG, SL must be below.
        </p>
      )}

      {parsed && !bridge && (
        <Panel>
          <p className="text-xs text-neutral-400">
            Open a token from the market page and use{' '}
            <strong className="text-neutral-200 font-medium">Trade This</strong> to load its chart with ladder lines at the
            correct price scale.
          </p>
        </Panel>
      )}

      {parsed && (
        <>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void savePaperPlan()}
              disabled={!bridge || saving}
              className={btnSky}
              data-testid="save-paper-plan"
              aria-busy={saving}
            >
              {saving ? 'Saving…' : 'Save paper plan'}
            </button>
          </div>

          <StatGrid testId="ladder-summary">
            <StatCard label="Avg entry" value={`$${fmtLadderPrice(parsed.summary.weightedAvgEntry)}`} />
            <StatCard label="Total position" value={fmtUsd(parsed.summary.totalPosition)} />
            <StatCard label="Total risk @ SL" value={fmtUsd(Number(riskBudget))} accent="sky" />
            <StatCard label="Total order cost" value={fmtUsd(parsed.summary.totalMargin)} />
            <StatCard label="P&L if all TP" value={fmtUsd(parsed.summary.totalPnlTp)} accent="emerald" />
            <StatCard label="P&L if all SL" value={fmtUsd(-parsed.summary.totalPnlSl)} accent="red" />
            <StatCard label="Risk / reward" value={`1 : ${fmt(parsed.summary.riskReward, 2)}`} accent="sky" />
          </StatGrid>

          <div className={`${panelClass} overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" data-testid="ladder-table">
                <thead className={tableHeadClass}>
                  <tr className="border-b border-neutral-800">
                    <th className={`${tableCellClass} text-left`}>#</th>
                    <th className={`${tableCellClass} text-right`}>Price</th>
                    <th className={`${tableCellClass} text-right`}>Weight</th>
                    <th className={`${tableCellClass} text-right`}>Order by Cost</th>
                    <th className={`${tableCellClass} text-right`}>Position</th>
                    <th className={`${tableCellClass} text-right`}>Risk @ SL</th>
                    <th className={`${tableCellClass} text-right`}>Contracts</th>
                    <th className={`${tableCellClass} text-right`}>Liq</th>
                    <th className={`${tableCellClass} text-right`}>P&L @ SL</th>
                    <th className={`${tableCellClass} text-right`}>P&L @ TP</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.entries.map((e) => (
                    <tr key={e.index} className={tableRowClass}>
                      <td className={`${tableCellClass} text-neutral-500`}>{e.index}</td>
                      <td className={`${tableCellClass} text-right font-medium text-neutral-100`}>${fmtLadderPrice(e.price)}</td>
                      <td className={`${tableCellClass} text-right text-neutral-400`}>{e.weight}</td>
                      <td className={`${tableCellClass} text-right text-sky-400/90`}>{fmtUsd(e.margin)}</td>
                      <td className={tableCellClass}>{fmtUsd(e.position)}</td>
                      <td className={`${tableCellClass} text-right text-neutral-400`}>{fmtUsd(e.entryRisk)}</td>
                      <td className={`${tableCellClass} text-neutral-400`}>{fmtAdaptive(e.contracts)}</td>
                      <td className={`${tableCellClass} text-amber-400/80`}>${fmtLadderPrice(e.liqPrice)}</td>
                      <td className={`${tableCellClass} text-red-400`}>{fmtUsd(-e.pnlIfSl)}</td>
                      <td className={`${tableCellClass} text-emerald-400`}>{fmtUsd(e.pnlIfTp)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-neutral-700/80 bg-neutral-900/50 text-[10px] uppercase tracking-wide text-neutral-500">
                  <tr>
                    <td className={`${tableCellClass} font-medium`} colSpan={4}>
                      Totals
                    </td>
                    <td className={`${tableCellClass} text-right text-neutral-200 font-medium`}>
                      {fmtUsd(parsed.summary.totalMargin)}
                    </td>
                    <td className={`${tableCellClass} text-right text-neutral-200 font-medium`}>
                      {fmtUsd(parsed.summary.totalPosition)}
                    </td>
                    <td className={`${tableCellClass} text-right text-neutral-400 font-medium`}>
                      {fmtUsd(Number(riskBudget))}
                    </td>
                    <td className={tableCellClass} colSpan={2} />
                    <td className={`${tableCellClass} text-right text-red-400 font-medium`}>
                      {fmtUsd(-parsed.summary.totalPnlSl)}
                    </td>
                    <td className={`${tableCellClass} text-right text-emerald-400 font-medium`}>
                      {fmtUsd(parsed.summary.totalPnlTp)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="px-3 py-2 text-[10px] text-neutral-600 border-t border-neutral-800/60">
              Order by Cost = USDT margin to enter on MEXC per leg. Position = notional size. Risk @ SL = max loss on
              that leg if stop hits (sums to total risk above).
            </p>
          </div>
        </>
      )}
    </PageShell>
  )
}

function InputField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (v: string) => void
}) {
  return (
    <label className="block">
      <span className="text-[10px] text-neutral-500 mb-1.5 block uppercase tracking-wide font-medium">{label}</span>
      <input
        type="number"
        min="0"
        step="any"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
      />
    </label>
  )
}
