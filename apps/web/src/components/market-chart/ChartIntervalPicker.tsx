import { CHART_INTERVALS, CHART_INTERVAL_LABELS, type ChartInterval } from './chart-intervals'

type Props = {
  value: ChartInterval
  onChange: (interval: ChartInterval) => void
}

export function ChartIntervalPicker({ value, onChange }: Props) {
  return (
      <div className="flex flex-wrap gap-1" data-testid="chart-interval-picker">
      {CHART_INTERVALS.map((interval) => (
        <button
          key={interval}
          type="button"
          onClick={() => onChange(interval)}
          className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors ${
            value === interval
              ? 'bg-white text-neutral-950'
              : 'bg-neutral-900 text-neutral-400 border border-neutral-800 hover:text-neutral-200'
          }`}
        >
          {CHART_INTERVAL_LABELS[interval]}
        </button>
      ))}
    </div>
  )
}
