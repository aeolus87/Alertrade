import { Link } from 'react-router-dom'
import { panelClass } from '@/utils/ui-classes'

export function PageShell({
  children,
  className = '',
  testId,
}: {
  children: React.ReactNode
  className?: string
  testId?: string
}) {
  return (
    <main
      className={`mx-auto max-w-7xl flex flex-col gap-4 p-3 md:p-6 ${className}`}
      data-testid={testId}
    >
      {children}
    </main>
  )
}

export function PageBack({ to = '/', label = 'Markets' }: { to?: string; label?: string }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center min-h-11 text-xs text-neutral-500 hover:text-neutral-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 rounded-md px-1 -ml-1"
    >
      ← {label}
    </Link>
  )
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  aside,
  back,
  titleTestId,
}: {
  eyebrow?: string
  title: string
  subtitle?: string
  aside?: React.ReactNode
  back?: React.ReactNode
  titleTestId?: string
}) {
  return (
    <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
      <div className="min-w-0">
        {back}
        {eyebrow && (
          <p className="text-[10px] uppercase tracking-widest text-emerald-500/90 font-medium mt-1 mb-0.5 text-pretty">
            {eyebrow}
          </p>
        )}
        <h1
          className="text-xl md:text-2xl font-semibold tracking-tight text-neutral-50 text-pretty"
          data-testid={titleTestId}
        >
          {title}
        </h1>
        {subtitle && <p className="text-xs text-neutral-500 mt-1">{subtitle}</p>}
      </div>
      {aside && <div className="flex flex-wrap gap-2 shrink-0">{aside}</div>}
    </header>
  )
}

export function Panel({
  children,
  className = '',
  testId,
  flush,
}: {
  children: React.ReactNode
  className?: string
  testId?: string
  flush?: boolean
}) {
  return (
    <section
      className={`${panelClass} ${flush ? 'p-0 overflow-hidden' : 'p-3 md:p-4'} ${className}`}
      data-testid={testId}
    >
      {children}
    </section>
  )
}

export function PanelTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2 border-b border-neutral-800/60">
      <h2 className="text-[11px] font-semibold text-neutral-300 uppercase tracking-wide">{children}</h2>
      {aside}
    </div>
  )
}

export function AlertBanner({
  children,
  variant = 'amber',
  testId,
}: {
  children: React.ReactNode
  variant?: 'amber' | 'sky'
  testId?: string
}) {
  const styles =
    variant === 'sky'
      ? 'border-sky-800/40 bg-sky-950/20 text-sky-200/90'
      : 'border-amber-800/40 bg-amber-950/20 text-amber-200/90'
  return (
    <div
      className={`rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${styles}`}
      data-testid={testId}
      role="status"
    >
      {children}
    </div>
  )
}

export function StatGrid({ children, testId }: { children: React.ReactNode; testId?: string }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3" data-testid={testId}>
      {children}
    </div>
  )
}

export function StatCard({
  label,
  value,
  accent,
}: {
  label: string
  value: string
  accent?: 'emerald' | 'red' | 'sky'
}) {
  const color =
    accent === 'emerald'
      ? 'text-emerald-400'
      : accent === 'red'
        ? 'text-red-400'
        : accent === 'sky'
          ? 'text-sky-400'
          : 'text-neutral-100'
  return (
    <div className={`${panelClass} px-3 py-2.5`}>
      <p className="text-[10px] uppercase tracking-wide text-neutral-500 font-medium">{label}</p>
      <p className={`text-lg font-semibold tabular-nums leading-tight mt-0.5 ${color}`}>{value}</p>
    </div>
  )
}

export function ListRow({
  label,
  children,
  testId,
}: {
  label: string
  children: React.ReactNode
  testId?: string
}) {
  return (
    <div
      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 py-2.5 border-b border-neutral-800/50 last:border-0 text-xs"
      data-testid={testId}
    >
      <span className="text-[10px] uppercase tracking-wide text-neutral-500 shrink-0 font-medium">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end min-w-0">{children}</div>
    </div>
  )
}

export function EmptyState({
  children,
  action,
  testId,
}: {
  children: React.ReactNode
  action?: React.ReactNode
  testId?: string
}) {
  return (
    <div
      className="flex flex-col items-center justify-center px-6 py-14 text-center"
      data-testid={testId}
    >
      <div className="rounded-full border border-neutral-800 bg-neutral-900/60 p-3 mb-3">
        <span className="block h-5 w-5 rounded-sm border border-neutral-700/80 bg-neutral-800/50" aria-hidden />
      </div>
      <p className="text-xs text-neutral-400 max-w-sm">{children}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}
