/**
 * Read-only view of the PAPER trading bots under <dataDir>/paper/<botId>/ (simulated fills, no real
 * orders). Uses the read API of @alertrade/backtest; nothing here starts, stops, resets or writes.
 */
import { readdir, readFile } from 'node:fs/promises'
import {
  ARCHIVE_DIR,
  botPaths,
  listBots,
  paperRoot,
  readBotConfig,
  readBotEvents,
  readBotStatus,
  validateBotId,
  type BotConfig,
  type BotEvent,
  type BotStatusReport,
  type Trade,
} from '@alertrade/backtest'
import { isDirectory, isNotFound, isSafeSegment, publicErrorMessage } from './paths.js'

export const EVENTS_DEFAULT_LIMIT = 100
export const EVENTS_MAX_LIMIT = 1000
/** Most recent closed trades returned in a bot detail. */
export const BOT_TRADES_MAX_ROWS = 500

export interface PaperBotSummary {
  botId: string
  /** The following are null when config.json could not be read (see `error`). */
  strategyId: string | null
  strategyName: string | null
  exchange: string | null
  interval: string | null
  symbols: string[]
  createdAt: string | null
  /** The bot's process is running and its recorded pid is alive on this host. */
  processAlive: boolean
  /** status.json plus the pid liveness check; null before the bot's first status write. */
  status: BotStatusReport | null
  error: string | null
}

export interface PaperBotDetail {
  botId: string
  config: BotConfig
  status: BotStatusReport | null
  statusError: string | null
  /** Closed trades, newest first (at most BOT_TRADES_MAX_ROWS). */
  closedTrades: Trade[]
  closedTradesTotal: number
  closedTradesError: string | null
}

export function isValidBotId(id: unknown): id is string {
  if (!isSafeSegment(id)) return false
  try {
    validateBotId(id)
    return true
  } catch {
    return false
  }
}

function errorText(err: unknown, dataDir: string): string {
  return publicErrorMessage(err, { '<dataDir>': dataDir })
}

/** Bot ids via listBots; if that fails (e.g. one corrupt config.json) fall back to the folder names. */
async function botIds(dataDir: string): Promise<string[]> {
  try {
    return (await listBots({ dataDir })).map((b) => b.botId)
  } catch {
    let entries
    try {
      entries = await readdir(paperRoot(dataDir), { withFileTypes: true })
    } catch (err) {
      if (isNotFound(err)) return []
      throw err
    }
    return entries
      .filter((e) => e.isDirectory() && e.name !== ARCHIVE_DIR && isValidBotId(e.name))
      .map((e) => e.name)
      .sort()
  }
}

export async function listPaperBots(dataDir: string | null): Promise<PaperBotSummary[]> {
  if (!isDirectory(dataDir)) return []
  const out: PaperBotSummary[] = []
  for (const botId of await botIds(dataDir)) {
    const summary: PaperBotSummary = {
      botId,
      strategyId: null,
      strategyName: null,
      exchange: null,
      interval: null,
      symbols: [],
      createdAt: null,
      processAlive: false,
      status: null,
      error: null,
    }
    try {
      const config = await readBotConfig(botId, { dataDir })
      if (config === null) continue // folder without config.json: not a bot
      summary.strategyId = config.strategyId
      summary.strategyName = config.strategyName
      summary.exchange = config.exchange
      summary.interval = config.interval
      summary.symbols = config.symbols
      summary.createdAt = config.createdAt
      summary.status = await readBotStatus(botId, { dataDir })
      summary.processAlive = summary.status?.processAlive ?? false
    } catch (err) {
      summary.error = errorText(err, dataDir)
    }
    out.push(summary)
  }
  return out
}

async function readClosedTrades(botId: string, dataDir: string): Promise<Trade[]> {
  // The package exports no reader for state.json, so read the simulator snapshot's trade list here.
  let text: string
  try {
    text = await readFile(botPaths(botId, dataDir).state, 'utf8')
  } catch (err) {
    if (isNotFound(err)) return []
    throw err
  }
  let state: unknown
  try {
    state = JSON.parse(text)
  } catch {
    throw new Error('state.json is not valid JSON')
  }
  const trades = (state as { sim?: { trades?: unknown } } | null)?.sim?.trades
  return Array.isArray(trades) ? (trades as Trade[]) : []
}

/** Config, status and closed trades of one bot; null when the bot doesn't exist. */
export async function getPaperBot(
  dataDir: string | null,
  botId: string,
): Promise<PaperBotDetail | null> {
  if (!isDirectory(dataDir)) return null
  const config = await readBotConfig(botId, { dataDir })
  if (config === null) return null

  let status: BotStatusReport | null = null
  let statusError: string | null = null
  try {
    status = await readBotStatus(botId, { dataDir })
  } catch (err) {
    statusError = errorText(err, dataDir)
  }

  let trades: Trade[] = []
  let closedTradesError: string | null = null
  try {
    trades = await readClosedTrades(botId, dataDir)
  } catch (err) {
    closedTradesError = errorText(err, dataDir)
  }
  const newestFirst = trades
    .slice()
    .sort((a, b) => b.exitTime - a.exitTime)
    .slice(0, BOT_TRADES_MAX_ROWS)

  return {
    botId,
    config,
    status,
    statusError,
    closedTrades: newestFirst,
    closedTradesTotal: trades.length,
    closedTradesError,
  }
}

/** Default when absent; clamped to EVENTS_MAX_LIMIT; null when not a positive integer. */
export function parseEventsLimit(raw: unknown): number | null {
  if (raw === undefined || raw === '') return EVENTS_DEFAULT_LIMIT
  if (typeof raw !== 'string' || !/^\d{1,9}$/.test(raw)) return null
  const n = Number(raw)
  if (n < 1) return null
  return Math.min(n, EVENTS_MAX_LIMIT)
}

/** The most recent `limit` events, newest first; null when the bot doesn't exist. */
export async function getPaperBotEvents(
  dataDir: string | null,
  botId: string,
  limit: number,
): Promise<BotEvent[] | null> {
  if (!isDirectory(dataDir)) return null
  if ((await readBotConfig(botId, { dataDir })) === null) return null
  const events = await readBotEvents(botId, { dataDir, limit })
  return events.reverse()
}
