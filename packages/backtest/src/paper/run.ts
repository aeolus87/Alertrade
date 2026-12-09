/**
 * Paper-bot entry points: the polling loop (`startBot`), a single pass (`runBotOnce`), and
 * read-only accessors for status / events / listing that the CLI and web server use.
 * PAPER MONEY ONLY: nothing here places real orders.
 */
import { existsSync, mkdirSync, readdirSync, rmdirSync } from 'node:fs'
import { bucketStart } from '../data/time.js'
import { INTERVAL_MS, type Interval } from '../types.js'
import { fmtTime, PaperBot, resolveRuntime, type ResolvedRuntime } from './bot.js'
import {
  acquireLock,
  archiveBotDir,
  botPaths,
  isProcessAlive,
  listBotIds,
  lockOwner,
  readEventsFile,
  readJsonOrNull,
} from './store.js'
import type {
  BotConfig,
  BotEvent,
  BotListEntry,
  BotRunSummary,
  BotStatus,
  BotStatusReport,
  StartBotOptions,
} from './types.js'

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** Next poll: the close of the bar forming at `now`, plus the poll delay (never at the close itself). */
export function nextPollTime(now: number, interval: Interval, pollDelayMs: number): number {
  return bucketStart(now, interval) + INTERVAL_MS[interval] + pollDelayMs
}

/** Create the bot folder for the lock; remove it again if the run failed before writing anything. */
function prepareDir(dir: string): () => void {
  const existed = existsSync(dir)
  mkdirSync(dir, { recursive: true })
  return () => {
    if (!existed && existsSync(dir) && readdirSync(dir).length === 0) rmdirSync(dir)
  }
}

function linkSignals(opts: StartBotOptions): {
  signal: AbortSignal
  reason: () => 'signal' | 'abort'
  dispose: () => void
} {
  const controller = new AbortController()
  let bySignal = false
  const onAbort = (): void => controller.abort()
  opts.signal?.addEventListener('abort', onAbort, { once: true })
  if (opts.signal?.aborted) controller.abort()
  const removeHandlers = (): void => {
    process.off('SIGINT', onProcessSignal)
    process.off('SIGTERM', onProcessSignal)
  }
  // First signal: graceful stop. The handlers are then removed, so a second Ctrl-C uses Node's
  // default behaviour (immediate exit) if shutdown is stuck on a slow request.
  function onProcessSignal(): void {
    bySignal = true
    removeHandlers()
    controller.abort()
  }
  if (opts.handleSignals) {
    process.on('SIGINT', onProcessSignal)
    process.on('SIGTERM', onProcessSignal)
  }
  return {
    signal: controller.signal,
    reason: () => (bySignal ? 'signal' : 'abort'),
    dispose: () => {
      opts.signal?.removeEventListener('abort', onAbort)
      if (opts.handleSignals) removeHandlers()
    },
  }
}

async function openLocked(
  opts: StartBotOptions,
  rt: ResolvedRuntime,
  mode: 'loop' | 'once',
): Promise<{ bot: PaperBot; created: boolean }> {
  const { bot, created } = await PaperBot.open(opts, rt)
  bot.setRunInfo({
    running: true,
    mode,
    pid: process.pid,
    startedAt: new Date(rt.now()).toISOString(),
  })
  bot.emit(
    'start',
    `Paper bot ${bot.botId} started (${mode}, pid ${process.pid}${created ? ', new' : ', resumed'})`,
    {
      data: {
        mode,
        pid: process.pid,
        created,
        strategyId: bot.config.strategyId,
        symbols: bot.config.symbols,
      },
    },
  )
  await bot.commit()
  return { bot, created }
}

async function stopBot(bot: PaperBot, reason: string): Promise<void> {
  bot.setRunInfo({ running: false })
  bot.emit('stop', `Paper bot ${bot.botId} stopped (${reason})`, { data: { reason } })
  await bot.commit()
}

/** After a failed cycle: drop uncommitted in-memory state, reload from disk, record the error. */
async function recover(bot: PaperBot, err: unknown, rt: ResolvedRuntime): Promise<PaperBot> {
  const fresh = await PaperBot.reload(bot)
  fresh.recordError(err, 'cycle failed')
  await fresh.commit()
  rt.log(`error: ${errorText(err)}`)
  return fresh
}

/**
 * Run the bot until `signal` aborts (or SIGINT/SIGTERM with `handleSignals`). Each cycle polls
 * shortly after a base-bar close, feeds new closed bars, and commits state after every bar.
 * Errors are logged as events and retried with backoff; the loop keeps running.
 */
