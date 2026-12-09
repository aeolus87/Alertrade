import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  AlertBanner,
  ListRow,
  PageBack,
  PageHeader,
  PageShell,
  Panel,
  PanelTitle,
} from '@/components/ui/page'
import { TradesTable } from '@/components/backtests/TradesTable'
import {
  MetricCard,
  PaperBadge,
  PaperBanner,
  RunningPill,
  TableHead,
  tdClass,
  tdRightClass,
} from '@/components/backtests/research-ui'
import { useApiResource } from '@/hooks/use-api-resource'
import { PAPER_BOT, PAPER_BOT_EVENTS } from '@/utils/api.routes'
import type { BotDetailResponse, BotEventsResponse } from '@/utils/backtest-api.types'
import {
  fmtAge,
  fmtAmount,
  fmtCI,
  fmtIso,
  fmtNum,
  fmtPct,
  fmtPrice,
  fmtR,
  fmtUtc,
  PAPER_POLL_MS,
  rTone,
} from '@/utils/backtest-format'
import { btnSecondary, tableClass, tableRowClass } from '@/utils/ui-classes'

const EVENT_LIMITS = [50, 100, 500] as const

const EVENT_TONE: Record<string, string> = {
  'order-filled': 'text-sky-300',
  'position-exited': 'text-neutral-100',
  'signal-blocked': 'text-amber-300/90',
  'data-gap': 'text-amber-300/90',
  error: 'text-red-300',
  'config-changed': 'text-amber-300/90',
}

