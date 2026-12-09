/**
 * Paper-trading bot (PAPER MONEY ONLY: no real orders are ever placed; fills are simulated with the
 * backtest engine on closed bars, i.e. bar-based next-open fills, not tick-based).
 *
 * pnpm backtest bot start --id <botId> --strategy <ID> (--symbols BTCUSDT,ETHUSDT | --basket majors)
 *                         [--param k=v ...] [--risk 1] [--equity 10000] [--shorts] [--force-config]
 * pnpm backtest bot once  --id <botId> [same flags]   process new closed bars, then exit (cron)
 * pnpm backtest bot status [--id <botId>] [--events 10] [--json]
 * pnpm backtest bot list
 * pnpm backtest bot reset --id <botId> --yes          archive to data/paper/_archive/ (never deletes)
 *
 * Resuming: `start`/`once` with only --id resume the stored config. Any spec flag given must match
 * the stored config, else the command refuses unless --force-config.
 */
import { parseArgs } from 'node:util'
import { parseSymbols } from '../data/cli-args.js'
import { BASKETS } from '../data/presets.js'
import { parseExchange } from '../data/sources.js'
import { fmtNum, fmtTime } from '../paper/bot.js'
import {
  listBots,
  readBotEvents,
  readBotStatus,
  resetBot,
  runBotOnce,
  startBot,
} from '../paper/run.js'
import { PAPER_SMOKE_ID } from '../paper/smoke-strategy.js'
import { paperRoot } from '../paper/store.js'
import type {
  BotEvent,
  BotStatusReport,
  EngineConfigOverrides,
  StartBotOptions,
} from '../paper/types.js'
import type { CostModel, ParamValue, Params, RiskConfig } from '../types.js'

const USAGE = `Usage (PAPER TRADING ONLY, no real orders):
  pnpm backtest bot start --id <botId> --strategy <ID> (--symbols BTCUSDT,ETHUSDT | --basket ${Object.keys(BASKETS).join('|')})
                          [--param k=v ...] [--risk 1] [--equity 10000] [--shorts] [--force-config]
                          [--fee 0.1] [--slippage 5] [--stop-slippage 10] [--max-losses-day 3]
                          [--cooldown 3] [--max-positions 5] [--no-compounding] [--exchange mexc]
                          [--poll-delay 15]
  pnpm backtest bot once  --id <botId> [same flags as start]
  pnpm backtest bot status [--id <botId>] [--events 10] [--json]
  pnpm backtest bot list
  pnpm backtest bot reset --id <botId> --yes`

const BANNER =
  'PAPER TRADING ONLY: no real orders are placed. Fills are bar-based like the backtest ' +
  '(next bar open; stops/targets on bar ranges), not tick-based.'

export async function run(args: string[]): Promise<void> {
  const [sub, ...rest] = args
  const { values } = parseArgs({
    args: rest,
    options: {
      id: { type: 'string' },
      strategy: { type: 'string' },
      symbols: { type: 'string' },
      basket: { type: 'string' },
      exchange: { type: 'string' },
      param: { type: 'string', multiple: true },
      risk: { type: 'string' },
      equity: { type: 'string' },
      shorts: { type: 'boolean' },
      compounding: { type: 'boolean' },
      'no-compounding': { type: 'boolean' },
      fee: { type: 'string' },
      slippage: { type: 'string' },
      'stop-slippage': { type: 'string' },
      'max-losses-day': { type: 'string' },
      cooldown: { type: 'string' },
      'max-positions': { type: 'string' },
      'force-config': { type: 'boolean' },
      'poll-delay': { type: 'string' },
      events: { type: 'string' },
      json: { type: 'boolean' },
      yes: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      // Hidden: plumbing smoke tests on live data.
      'smoke-strategy': { type: 'boolean' },
      backdate: { type: 'string' },
    },
    strict: true,
    allowPositionals: false,
  })
  if (values.help || sub === undefined || sub === 'help') {
    console.log(USAGE)
    return
  }
  switch (sub) {
    case 'start':
    case 'once':
      return runBot(sub, values)
    case 'status':
      return showStatus(values.id, values.events, values.json === true)
    case 'list':
      return showList()
    case 'reset':
      return reset(values.id, values.yes === true)
    default:
      throw new Error(`Unknown bot command '${sub}'.\n${USAGE}`)
  }
}