export async function startBot(opts: StartBotOptions): Promise<BotRunSummary> {
  const rt = resolveRuntime(opts)
  const paths = botPaths(opts.botId, rt.dataDir)
  const link = linkSignals(opts)
  const summary: BotRunSummary = {
    botId: opts.botId,
    mode: 'loop',
    created: false,
    cycles: 0,
    barsProcessed: 0,
    catchUpBars: 0,
    errors: 0,
    stoppedBy: 'abort',
  }
  const cleanupDir = prepareDir(paths.dir)
  const release = acquireLock(paths.lock, rt.now)
  try {
    const opened = await openLocked(opts, rt, 'loop')
    let bot = opened.bot
    summary.created = opened.created
    let consecutiveErrors = 0
    while (!link.signal.aborted) {
      try {
        const r = await bot.cycle(link.signal)
        summary.cycles += 1
        summary.barsProcessed += r.bars
        summary.catchUpBars += r.catchUpBars
        consecutiveErrors = 0
        const last = bot.lastProcessedTime
        if (r.bars > 0 && last !== null) {
          const st = bot.buildStatus()
          rt.log(
            `processed ${r.bars} bar(s) up to ${fmtTime(last)}: equity ${st.equity.current.toFixed(2)}, ${st.openPositions.length} open, ${st.counts.trades} trades`,
          )
        }
      } catch (err) {
        consecutiveErrors += 1
        summary.errors += 1
        bot = await recover(bot, err, rt)
      }
      if (link.signal.aborted) break
      const now = rt.now()
      const t = rt.tuning
      const wake =
        consecutiveErrors > 0
          ? now + Math.min(t.maxErrorBackoffMs, t.errorBackoffMs * 2 ** (consecutiveErrors - 1))
          : nextPollTime(now, bot.config.interval, t.pollDelayMs)
      await sleepUntil(bot, rt, wake, link.signal)
    }
    summary.stoppedBy = link.reason()
    await stopBot(bot, summary.stoppedBy === 'signal' ? 'signal' : 'stopped')
    return summary
  } finally {
    release()
    cleanupDir()
    link.dispose()
  }
}

/** Sleep until `wake`, refreshing the status heartbeat every `heartbeatMs`. */
async function sleepUntil(
  bot: PaperBot,
  rt: ResolvedRuntime,
  wake: number,
  signal: AbortSignal,
): Promise<void> {
  const step = rt.tuning.heartbeatMs > 0 ? rt.tuning.heartbeatMs : Number.POSITIVE_INFINITY
  for (;;) {
    const left = wake - rt.now()
    if (left <= 0 || signal.aborted) return
    await rt.sleep(Math.min(left, step), signal)
    if (!signal.aborted && rt.now() < wake) await bot.writeStatus()
  }
}

/** Process whatever new closed bars exist (creating the bot if needed), then exit. For cron and tests. */
export async function runBotOnce(opts: StartBotOptions): Promise<BotRunSummary> {
  const rt = resolveRuntime(opts)
  const paths = botPaths(opts.botId, rt.dataDir)
  const cleanupDir = prepareDir(paths.dir)
  const release = acquireLock(paths.lock, rt.now)
  try {
    const { bot, created } = await openLocked(opts, rt, 'once')
    let report
    try {
      report = await bot.cycle(opts.signal)
    } catch (err) {
      const fresh = await recover(bot, err, rt)
      await stopBot(fresh, 'error')
      throw err
    }
    await stopBot(bot, 'once complete')
    return {
      botId: opts.botId,
      mode: 'once',
      created,
      cycles: 1,
      barsProcessed: report.bars,
      catchUpBars: report.catchUpBars,
      errors: 0,
      stoppedBy: 'once-complete',
    }
  } finally {
    release()
    cleanupDir()
  }
}

// ---------------------------------------------------------------------------
// Read-only accessors
// ---------------------------------------------------------------------------

/** status.json plus a liveness check of the recorded pid; null if the bot has no status yet. */
export async function readBotStatus(
  botId: string,
  options: { dataDir?: string } = {},
): Promise<BotStatusReport | null> {
  const paths = botPaths(botId, options.dataDir)
  const status = await readJsonOrNull<BotStatus>(paths.status)
  if (status === null) return null
  const processAlive =
    status.running &&
    status.pid !== null &&
    isProcessAlive(status.pid) &&
    lockOwner(paths.lock) === status.pid
  return { ...status, processAlive }
}

/** The most recent events (oldest first), `limit` defaulting to 100. */
export async function readBotEvents(
  botId: string,
  options: { limit?: number; dataDir?: string } = {},
): Promise<BotEvent[]> {
  const paths = botPaths(botId, options.dataDir)
  return readEventsFile(paths.events, options.limit ?? 100)
}

export async function readBotConfig(
  botId: string,
  options: { dataDir?: string } = {},
): Promise<BotConfig | null> {
  return readJsonOrNull<BotConfig>(botPaths(botId, options.dataDir).config)
}

export async function listBots(options: { dataDir?: string } = {}): Promise<BotListEntry[]> {
  const out: BotListEntry[] = []
  for (const botId of await listBotIds(options.dataDir)) {
    const config = await readBotConfig(botId, options)
    if (config === null) continue
    const status = await readBotStatus(botId, options)
    out.push({
      botId,
      strategyId: config.strategyId,
      exchange: config.exchange,
      interval: config.interval,
      symbols: config.symbols,
      createdAt: config.createdAt,
      processAlive: status?.processAlive ?? false,
      heartbeatAt: status?.heartbeatAt ?? null,
      lastProcessedTime: status?.lastProcessedTime ?? null,
      equity: status?.equity.current ?? null,
      trades: status?.counts.trades ?? 0,
      openPositions: status?.openPositions.length ?? 0,
    })
  }
  return out
}

/**
 * Archive a bot to <dataDir>/paper/_archive/<botId>-<timestamp> (never deletes). Refuses while a
 * live process holds the bot's lock. Returns the archive path.
 */
export async function resetBot(
  botId: string,
  options: { dataDir?: string; now?: () => number } = {},
): Promise<string> {
  const paths = botPaths(botId, options.dataDir)
  if (!existsSync(paths.dir)) throw new Error(`No bot '${botId}' in ${paths.root}`)
  const owner = lockOwner(paths.lock)
  if (owner !== null)
    throw new Error(`Bot '${botId}' is running (pid ${owner}); stop it before resetting`)
  return archiveBotDir(paths, botId, (options.now ?? Date.now)())
}
