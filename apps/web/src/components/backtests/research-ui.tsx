import { useState } from 'react'
import type {
  RunValidationBrief,
  StrategyValidation,
  ValidationMatch,
} from '@/utils/backtest-api.types'
import { panelClass, tableHeadClass } from '@/utils/ui-classes'

/** Shown on every run whose strategy has no validation verdict yet. */
export function NotValidatedBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border border-amber-700/60 bg-amber-950/40 font-semibold uppercase tracking-wide text-amber-300 ${
        compact ? 'px-1.5 py-px text-[9px]' : 'px-2 py-0.5 text-[10px]'
      }`}
      title="This strategy has not been through the validation suite (pnpm backtest validate). Treat the run as an untested hypothesis."
      data-testid="not-validated-badge"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden />
      Not validated
    </span>
  )
}

/** FAIL = red, a final PASS-SEALED = green, an intermediate PASS-IS / PASS-OOS = sky (more to go). */
export function verdictToneClass(verdict: string): string {
  const v = verdict.toUpperCase()
  if (v.startsWith('FAIL')) return 'border-red-800/60 bg-red-950/40 text-red-300'
  if (v.startsWith('PASS-SEALED')) return 'border-emerald-800/60 bg-emerald-950/40 text-emerald-300'
  if (v.startsWith('PASS')) return 'border-sky-800/60 bg-sky-950/40 text-sky-300'
  return 'border-neutral-700 bg-neutral-900/60 text-neutral-300'
}

/** The strategy's latest verdict, or "Not validated" when there is none. */
export function ValidationBadge({
  validation,
  compact = false,
}: {
  validation: Pick<RunValidationBrief, 'verdict' | 'stage' | 'startedAt' | 'paramsMatch'> | null
  compact?: boolean
}) {
  if (!validation) return <NotValidatedBadge compact={compact} />
  const otherParams = validation.paramsMatch === false
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border font-semibold tracking-wide ${verdictToneClass(
        validation.verdict,
      )} ${compact ? 'px-1.5 py-px text-[9px]' : 'px-2 py-0.5 text-[10px]'}`}
      title={`Latest validation of this strategy${validation.stage ? ` (stage ${validation.stage})` : ''}${
        validation.startedAt ? `, ${validation.startedAt}` : ''
      }. Strategy-level: it ran its own backtests${
        otherParams ? ' with DIFFERENT parameters than this run' : ''
      }.`}
      data-testid="validation-badge"
    >
      {validation.verdict}
      {otherParams && <span className="font-normal opacity-80">· other params</span>}
    </span>
  )
}

const GATE_TONE: Record<string, string> = {
  pass: 'text-emerald-300',
  fail: 'text-red-300',
  'not-testable': 'text-neutral-400',
  info: 'text-sky-300',
}

function mismatchList(m: ValidationMatch): string[] {
  const out: string[] = []
  if (m.params === false) out.push('parameters')
  if (m.exchange === false) out.push('exchange')
  if (m.interval === false) out.push('interval')
  if (m.symbols === false) out.push('symbols')
  return out
}