type Values = Record<string, string | boolean | string[] | undefined>

function str(values: Values, key: string): string | undefined {
  const v = values[key]
  return typeof v === 'string' ? v : undefined
}

function num(
  values: Values,
  key: string,
  opts: { min?: number; integer?: boolean } = {},
): number | undefined {
  const raw = str(values, key)
  if (raw === undefined) return undefined
  const n = Number(raw)
  if (
    raw.trim() === '' ||
    !Number.isFinite(n) ||
    (opts.integer && !Number.isInteger(n)) ||
    (opts.min !== undefined && n < opts.min)
  ) {
    throw new Error(
      `--${key} must be ${opts.integer ? 'an integer' : 'a number'}${opts.min !== undefined ? ` >= ${opts.min}` : ''} (got '${raw}')`,
    )
  }
  return n
}

function parseParamValue(raw: string): ParamValue {
  if (raw === 'true') return true
  if (raw === 'false') return false
  const n = Number(raw)
  return raw.trim() !== '' && Number.isFinite(n) ? n : raw
}

function parseParams(list: string[] | undefined): Params | undefined {
  if (list === undefined || list.length === 0) return undefined
  const params: Params = {}
  for (const item of list) {
    const eq = item.indexOf('=')
    if (eq <= 0) throw new Error(`--param expects key=value (got '${item}')`)
    params[item.slice(0, eq).trim()] = parseParamValue(item.slice(eq + 1).trim())
  }
  return params
}

function engineOverrides(values: Values): EngineConfigOverrides | undefined {
  const costs: Partial<CostModel> = {}
  const risk: Partial<RiskConfig> = {}
  const fee = num(values, 'fee', { min: 0 })
  if (fee !== undefined) {
    costs.takerFeePct = fee
    costs.makerFeePct = fee
  }
  const slippage = num(values, 'slippage', { min: 0 })
  if (slippage !== undefined) costs.slippageBps = slippage
  const stopSlippage = num(values, 'stop-slippage', { min: 0 })
  if (stopSlippage !== undefined) costs.stopSlippageBps = stopSlippage
  const riskPct = num(values, 'risk', { min: 0 })
  if (riskPct !== undefined) risk.riskPct = riskPct
  const equity = num(values, 'equity', { min: 0 })
  if (equity !== undefined) risk.initialEquity = equity
  if (values.shorts === true) risk.allowShorts = true
  if (values.compounding === true && values['no-compounding'] === true)
    throw new Error('Pass either --compounding or --no-compounding, not both')
  if (values.compounding === true) risk.compounding = true
  if (values['no-compounding'] === true) risk.compounding = false
  const losses = num(values, 'max-losses-day', { min: 0, integer: true })
  if (losses !== undefined) risk.maxLossesPerDay = losses
  const cooldown = num(values, 'cooldown', { min: 0, integer: true })
  if (cooldown !== undefined) risk.cooldownBarsAfterLoss = cooldown
  const maxPositions = num(values, 'max-positions', { min: 1, integer: true })
  if (maxPositions !== undefined) risk.maxConcurrentPositions = maxPositions
  const out: EngineConfigOverrides = {}
  if (Object.keys(costs).length > 0) out.costs = costs
  if (Object.keys(risk).length > 0) out.risk = risk
  return Object.keys(out).length > 0 ? out : undefined
}

function requireId(id: string | undefined): string {
  if (!id) throw new Error(`--id is required.\n${USAGE}`)
  return id
}

function stamp(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ')
}

