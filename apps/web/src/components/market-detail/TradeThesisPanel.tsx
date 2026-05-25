import type { MarketAlert, SetupTag, StrategyMode } from '@alertrade/core'
import { Panel, PanelTitle } from '@/components/ui/page'
import { SetupTagChips } from '@/components/market-detail/setup-tags'
import { alertLevelClass, alertLevelLabel, sortAlerts } from '@/components/market-detail/alert-utils'

type TradeThesisPanelProps = {
  mode: StrategyMode
  conflictingSignals: boolean
  setups: SetupTag[]
  alerts: MarketAlert[]
}

export function TradeThesisPanel({ mode, conflictingSignals, setups, alerts }: TradeThesisPanelProps) {
  const topAlerts = sortAlerts(alerts).slice(0, 3)
  const biasLabel = mode === 'short' ? 'Short bias' : 'Long bias'
  const biasClass =
    mode === 'short'
      ? 'border-red-900/50 bg-red-950/25 text-red-300'
      : 'border-emerald-900/50 bg-emerald-950/25 text-emerald-300'

  return (
    <Panel testId="trade-thesis-panel">
      <PanelTitle>What matters now</PanelTitle>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex rounded-md border px-2 py-1 text-[11px] font-semibold uppercase tracking-wide ${biasClass}`}
            data-testid="thesis-bias"
          >
            {biasLabel}
          </span>
          {conflictingSignals && (
            <span
              className="inline-flex rounded-md border border-amber-900/50 bg-amber-950/25 px-2 py-1 text-[10px] font-medium text-amber-300/90"
              data-testid="thesis-conflict"
            >
              Mixed MTF signals
            </span>
          )}
        </div>

        <div>
          <p className="text-[10px] uppercase tracking-wide text-neutral-500 mb-1.5">Setup tags</p>
          <SetupTagChips setups={setups} testId="thesis-setups" />
        </div>

        {topAlerts.length > 0 && (
          <div>
            <p className="text-[10px] uppercase tracking-wide text-neutral-500 mb-1.5">Key alerts</p>
            <ul className="space-y-1.5" data-testid="thesis-alerts">
              {topAlerts.map((alert, i) => (
                <li
                  key={`${alert.level}-${i}`}
                  className={`rounded-md border px-2.5 py-1.5 text-[11px] leading-snug ${alertLevelClass(alert.level)}`}
                >
                  <span className="font-medium uppercase text-[9px] mr-2 opacity-80">
                    {alertLevelLabel(alert.level)}
                  </span>
                  {alert.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Panel>
  )
}