export default function BotDetail() {
  const { id = '' } = useParams()
  const [eventLimit, setEventLimit] = useState<number>(100)
  const bot = useApiResource<BotDetailResponse>(PAPER_BOT(id), {
    pollMs: PAPER_POLL_MS,
    errorFallback: 'Failed to load bot',
  })
  const events = useApiResource<BotEventsResponse>(PAPER_BOT_EVENTS(id, eventLimit), {
    pollMs: PAPER_POLL_MS,
    errorFallback: 'Failed to load events',
  })

  const back = <PageBack to="/bots" label="Paper bots" />
  const refresh = () => {
    bot.refresh()
    events.refresh()
  }

  if (!bot.data) {
    return (
      <PageShell testId="bot-detail">
        {back}
        <PaperBanner />
        {bot.loading ? (
          <Panel>
            <div
              className="animate-pulse motion-reduce:animate-none h-24 rounded-lg bg-neutral-800/60"
              aria-busy="true"
            />
          </Panel>
        ) : (
          <Panel>
            <p className="text-xs text-neutral-400" data-testid="bot-detail-error">
              {bot.notFound ? `Paper bot '${id}' not found.` : (bot.error ?? 'Bot not available.')}
            </p>
            <Link
              to="/bots"
              className="text-xs text-sky-400 mt-3 inline-flex items-center min-h-11 hover:text-sky-300"
            >
              Back to paper bots
            </Link>
          </Panel>
        )}
      </PageShell>
    )
  }

  const { config, status: s } = bot.data
  const m = s?.metrics

  return (
    <PageShell testId="bot-detail">
      <PageHeader
        back={back}
        eyebrow={`Paper bot · ${config.exchange} · ${config.interval}`}
        title={config.botId}
        titleTestId="bot-title"
        subtitle={`${config.strategyId} · ${config.strategyName} · ${config.symbols.length} symbol${config.symbols.length === 1 ? '' : 's'} · created ${fmtIso(config.createdAt)}${
          bot.updatedAt
            ? ` · updated ${new Date(bot.updatedAt).toLocaleTimeString('en-US', { hour12: false })}`
            : ''
        }`}
        aside={
          <>
            <PaperBadge />
            <RunningPill alive={s?.processAlive ?? false} claimedRunning={s?.running} />
            <button type="button" className={btnSecondary} onClick={refresh}>
              Refresh
            </button>
          </>
        }
      />

      <PaperBanner fillModel={config.fillModel} />

      {bot.error && <AlertBanner>{bot.error} (showing the last loaded data)</AlertBanner>}
      {bot.data.statusError && (
        <AlertBanner>status.json could not be read: {bot.data.statusError}</AlertBanner>
      )}
      {s?.lastError && (
        <AlertBanner>
          Last error {fmtAge(s.lastError.at)} ({fmtIso(s.lastError.at)}): {s.lastError.message}
        </AlertBanner>
      )}

      {!s ? (
        <Panel>
          <p className="text-xs text-neutral-500">
            No status yet: the bot has not completed a cycle.
          </p>
        </Panel>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 md:gap-3" data-testid="bot-metrics">
          <MetricCard
            label="Expectancy (closed)"
            value={fmtR(s.counts.trades > 0 ? m?.expectancyR : null)}
            sub={`95% CI ${fmtCI(m?.expectancyCI95, s.counts.trades)} · ${s.counts.trades} trades`}
            tone={rTone(m?.expectancyR)}
          />
          <MetricCard
            label="Total R / max DD"
            value={fmtR(m?.totalR)}
            sub={`max drawdown ${fmtPct(m?.maxDrawdownPct)}`}
            tone={rTone(m?.totalR)}
          />
          <MetricCard
            label="Equity (paper)"
            value={fmtAmount(s.equity.current)}
            sub={`realized ${fmtAmount(s.equity.realized)} · unrealized ${fmtAmount(s.equity.unrealizedPnl, true)}`}
          />
          <MetricCard
            label="Last bar processed"
            value={fmtUtc(s.lastProcessedTime)}
            sub={`heartbeat ${fmtAge(s.heartbeatAt)} · ${s.mode ?? 'idle'}`}
          />
        </div>
      )}

      {s && (
        <Panel flush>
          <div className="px-3 pt-3 md:px-4">
            <PanelTitle>
              Open positions ({s.openPositions.length}) · pending orders ({s.pendingOrders.length})
            </PanelTitle>
          </div>
          {s.openPositions.length === 0 && s.pendingOrders.length === 0 ? (
            <p className="text-xs text-neutral-500 px-3 pb-3 md:px-4">
              Flat: no open positions or pending orders.
            </p>
          ) : (
            <div className="overflow-x-auto" data-testid="open-positions">
              <table className={tableClass}>
                <TableHead
                  columns={[
                    { label: 'Kind' },
                    { label: 'Symbol' },
                    { label: 'Side' },
                    { label: 'Since' },
                    { label: 'Entry', right: true },
                    { label: 'Stop', right: true },
                    { label: 'Target', right: true },
                    { label: 'Last close', right: true },
                    { label: 'Unrealized', right: true },
                    { label: 'Bars', right: true },
                  ]}
                />
                <tbody>
                  {s.openPositions.map((p) => (
                    <tr key={`pos-${p.symbol}`} className={tableRowClass}>
                      <td className={`${tdClass} text-neutral-400`}>position</td>
                      <td className={`${tdClass} font-medium text-neutral-100`}>{p.symbol}</td>
                      <td
                        className={`${tdClass} ${p.side === 'long' ? 'text-emerald-300' : 'text-red-300'}`}
                      >
                        {p.side}
                      </td>
                      <td className={`${tdClass} text-neutral-400`}>{fmtUtc(p.entryTime)}</td>
                      <td className={tdRightClass}>{fmtPrice(p.entryPrice)}</td>
                      <td className={tdRightClass}>{fmtPrice(p.stop)}</td>
                      <td className={tdRightClass}>
                        {p.target === undefined ? '—' : fmtPrice(p.target)}
                      </td>
                      <td className={tdRightClass}>{fmtPrice(p.lastClose)}</td>
                      <td className={`${tdRightClass} ${rTone(p.unrealizedPnl)}`}>
                        {fmtAmount(p.unrealizedPnl, true)}
                      </td>
                      <td className={tdRightClass}>{p.barsHeld}</td>
                    </tr>
                  ))}
                  {s.pendingOrders.map((o) => (
                    <tr key={`ord-${o.symbol}`} className={tableRowClass}>
                      <td className={`${tdClass} text-neutral-400`}>{o.type} order</td>
                      <td className={`${tdClass} font-medium text-neutral-100`}>{o.symbol}</td>
                      <td
                        className={`${tdClass} ${o.side === 'long' ? 'text-emerald-300' : 'text-red-300'}`}
                      >
                        {o.side}
                      </td>
                      <td className={`${tdClass} text-neutral-400`}>{fmtUtc(o.signalTime)}</td>
                      <td className={tdRightClass}>
                        {o.price === undefined ? 'next open' : fmtPrice(o.price)}
                      </td>
                      <td className={tdRightClass}>{fmtPrice(o.stop)}</td>
                      <td className={tdRightClass}>
                        {o.target === undefined ? '—' : fmtPrice(o.target)}
                      </td>
                      <td className={tdRightClass}>—</td>
                      <td className={tdRightClass}>—</td>
                      <td className={`${tdRightClass} text-neutral-500`}>{o.barsLeft} left</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      <Panel flush>
        <div className="px-3 pt-3 md:px-4">
          <PanelTitle
            aside={
              <label className="text-[10px] text-neutral-500 flex items-center gap-2">
                Show
                <select
                  value={eventLimit}
                  onChange={(e) => setEventLimit(Number(e.target.value))}
                  className="rounded-lg border border-neutral-700 bg-neutral-950 px-2 py-1 text-xs text-neutral-300"
                  data-testid="event-limit"
                >
                  {EVENT_LIMITS.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            }
          >
            Recent events (newest first)
          </PanelTitle>
        </div>
        {events.error && (
          <p className="text-xs text-amber-300/90 px-3 pb-2 md:px-4">{events.error}</p>
        )}
        {events.data && events.data.events.length === 0 && (
          <p className="text-xs text-neutral-500 px-3 pb-3 md:px-4">No events recorded yet.</p>
        )}
        {events.data && events.data.events.length > 0 && (
          <div className="overflow-x-auto max-h-[32rem]" data-testid="bot-events">
            <table className={tableClass}>
              <TableHead
                columns={[
                  { label: '#', right: true },
                  { label: 'Recorded' },
                  { label: 'Bar' },
                  { label: 'Type' },
                  { label: 'Catch-up', title: 'Replayed after downtime' },
                  { label: 'Symbol' },
                  { label: 'Message' },
                ]}
              />
              <tbody>
                {events.data.events.map((e) => (
                  <tr key={e.seq} className={tableRowClass}>
                    <td className={`${tdRightClass} text-neutral-500`}>{e.seq}</td>
                    <td className={`${tdClass} text-neutral-400`}>{fmtIso(e.at)}</td>
                    <td className={`${tdClass} text-neutral-400`}>
                      {e.barTime === undefined ? '—' : fmtUtc(e.barTime)}
                    </td>
                    <td
                      className={`${tdClass} font-medium ${EVENT_TONE[e.type] ?? 'text-neutral-300'}`}
                    >
                      {e.type}
                    </td>
                    <td className={tdClass}>
                      {e.catchUp ? (
                        <span className="rounded border border-amber-800/60 bg-amber-950/30 px-1.5 py-px text-[9px] font-semibold uppercase text-amber-300">
                          catch-up
                        </span>
                      ) : (
                        <span className="text-neutral-600">live</span>
                      )}
                    </td>
                    <td className={`${tdClass} text-neutral-300`}>{e.symbol ?? '—'}</td>
                    <td className={`${tdClass} whitespace-normal min-w-[16rem] text-neutral-300`}>
                      {e.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel flush>
        <div className="px-3 pt-3 md:px-4">
          <PanelTitle
            aside={
              <span className="text-[10px] text-neutral-500 tabular-nums">
                {bot.data.closedTradesTotal > bot.data.closedTrades.length
                  ? `newest ${bot.data.closedTrades.length} of ${bot.data.closedTradesTotal}`
                  : 'newest exit first'}
              </span>
            }
          >
            Closed trades ({bot.data.closedTradesTotal})
          </PanelTitle>
        </div>
        {bot.data.closedTradesError && (
          <p className="text-xs text-amber-300/90 px-3 pb-2 md:px-4">
            Closed trades could not be read: {bot.data.closedTradesError}
          </p>
        )}
        <TradesTable trades={bot.data.closedTrades} testId="bot-trades" />
      </Panel>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4" data-testid="bot-config">
        <Panel>
          <PanelTitle>Strategy and universe</PanelTitle>
          <ListRow label="Strategy">
            {config.strategyId} · {config.strategyName}
          </ListRow>
          <ListRow label="Symbols">
            <span className="whitespace-normal text-right">{config.symbols.join(', ')}</span>
          </ListRow>
          <ListRow label="Interval / HTF">
            {config.interval}
            {config.htfIntervals.length ? ` + ${config.htfIntervals.join(', ')}` : ''}
          </ListRow>
          <ListRow label="Trading since">{fmtUtc(config.tradeStart)}</ListRow>
          <ListRow label="Warm-up / window">
            {config.warmupBars} / {config.windowBars} bars
          </ListRow>
          {Object.entries(config.params).map(([k, v]) => (
            <ListRow key={k} label={k}>
              <span className="font-mono text-neutral-200">{String(v)}</span>
            </ListRow>
          ))}
          {s && (
            <ListRow label="Bars processed">
              {s.counts.barsProcessed} ({s.counts.catchUpBars} catch-up) · {s.counts.dataGaps} gaps
              · {s.counts.errors} errors
            </ListRow>
          )}
        </Panel>
        <Panel>
          <PanelTitle>Costs and risk (paper)</PanelTitle>
          <ListRow label="Fees (taker / maker)">
            {fmtNum(config.engine.costs.takerFeePct, 3)}% /{' '}
            {fmtNum(config.engine.costs.makerFeePct, 3)}%
          </ListRow>
          <ListRow label="Slippage (entry / stop)">
            {fmtNum(config.engine.costs.slippageBps, 1)} /{' '}
            {fmtNum(config.engine.costs.stopSlippageBps, 1)} bps
          </ListRow>
          <ListRow label="Initial equity">{fmtAmount(config.engine.risk.initialEquity)}</ListRow>
          <ListRow label="Risk per trade">{fmtNum(config.engine.risk.riskPct)}%</ListRow>
          <ListRow label="Max concurrent">{config.engine.risk.maxConcurrentPositions}</ListRow>
          <ListRow label="Losses / day limit">
            {config.engine.risk.maxLossesPerDay || 'off'}
          </ListRow>
          <ListRow label="Cooldown after loss">
            {config.engine.risk.cooldownBarsAfterLoss} bars
          </ListRow>
          <ListRow label="Shorts">
            {config.engine.risk.allowShorts ? 'allowed' : 'blocked (signal only)'}
          </ListRow>
        </Panel>
      </div>
    </PageShell>
  )
}
