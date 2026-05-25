export function chipClass(active: boolean) {
  return active
    ? 'bg-neutral-100 text-neutral-950 shadow-sm shadow-black/20'
    : 'bg-neutral-900/60 text-neutral-400 border border-neutral-800 hover:text-neutral-200 hover:border-neutral-700 hover:bg-neutral-800/40'
}

export const panelClass =
  'rounded-xl border border-neutral-800/80 bg-neutral-900/50 shadow-sm shadow-black/10'
export const panelHeaderClass = 'border-b border-neutral-800/80 bg-neutral-900/30'
export const inputClass =
  'w-full rounded-lg border border-neutral-700/80 bg-neutral-950/80 px-3 py-2 text-xs tabular-nums placeholder:text-neutral-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 focus-visible:border-emerald-700/50'
export const inputCompactClass =
  'rounded-md border border-neutral-700/80 bg-neutral-950/80 px-2.5 py-1.5 text-[11px] tabular-nums placeholder:text-neutral-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 focus-visible:border-emerald-700/50'
export const btnSm =
  'inline-flex items-center justify-center min-h-11 rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 disabled:opacity-50 touch-manipulation'
export const btnPrimary = `${btnSm} bg-emerald-600 text-white hover:bg-emerald-500 active:bg-emerald-600`
export const btnSecondary = `${btnSm} border border-neutral-700/80 bg-neutral-900/80 text-neutral-300 hover:bg-neutral-800/80 hover:border-neutral-600 active:bg-neutral-900`
export const btnGhost = `${btnSm} text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/50`
export const btnSky = `${btnSm} bg-sky-600 text-white hover:bg-sky-500 active:bg-sky-600`
export const pageContainer = 'mx-auto max-w-7xl flex flex-col gap-4 p-3 md:p-6'
export const filterLabelClass =
  'text-[10px] text-neutral-500 uppercase tracking-wide shrink-0 font-medium'
export const filterChipClass =
  'rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 touch-manipulation min-h-11 sm:min-h-0 sm:py-1'
export const tableClass = 'w-full table-auto text-xs border-collapse'
export const tableHeadClass =
  'text-neutral-500 text-[10px] uppercase tracking-wide font-medium bg-neutral-900/80'
export const tableRowClass =
  'border-t border-neutral-800/50 hover:bg-neutral-800/30 transition-colors even:bg-neutral-900/20'
export const tableCellClass = 'px-1.5 py-1 tabular-nums leading-tight whitespace-nowrap'
export const tableAssetCellClass = `${tableCellClass} max-w-[10rem] min-w-0 overflow-hidden whitespace-normal`
export const tableWrapCellClass = `${tableCellClass} whitespace-normal min-w-[6rem] max-w-[12rem]`
export const tableActionClass =
  'inline-flex items-center justify-center h-7 w-7 shrink-0 rounded-md leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30'
export const disclosureClass =
  'rounded-lg border border-neutral-800/80 bg-neutral-950/40 overflow-hidden'
export const navLinkClass = (active: boolean) =>
  `inline-flex items-center min-h-11 rounded-lg px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 touch-manipulation ${
    active
      ? 'bg-neutral-800/90 text-neutral-50 shadow-sm shadow-black/20 ring-1 ring-neutral-700/50'
      : 'text-neutral-500 hover:text-neutral-200 hover:bg-neutral-900/70'
  }`

export function confidenceDotClass(level: 'high' | 'medium' | 'low'): string {
  if (level === 'high') return 'bg-emerald-400'
  if (level === 'medium') return 'bg-amber-400'
  return 'bg-neutral-500'
}

export function confidenceBarClass(level: 'high' | 'medium' | 'low'): string {
  if (level === 'high') return 'bg-emerald-500/80'
  if (level === 'medium') return 'bg-amber-500/80'
  return 'bg-neutral-600'
}
