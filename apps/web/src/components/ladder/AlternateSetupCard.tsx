import { fmtLadderPrice } from '@/pages/ladder-format'
import type { LadderPrefill, StrategyMode } from '@alertrade/core'
import { btnSecondary } from '@/utils/ui-classes'

type Props = {
  mode: StrategyMode
  prefill: LadderPrefill
  warnings: string[]
  suggested: boolean
  onApply: () => void
}

export function AlternateSetupCard({ mode, prefill, warnings, suggested, onApply }: Props) {
  const lo = Math.min(prefill.rangeStart, prefill.rangeEnd)
  const hi = Math.max(prefill.rangeStart, prefill.rangeEnd)

  return (
    <div
      className="rounded-lg border border-neutral-800 bg-neutral-900/40 p-3 space-y-2"
      data-testid={`alternate-setup-${mode}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[10px] uppercase tracking-wide text-neutral-500">Alternative setup</p>
          <p className="text-sm font-medium capitalize text-neutral-200 mt-0.5">
            {mode}
            {suggested ? <span className="text-sky-400/90 text-xs font-normal ml-1.5">· suggested</span> : null}
          </p>
        </div>
        <button type="button" onClick={onApply} className={btnSecondary} data-testid={`apply-${mode}-setup`}>
          Use {mode}
        </button>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-1 text-xs tabular-nums">
        <div>
          <dt className="text-[10px] text-neutral-500 uppercase">Entries</dt>
          <dd className="text-neutral-300">
            ${fmtLadderPrice(lo)} – ${fmtLadderPrice(hi)}
          </dd>
        </div>
        <div>
          <dt className="text-[10px] text-neutral-500 uppercase">Stop loss</dt>
          <dd className="text-red-300/90">${fmtLadderPrice(prefill.stopLoss)}</dd>
        </div>
        <div>
          <dt className="text-[10px] text-neutral-500 uppercase">Take profit</dt>
          <dd className="text-emerald-300/90">${fmtLadderPrice(prefill.takeProfit)}</dd>
        </div>
        <div>
          <dt className="text-[10px] text-neutral-500 uppercase">Direction</dt>
          <dd className="text-neutral-400">{mode === 'short' ? 'Fade / rejection' : 'Bounce / support'}</dd>
        </div>
      </dl>

      {warnings.length > 0 && (
        <ul className="text-[11px] text-amber-300/85 space-y-0.5">
          {warnings.slice(0, 2).map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
