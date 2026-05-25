import { CHART_INTERVALS, CHART_INTERVAL_LABELS, type UserPreferences } from '@alertrade/core'
import { PageHeader, PageShell, Panel, PanelTitle, ListRow } from '@/components/ui/page'
import { usePreferencesStore } from '@/stores/preferences.store'
import { chipClass, filterChipClass, inputClass } from '@/utils/ui-classes'
import { useEffect } from 'react'

export default function Settings() {
  const prefs = usePreferencesStore((s) => s.prefs)
  const fetchPreferences = usePreferencesStore((s) => s.fetchPreferences)
  const updatePreferences = usePreferencesStore((s) => s.updatePreferences)
  const source = usePreferencesStore((s) => s.source)

  useEffect(() => {
    void fetchPreferences()
  }, [fetchPreferences])

  const patch = (p: Partial<UserPreferences>) => {
    void updatePreferences(p)
  }

  return (
    <PageShell testId="settings-page">
      <PageHeader
        eyebrow="Preferences"
        title="Settings"
        subtitle={source === 'local' ? 'Stored locally — sign in to sync across devices' : 'Synced to your account'}
      />

      <div className="grid lg:grid-cols-2 gap-3">
        <Panel>
          <PanelTitle>Chart defaults</PanelTitle>
          <div className="space-y-1">
            <label className="block py-2">
              <span className="text-[10px] text-neutral-500 uppercase tracking-wide font-medium">Default interval</span>
              <select
                value={prefs.defaultChartInterval}
                onChange={(e) => patch({ defaultChartInterval: e.target.value as UserPreferences['defaultChartInterval'] })}
                className={`${inputClass} mt-1.5`}
                data-testid="pref-chart-interval"
                aria-label="Default chart interval"
              >
                {CHART_INTERVALS.map((iv) => (
                  <option key={iv} value={iv}>
                    {CHART_INTERVAL_LABELS[iv]}
                  </option>
                ))}
              </select>
            </label>
            <ToggleRow
              label="Show FVGs"
              checked={prefs.showFvgs}
              onChange={(v) => patch({ showFvgs: v })}
              testId="pref-show-fvgs"
            />
            <ToggleRow
              label="Unmitigated only"
              checked={prefs.unmitigatedOnly}
              onChange={(v) => patch({ unmitigatedOnly: v })}
              testId="pref-unmitigated"
            />
            <ToggleRow label="S/R zones" checked={prefs.showSr} onChange={(v) => patch({ showSr: v })} />
            <ToggleRow
              label="HTF FVGs (1H/4H)"
              checked={prefs.showHtfFvgs}
              onChange={(v) => patch({ showHtfFvgs: v })}
            />
            <ToggleRow label="Touch span" checked={prefs.useTouchSpan} onChange={(v) => patch({ useTouchSpan: v })} />
            <ToggleRow
              label="Order blocks on chart"
              checked={prefs.showOrderBlocks}
              onChange={(v) => patch({ showOrderBlocks: v })}
              testId="pref-order-blocks"
            />
            <ListRow label="FVG mitigation">
              {(['wick', 'ce50'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => patch({ fvgMitigationMode: mode })}
                  className={`${filterChipClass} ${chipClass(prefs.fvgMitigationMode === mode)}`}
                  data-testid={`pref-fvg-mitigation-${mode}`}
                >
                  {mode === 'wick' ? 'Wick' : '50% CE'}
                </button>
              ))}
            </ListRow>
          </div>
        </Panel>

        <div className="space-y-3">
          <Panel>
            <PanelTitle>Scanner defaults</PanelTitle>
            <ListRow label="Page size">
              {([25, 50, 100] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => patch({ pageLimit: n })}
                  className={`${filterChipClass} ${chipClass(prefs.pageLimit === n)}`}
                  data-testid={`pref-page-limit-${n}`}
                >
                  {n}
                </button>
              ))}
            </ListRow>
          </Panel>

          <Panel>
            <PanelTitle>Ladder defaults</PanelTitle>
            <div className="space-y-1">
              <ListRow label="Entries">
                {([2, 3, 4, 5] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => patch({ defaultLadderEntries: n })}
                    className={`${filterChipClass} ${chipClass(prefs.defaultLadderEntries === n)}`}
                    data-testid={`pref-ladder-entries-${n}`}
                  >
                    {n}
                  </button>
                ))}
              </ListRow>
              <label className="block py-2">
                <span className="text-[10px] text-neutral-500 uppercase tracking-wide font-medium">Risk budget (USDT)</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  name="default-risk-budget"
                  value={prefs.defaultRiskBudget}
                  onChange={(e) => patch({ defaultRiskBudget: Number(e.target.value) })}
                  className={`${inputClass} mt-1.5`}
                  data-testid="pref-risk-budget"
                />
              </label>
              <label className="block py-2">
                <span className="text-[10px] text-neutral-500 uppercase tracking-wide font-medium">Leverage</span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  name="default-leverage"
                  value={prefs.defaultLeverage}
                  onChange={(e) => patch({ defaultLeverage: Number(e.target.value) })}
                  className={`${inputClass} mt-1.5`}
                  data-testid="pref-leverage"
                />
              </label>
            </div>
          </Panel>
        </div>
      </div>
    </PageShell>
  )
}

function ToggleRow({
  label,
  checked,
  onChange,
  testId,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  testId?: string
}) {
  return (
    <label className="flex items-center gap-2.5 text-xs text-neutral-300 cursor-pointer py-2 min-h-11 border-b border-neutral-800/40 last:border-0">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="rounded border-neutral-600 bg-neutral-900 focus-visible:ring-2 focus-visible:ring-emerald-500/30"
        data-testid={testId}
      />
      {label}
    </label>
  )
}
