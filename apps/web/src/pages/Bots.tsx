import { Link } from 'react-router-dom'
import { AlertBanner, EmptyState, PageHeader, PageShell, Panel } from '@/components/ui/page'
import {
  CommandBlock,
  PaperBadge,
  PaperBanner,
  RunningPill,
} from '@/components/backtests/research-ui'
import { useApiResource } from '@/hooks/use-api-resource'
import { PAPER_BOTS } from '@/utils/api.routes'
import type { BotListResponse, PaperBotSummary } from '@/utils/backtest-api.types'
import {
  BOT_START_COMMAND,
  fmtAge,
  fmtAmount,
  fmtCI,
  fmtPct,
  fmtR,
  fmtUtc,
  PAPER_POLL_MS,
  rTone,
} from '@/utils/backtest-format'
import { btnSecondary, panelClass } from '@/utils/ui-classes'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase tracking-wide text-neutral-500 font-medium">{label}</p>
      <div className="text-xs text-neutral-200 tabular-nums mt-0.5">{children}</div>
    </div>
  )
}

function BotCard({ bot }: { bot: PaperBotSummary }) {
  const s = bot.status
  const blocked = Object.entries(s?.counts.blockedByReason ?? {}).sort((a, b) => b[1] - a[1])
  return (
    <article className={`${panelClass} flex flex-col`} data-testid={`bot-card-${bot.botId}`}>
      <header className="flex flex-wrap items-start justify-between gap-2 px-3 pt-3 pb-2 md:px-4 border-b border-neutral-800/60">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Link
              to={`/bots/${encodeURIComponent(bot.botId)}`}
              className="text-sm font-semibold text-neutral-50 hover:text-emerald-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/30 rounded"
            >
              {bot.botId}
            </Link>
            <PaperBadge />
          </div>
          <p className="text-[11px] text-neutral-500 mt-0.5">
            {bot.strategyId ?? '—'}
            {bot.strategyName ? ` · ${bot.strategyName}` : ''}
            {bot.exchange ? ` · ${bot.exchange}` : ''}
            {bot.interval ? ` · ${bot.interval}` : ''}
          </p>
        </div>
        <RunningPill alive={bot.processAlive} claimedRunning={s?.running} />
      </header>

      <div className="px-3 py-3 md:px-4 flex flex-col gap-3 flex-1">
        {bot.error && (
          <AlertBanner testId={`bot-error-${bot.botId}`}>
            Could not read this bot: {bot.error}
          </AlertBanner>
        )}

        <div className="flex flex-wrap gap-1">
          {bot.symbols.map((sym) => (
            <span
              key={sym}
              className="rounded border border-neutral-800 bg-neutral-950/60 px-1.5 py-px text-[10px] text-neutral-400"
            >
              {sym}
            </span>
          ))}
        </div>

        {!s && !bot.error && (
          <p className="text-xs text-neutral-500">
            No status yet: the bot has not completed a cycle.
          </p>
        )}

        {s && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Field label="Last bar processed">{fmtUtc(s.lastProcessedTime)}</Field>
              <Field label="Heartbeat">
                <span title={s.heartbeatAt}>{fmtAge(s.heartbeatAt)}</span>
              </Field>
              <Field label="Closed trades">
                {s.counts.trades}{' '}
                <span className="text-neutral-500">
                  ({s.counts.wins}W / {s.counts.losses}L)
                </span>
              </Field>
              <Field label="Expectancy (closed)">
                <span className={rTone(s.metrics.expectancyR)}>
                  {fmtR(s.counts.trades > 0 ? s.metrics.expectancyR : null)}
                </span>
                <span className="block text-[10px] text-neutral-500">
                  CI {fmtCI(s.metrics.expectancyCI95, s.counts.trades)}
                </span>
              </Field>
              <Field label="Total R / max DD">
                <span className={rTone(s.metrics.totalR)}>{fmtR(s.metrics.totalR)}</span>
                <span className="text-neutral-500"> / {fmtPct(s.metrics.maxDrawdownPct)}</span>
              </Field>
              <Field label="Open / pending">
                {s.openPositions.length} / {s.pendingOrders.length}
              </Field>
            </div>

            <div className="grid grid-cols-3 gap-3 rounded-lg border border-neutral-800/70 bg-neutral-950/40 px-3 py-2">
              <Field label="Equity (paper)">{fmtAmount(s.equity.current)}</Field>
              <Field label="Realized">
                {fmtAmount(s.equity.realized)}
                <span className="block text-[10px] text-neutral-500">
                  {fmtPct(s.equity.returnPct, true)} vs {fmtAmount(s.equity.initial)}
                </span>
              </Field>
              <Field label="Unrealized">
                <span className={rTone(s.equity.unrealizedPnl)}>
                  {fmtAmount(s.equity.unrealizedPnl, true)}
                </span>
              </Field>
            </div>

            <div>
              <p className="text-[10px] uppercase tracking-wide text-neutral-500 font-medium mb-1">
                Blocked signals ({s.counts.blocked})
              </p>
              {blocked.length === 0 ? (
                <p className="text-[11px] text-neutral-600">None</p>
              ) : (
                <div className="flex flex-wrap gap-1" data-testid={`bot-blocked-${bot.botId}`}>
                  {blocked.map(([reason, count]) => (
                    <span
                      key={reason}
                      className="rounded-md border border-neutral-800 bg-neutral-950/60 px-1.5 py-0.5 text-[10px] text-neutral-300 tabular-nums"
                    >
                      {reason} <span className="text-neutral-500">×{count}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {s.lastError && (
              <p className="text-[11px] text-red-300/90">
                Last error {fmtAge(s.lastError.at)}: {s.lastError.message}
              </p>
            )}
          </>
        )}
      </div>

      <footer className="px-3 pb-3 md:px-4">
        <Link
          to={`/bots/${encodeURIComponent(bot.botId)}`}
          className="text-xs text-sky-400 hover:text-sky-300 inline-flex items-center min-h-11"
        >
          Events and closed trades →
        </Link>
      </footer>
    </article>
  )
}

export default function Bots() {
  const { data, error, loading, updatedAt, refresh } = useApiResource<BotListResponse>(
    PAPER_BOTS(),
    { pollMs: PAPER_POLL_MS, errorFallback: 'Failed to load paper bots' },
  )

  return (
    <PageShell testId="bots-page">
      <PageHeader
        eyebrow="Paper trading"
        title="Paper bots"
        subtitle={`Read-only · refreshes every 30 s${
          updatedAt
            ? ` · updated ${new Date(updatedAt).toLocaleTimeString('en-US', { hour12: false })}`
            : ''
        }`}
        aside={
          <button type="button" className={btnSecondary} onClick={refresh} disabled={loading}>
            Refresh
          </button>
        }
      />

      <PaperBanner />

      {error && (
        <AlertBanner testId="bots-error">
          {error}
          {data ? ' (showing the last loaded data)' : ''}{' '}
          <button type="button" className="underline underline-offset-2" onClick={refresh}>
            Retry
          </button>
        </AlertBanner>
      )}

      {loading && !data && (
        <Panel>
          <div className="animate-pulse motion-reduce:animate-none space-y-2" aria-busy="true">
            <div className="h-24 rounded-lg bg-neutral-800/60" />
          </div>
        </Panel>
      )}

      {data && data.bots.length === 0 && (
        <Panel>
          <EmptyState testId="bots-empty" action={<CommandBlock command={BOT_START_COMMAND} />}>
            No paper bots yet. Start one from the repo root (paper money only; see{' '}
            <code className="text-neutral-300">pnpm backtest bot --help</code>). The server reads{' '}
            <code className="text-neutral-300">data/paper/</code> or{' '}
            <code className="text-neutral-300">$ALERTRADE_DATA_DIR/paper</code>.
          </EmptyState>
        </Panel>
      )}

      {data && data.bots.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 md:gap-4" data-testid="bots-grid">
          {data.bots.map((bot) => (
            <BotCard key={bot.botId} bot={bot} />
          ))}
        </div>
      )}
    </PageShell>
  )
}
