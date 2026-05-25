import { useState } from 'react'
import type { ConfidenceBreakdown as ConfidenceBreakdownType, ConfidenceLevel } from '@alertrade/core'
import { formatConfidenceUpdatedAt } from '@/utils/format'
import { confidenceLabel } from '@/utils/market-ui'
import { confidenceBarClass, confidenceDotClass } from '@/utils/ui-classes'

type ConfidenceBreakdownProps = {
  confidence: number
  level: ConfidenceLevel
  breakdown: ConfidenceBreakdownType
  updatedAt: string
}

export function ConfidenceBreakdown({
  confidence,
  level,
  breakdown,
  updatedAt,
}: ConfidenceBreakdownProps) {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col items-end gap-2 shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-lg border border-neutral-800/80 bg-neutral-950/40 px-2.5 py-1.5 text-left transition-colors hover:bg-neutral-900/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 min-h-11 sm:min-h-0"
        data-testid="detail-confidence"
        aria-expanded={open}
        title={`Updated ${formatConfidenceUpdatedAt(updatedAt)}`}
      >
        <span className={`h-2 w-2 rounded-full ${confidenceDotClass(level)}`} aria-hidden />
        <span className="text-xs font-medium tabular-nums text-neutral-200">{confidence}%</span>
        <span className="text-[10px] text-neutral-500">{confidenceLabel[level]}</span>
        <span className="hidden sm:block h-1 w-12 rounded-full bg-neutral-800 overflow-hidden" aria-hidden>
          <span
            className={`block h-full rounded-full ${confidenceBarClass(level)}`}
            style={{ width: `${confidence}%` }}
          />
        </span>
        <span className="text-[10px] text-neutral-600">{open ? '▲' : '▼'}</span>
      </button>

      <p className="text-[10px] text-neutral-600 tabular-nums" data-testid="detail-confidence-updated">
        Updated {formatConfidenceUpdatedAt(updatedAt)}
      </p>

      {open && (
        <div
          className="w-full min-w-[14rem] max-w-xs rounded-lg border border-neutral-800/80 bg-neutral-950/90 p-2.5 shadow-lg"
          data-testid="confidence-breakdown"
        >
          <p className="text-[10px] uppercase tracking-wide text-neutral-500 mb-2">Score breakdown</p>
          <ul className="space-y-1">
            {breakdown.factors.map((factor, i) => (
              <li
                key={`${factor.label}-${i}`}
                className="flex items-start justify-between gap-2 text-[11px] text-neutral-300"
              >
                <span className="min-w-0 leading-snug">{factor.label}</span>
                <span
                  className={`shrink-0 tabular-nums font-medium ${factor.points >= 0 ? 'text-emerald-400' : 'text-red-400'}`}
                >
                  {factor.points >= 0 ? '+' : ''}
                  {factor.points}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-2 pt-2 border-t border-neutral-800/80 flex justify-between text-[11px]">
            <span className="text-neutral-500">Total</span>
            <span className="font-semibold tabular-nums text-neutral-100">{breakdown.total}%</span>
          </div>
        </div>
      )}
    </div>
  )
}