async function runBot(mode: 'start' | 'once', values: Values): Promise<void> {
  const botId = requireId(str(values, 'id'))
  const basketName = str(values, 'basket')
  const basket = basketName === undefined ? undefined : BASKETS[basketName]
  if (basketName !== undefined && !basket) {
    throw new Error(`Unknown basket '${basketName}' (expected ${Object.keys(BASKETS).join(', ')})`)
  }
  const exchangeFlag = str(values, 'exchange')
  const exchange = exchangeFlag !== undefined ? parseExchange(exchangeFlag) : undefined
  if (basket && !basket.exchanges.includes(exchange ?? 'mexc')) {
    throw new Error(
      `Basket '${basketName}' is for ${basket.exchanges.join('/')}, not ${exchange ?? 'mexc'}`,
    )
  }
  const symbolList = [...(basket?.symbols ?? []), ...parseSymbols(str(values, 'symbols'))]
  if (values['smoke-strategy'] === true && str(values, 'strategy') !== undefined) {
    throw new Error('Use either --strategy or --smoke-strategy')
  }
  const strategyId = values['smoke-strategy'] === true ? PAPER_SMOKE_ID : str(values, 'strategy')
  const pollDelay = num(values, 'poll-delay', { min: 0 })

  const opts: StartBotOptions = {
    botId,
    log: (line) => console.log(`[${stamp()}] ${line}`),
  }
  if (strategyId !== undefined) opts.strategyId = strategyId
  if (symbolList.length > 0) opts.symbols = symbolList
  if (exchange !== undefined) opts.exchange = exchange
  const params = parseParams(values.param as string[] | undefined)
  if (params !== undefined) opts.params = params
  const config = engineOverrides(values)
  if (config !== undefined) opts.config = config
  if (values['force-config'] === true) opts.forceConfig = true
  if (pollDelay !== undefined) opts.pollDelayMs = pollDelay * 1000
  const backdate = num(values, 'backdate', { min: 0, integer: true })
  if (backdate !== undefined) opts.backdateBars = backdate

  console.log(BANNER)
  if (mode === 'start') {
    console.log(`Bot ${botId}: polling until Ctrl-C (state in ${paperRoot()}/${botId})`)
    const summary = await startBot({ ...opts, handleSignals: true })
    console.log(
      `Stopped (${summary.stoppedBy}) after ${summary.cycles} cycle(s), ${summary.barsProcessed} bar(s) processed, ${summary.errors} error(s).`,
    )
  } else {
    const summary = await runBotOnce(opts)
    console.log(
      `Bot ${botId}: ${summary.created ? 'created and warmed up; ' : ''}processed ${summary.barsProcessed} new closed bar(s)` +
        `${summary.catchUpBars > 0 ? ` (${summary.catchUpBars} catch-up)` : ''}.`,
    )
  }
  const status = await readBotStatus(botId)
  if (status) console.log(`\n${formatStatus(status, await readBotEvents(botId, { limit: 8 }))}`)
}

async function showStatus(
  id: string | undefined,
  eventsFlag: string | undefined,
  json: boolean,
): Promise<void> {
  const limit = eventsFlag === undefined ? 10 : Number(eventsFlag)
  if (!Number.isInteger(limit) || limit < 0)
    throw new Error(`--events must be an integer >= 0 (got '${eventsFlag}')`)
  const ids = id !== undefined ? [id] : (await listBots()).map((b) => b.botId)
  if (ids.length === 0) {
    console.log(`No paper bots in ${paperRoot()}`)
    return
  }
  const blocks: string[] = []
  const reports: unknown[] = []
  for (const botId of ids) {
    const status = await readBotStatus(botId)
    if (status === null) throw new Error(`No status for bot '${botId}' in ${paperRoot()}`)
    const events = await readBotEvents(botId, { limit })
    if (json) reports.push({ status, events })
    else blocks.push(formatStatus(status, events))
  }
  console.log(
    json ? JSON.stringify(id !== undefined ? reports[0] : reports, null, 2) : blocks.join('\n\n'),
  )
}

async function showList(): Promise<void> {
  const bots = await listBots()
  if (bots.length === 0) {
    console.log(`No paper bots in ${paperRoot()}`)
    return
  }
  const rows = [
    ['BOT', 'STRATEGY', 'INTERVAL', 'SYMBOLS', 'STATE', 'EQUITY', 'TRADES', 'OPEN', 'LAST BAR'],
    ...bots.map((b) => [
      b.botId,
      b.strategyId,
      b.interval,
      b.symbols.length > 3
        ? `${b.symbols.slice(0, 3).join(',')} +${b.symbols.length - 3}`
        : b.symbols.join(','),
      b.processAlive ? 'running' : 'stopped',
      b.equity === null ? '-' : b.equity.toFixed(2),
      String(b.trades),
      String(b.openPositions),
      b.lastProcessedTime === null ? '-' : fmtTime(b.lastProcessedTime),
    ]),
  ]
  const widths = rows[0].map((_, c) => Math.max(...rows.map((r) => r[c].length)))
  for (const r of rows)
    console.log(
      r
        .map((cell, c) => cell.padEnd(widths[c]))
        .join('  ')
        .trimEnd(),
    )
}

