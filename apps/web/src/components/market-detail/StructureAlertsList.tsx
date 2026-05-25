import type { MarketAlert } from '@alertrade/core'
import { Panel, PanelTitle } from '@/components/ui/page'
import { alertLevelClass, alertLevelLabel, sortAlerts } from '@/components/market-detail/alert-utils'

type StructureAlertsListProps = {
  alerts: MarketAlert[]
}

export function StructureAlertsList({ alerts }: StructureAlertsListProps) {
  const sorted = sortAlerts(alerts).slice(0, 5)

  return (
    <Panel testId="structure-alerts-panel">
      <PanelTitle>Structure alerts</PanelTitle>
      {sorted.length === 0 ? (
        <p className="text-xs text-neutral-500">No alerts near current price.</p>
      ) : (
        <ul className="space-y-1.5">
          {sorted.map((alert, i) => (
            <li
              key={`${alert.level}-${i}`}
              className={`rounded-md border px-2.5 py-1.5 text-[11px] leading-snug ${alertLevelClass(alert.level)}`}
              data-testid={`structure-alert-${i}`}
            >
              <span className="font-medium uppercase text-[9px] mr-2 opacity-80">
                {alertLevelLabel(alert.level)}
              </span>
              {alert.message}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
