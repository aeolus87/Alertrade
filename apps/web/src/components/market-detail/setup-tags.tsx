import type { SetupTag, SetupType } from '@alertrade/core'

export function setupTagClass(type: SetupType): string {
  if (type === 'demand_sniper') {
    return 'border-emerald-500/50 bg-emerald-950/40 text-emerald-200 font-semibold'
  }
  if (type.includes('support') || type === 'bull_near_support') {
    return 'border-emerald-800/40 bg-emerald-950/30 text-emerald-300/90'
  }
  if (type.includes('resistance') || type === 'bear_near_resistance') {
    return 'border-red-800/40 bg-red-950/30 text-red-300/90'
  }
  if (type === 'confluence') return 'border-amber-800/40 bg-amber-950/30 text-amber-300/90'
  return 'border-sky-800/40 bg-sky-950/30 text-sky-300/90'
}

export function SetupTagChips({ setups, testId }: { setups: SetupTag[]; testId?: string }) {
  if (setups.length === 0) {
    return <span className="text-neutral-600 text-[11px]">No active setup tags</span>
  }
  return (
    <div className="flex flex-wrap items-center gap-1" data-testid={testId}>
      {setups.map((s) => (
        <span
          key={s.type}
          className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-medium leading-tight ${setupTagClass(s.type)}`}
        >
          {s.label}
        </span>
      ))}
    </div>
  )
}