async function reset(id: string | undefined, yes: boolean): Promise<void> {
  const botId = requireId(id)
  if (!yes)
    throw new Error(
      `Refusing to reset '${botId}' without --yes (the bot folder is archived, never deleted)`,
    )
  const target = await resetBot(botId)
  console.log(`Bot ${botId} archived to ${target}`)
}

function formatStatus(s: BotStatusReport, events: BotEvent[]): string {
  const m = s.metrics
  const state = s.processAlive
    ? `running (${s.mode}, pid ${s.pid})`
    : s.running
      ? `not running (process ${s.pid} gone without a clean stop)`
      : 'stopped'
  const lines = [
    `Bot ${s.botId}  [PAPER ONLY - no real orders]`,
    `  strategy   ${s.strategyId} (${s.strategyName}) ${s.interval}  params ${JSON.stringify(s.params)}`,
    `  market     ${s.exchange}  ${s.symbols.join(', ')}`,
    `  process    ${state}; heartbeat ${s.heartbeatAt}`,
    `  trading    since ${fmtTime(s.tradeStart)}; last processed bar ${s.lastProcessedTime === null ? '(none yet)' : fmtTime(s.lastProcessedTime)}`,
    `  equity     ${s.equity.current.toFixed(2)} (realized ${s.equity.realized.toFixed(2)}, unrealized ${s.equity.unrealizedPnl.toFixed(2)}, ${s.equity.returnPct >= 0 ? '+' : ''}${s.equity.returnPct.toFixed(2)}%)`,
    `  trades     ${m.trades} (${m.wins}W/${m.losses}L)  expectancy ${m.expectancyR.toFixed(2)}R  total ${m.totalR.toFixed(2)}R  max DD ${m.maxDrawdownPct.toFixed(2)}%`,
    `  blocked    ${s.counts.blocked}${
      Object.keys(s.counts.blockedByReason).length > 0
        ? ` (${Object.entries(s.counts.blockedByReason)
            .map(([k, v]) => `${k} ${v}`)
            .join(', ')})`
        : ''
    }`,
    `  bars       ${s.counts.barsProcessed} processed (${s.counts.catchUpBars} catch-up), ${s.counts.dataGaps} data gap(s), ${s.counts.errors} error(s)`,
  ]
  if (s.lastError) lines.push(`  last error ${s.lastError.at} ${s.lastError.message}`)
  lines.push(
    `  last bars  ${s.lastBars.map((b) => `${b.symbol} ${fmtTime(b.openTime)} close ${fmtNum(b.close)}`).join(' | ') || '(none)'}`,
  )
  lines.push(`  positions  ${s.openPositions.length === 0 ? 'none' : ''}`)
  for (const p of s.openPositions) {
    lines.push(
      `    ${p.symbol} ${p.side} qty ${fmtNum(p.qty)} @ ${fmtNum(p.entryPrice)} stop ${fmtNum(p.stop)}${p.target !== undefined ? ` target ${fmtNum(p.target)}` : ''} last ${fmtNum(p.lastClose)} uPnL ${p.unrealizedPnl.toFixed(2)} (${p.barsHeld} bars)`,
    )
  }
  lines.push(`  pending    ${s.pendingOrders.length === 0 ? 'none' : ''}`)
  for (const o of s.pendingOrders) {
    lines.push(
      `    ${o.symbol} ${o.side} ${o.type}${o.price !== undefined ? ` @ ${fmtNum(o.price)}` : ''} stop ${fmtNum(o.stop)}${o.target !== undefined ? ` target ${fmtNum(o.target)}` : ''} (${o.barsLeft} bar(s) left)`,
    )
  }
  if (events.length > 0) {
    lines.push(`  recent events`)
    for (const e of events)
      lines.push(
        `    #${e.seq} ${e.at.slice(0, 19)}Z ${e.type}${e.catchUp ? ' [catch-up]' : ''}: ${e.message}`,
      )
  }
  return lines.join('\n')
}