/** The validation verdict for this run's strategy, or the "Not validated" notice. */
export function ValidationSlot({
  validation,
  strategyId,
}: {
  validation: StrategyValidation | null
  strategyId: string
}) {
  if (!validation) {
    return (
      <div
        className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border border-amber-800/40 bg-amber-950/15 px-3 py-2.5 text-xs text-amber-100/90"
        data-testid="validation-slot"
      >
        <span className="text-[10px] uppercase tracking-wide text-amber-300/80 font-semibold shrink-0">
          Validation
        </span>
        <NotValidatedBadge />
        <span className="leading-relaxed text-amber-100/80">
          {strategyId} has not been through <code>pnpm backtest validate</code> (out-of-sample,
          robustness, placebo, cost checks). These numbers are in-sample: a hypothesis, not evidence
          of an edge.
        </span>
      </div>
    )
  }
  const mismatches = mismatchList(validation.matchesRun)
  return (
    <section
      className="rounded-xl border border-neutral-800/80 bg-neutral-900/50 px-3 py-3 md:px-4 text-xs"
      data-testid="validation-slot"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] uppercase tracking-wide text-neutral-400 font-semibold">
          Validation
        </span>
        <ValidationBadge
          validation={{ ...validation, paramsMatch: validation.matchesRun.params }}
        />
        <span className="text-[11px] text-neutral-500">
          latest for {strategyId}
          {validation.stage ? ` · stage ${validation.stage.toUpperCase()}` : ''}
          {validation.startedAt
            ? ` · ${validation.startedAt.slice(0, 16).replace('T', ' ')} UTC`
            : ''}
          {' · '}
          <span className="font-mono">{validation.folder}</span>
          {validation.forced ? ' · forced past a failed precondition' : ''}
          {validation.unsealed ? ' · sealed holdout used' : ''}
        </span>
      </div>
      <p className="text-[11px] text-neutral-500 mt-1.5 leading-relaxed">
        The validator runs its own backtests on its own in-sample / out-of-sample split, so this is
        a verdict on the strategy, not on this exact run.
      </p>
      {mismatches.length > 0 && (
        <p className="mt-2 text-[11px] text-amber-300/90" data-testid="validation-mismatch">
          It used different {mismatches.join(', ')} than this run: the verdict does not cover this
          configuration.
        </p>
      )}
      {validation.verdictReasons.length > 0 && (
        <ul className="mt-2 list-disc pl-4 text-[11px] text-neutral-300 space-y-0.5">
          {validation.verdictReasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
      {validation.gates.length > 0 && (
        <div className="mt-2 overflow-x-auto" data-testid="validation-gates">
          <table className="w-full table-auto text-xs border-collapse">
            <TableHead
              columns={[
                { label: 'Gate' },
                { label: 'Status' },
                { label: 'Pass bar' },
                { label: 'Notes' },
              ]}
            />
            <tbody>
              {validation.gates.map((g) => (
                <tr key={g.id} className="border-t border-neutral-800/50">
                  <td className={`${tdClass} text-neutral-200`}>
                    <span className="text-neutral-500 font-mono mr-1.5">{g.id}</span>
                    {g.name}
                  </td>
                  <td
                    className={`${tdClass} font-semibold ${GATE_TONE[g.status] ?? 'text-neutral-300'}`}
                  >
                    {g.status}
                  </td>
                  <td className={`${tdClass} whitespace-normal min-w-[10rem] text-neutral-400`}>
                    {g.threshold}
                  </td>
                  <td className={`${tdClass} whitespace-normal min-w-[10rem] text-neutral-500`}>
                    {g.notes.join('; ') || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export function PaperBadge() {
  return (
    <span
      className="inline-flex items-center rounded border border-sky-700/60 bg-sky-950/40 px-1.5 py-px text-[9px] font-bold uppercase tracking-widest text-sky-300"
      title="Paper trading: simulated fills, no real orders"
    >
      Paper
    </span>
  )
}

/** The prominent "this is not real trading" banner on every paper-bot page. */
export function PaperBanner({ fillModel }: { fillModel?: string }) {
  return (
    <div
      className="rounded-xl border-2 border-sky-700/60 bg-sky-950/30 px-3 py-3 md:px-4"
      role="note"
      data-testid="paper-banner"
    >
      <p className="text-sm md:text-base font-bold tracking-wide text-sky-200">
        PAPER — simulated, no real orders
      </p>
      <p className="text-[11px] text-sky-100/70 mt-1 leading-relaxed">
        These bots trade paper money against live closed candles. Nothing here places, routes or
        signs an exchange order, and this page cannot start, stop or reset a bot.
        {fillModel ? ` Fill model: ${fillModel}` : ''}
      </p>
    </div>
  )
}

export function RunningPill({
  alive,
  claimedRunning,
}: {
  alive: boolean
  /** status.json says running (a process stopped without a clean shutdown keeps this true). */
  claimedRunning?: boolean
}) {
  const stale = !alive && claimedRunning
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
        alive
          ? 'border-emerald-800/60 bg-emerald-950/30 text-emerald-300'
          : 'border-neutral-700/80 bg-neutral-900/60 text-neutral-400'
      }`}
      title={
        stale
          ? 'status.json says running, but its process is not alive on the API host (not shut down cleanly)'
          : alive
            ? 'Process alive (pid liveness check on the API host)'
            : 'No live process'
      }
      data-testid="bot-running-pill"
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${alive ? 'bg-emerald-400' : stale ? 'bg-amber-400' : 'bg-neutral-500'}`}
        aria-hidden
      />
      {alive ? 'Running' : stale ? 'Stopped (unclean)' : 'Stopped'}
    </span>
  )
}

/** A CLI command in a copyable code block. */
export function CommandBlock({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard?.writeText(command).then(
      () => {
        setCopied(true)
        window.setTimeout(() => setCopied(false), 1500)
      },
      () => undefined,
    )
  }
  return (
    <div className="flex items-stretch gap-2 max-w-full" data-testid="cli-command">
      <code className="block min-w-0 overflow-x-auto whitespace-nowrap rounded-lg border border-neutral-800 bg-neutral-950 px-3 py-2 text-left text-[11px] text-emerald-300 font-mono">
        {command}
      </code>
      <button
        type="button"
        onClick={copy}
        className="shrink-0 rounded-lg border border-neutral-700/80 px-2.5 text-[10px] font-medium text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30"
        aria-label="Copy command"
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

/** StatCard with an optional second line (CI, sample size, …). */
export function MetricCard({
  label,
  value,
  sub,
  tone = 'text-neutral-100',
  testId,
  title,
}: {
  label: string
  value: string
  sub?: string
  tone?: string
  testId?: string
  title?: string
}) {
  return (
    <div className={`${panelClass} px-3 py-2.5`} data-testid={testId} title={title}>
      <p className="text-[10px] uppercase tracking-wide text-neutral-500 font-medium">{label}</p>
      <p className={`text-lg font-semibold tabular-nums leading-tight mt-0.5 ${tone}`}>{value}</p>
      {sub && <p className="text-[10px] text-neutral-500 tabular-nums mt-0.5">{sub}</p>}
    </div>
  )
}

export const thClass = 'px-2 py-1.5 text-left font-medium whitespace-nowrap'
export const thRightClass = 'px-2 py-1.5 text-right font-medium whitespace-nowrap'
export const tdClass = 'px-2 py-1 tabular-nums whitespace-nowrap'
export const tdRightClass = 'px-2 py-1 tabular-nums whitespace-nowrap text-right'

export function TableHead({
  columns,
}: {
  columns: Array<{ label: string; right?: boolean; title?: string }>
}) {
  return (
    <thead className={tableHeadClass}>
      <tr className="border-b border-neutral-800">
        {columns.map((c) => (
          <th
            key={c.label}
            className={c.right ? thRightClass : thClass}
            scope="col"
            title={c.title}
          >
            {c.label}
          </th>
        ))}
      </tr>
    </thead>
  )
}

/** Prev/next pager for client-side paginated tables. */
export function Pager({
  page,
  pageSize,
  total,
  noun,
  onPage,
}: {
  page: number
  pageSize: number
  total: number
  noun: string
  onPage: (page: number) => void
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1
  const end = Math.min(page * pageSize, total)
  const btn =
    'rounded-lg border border-neutral-700 px-3 py-1 text-xs text-neutral-300 disabled:opacity-40 hover:bg-neutral-800'
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-neutral-500">
      <span className="tabular-nums">
        Showing {start}–{end} of {total} {noun}
      </span>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={btn}
            disabled={page <= 1}
            onClick={() => onPage(page - 1)}
          >
            Prev
          </button>
          <span className="tabular-nums">
            {page} / {pages}
          </span>
          <button
            type="button"
            className={btn}
            disabled={page >= pages}
            onClick={() => onPage(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </div>
  )
}

/** Collapsible block (closed by default). */
export function Disclosure({
  title,
  children,
  testId,
}: {
  title: string
  children: React.ReactNode
  testId?: string
}) {
  return (
    <details
      className="group rounded-xl border border-neutral-800/80 bg-neutral-900/50 overflow-hidden"
      data-testid={testId}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 md:px-4 text-[11px] font-semibold uppercase tracking-wide text-neutral-300 hover:bg-neutral-900/70 min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500/30">
        {title}
        <span className="text-[10px] font-normal text-neutral-500 group-open:hidden">Show</span>
        <span className="text-[10px] font-normal text-neutral-500 hidden group-open:inline">
          Hide
        </span>
      </summary>
      <div className="border-t border-neutral-800/80">{children}</div>
    </details>
  )
}
