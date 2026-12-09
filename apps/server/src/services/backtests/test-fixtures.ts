/**
 * Fixture builders for the backtest / paper-bot route tests: real RunResults from the engine, and
 * typed paper-bot files written into temp dirs. Test-only; not imported by the server.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  computeMetrics,
  DEFAULT_COSTS,
  DEFAULT_RISK,
  PAPER_FILL_MODEL,
  runBacktest,
  type BotConfig,
  type BotEvent,
  type BotStatus,
  type Candle,
  type RunResult,
  type Strategy,
  type Trade,
  type ValidationReport,
} from '@alertrade/backtest'

export const T0 = Date.UTC(2024, 0, 1)
export const HOUR = 3_600_000

/** A deterministic zig-zag series so a simple long strategy produces both wins and losses. */
export function zigzagCandles(bars: number, t0 = T0): Candle[] {
  const out: Candle[] = []
  for (let i = 0; i < bars; i++) {
    const base = 100 + 5 * Math.sin(i / 6) + (i % 7) * 0.3
    out.push({
      openTime: t0 + i * HOUR,
      open: base,
      high: base + 1.5,
      low: base - 1.5,
      close: base + (i % 2 === 0 ? 0.4 : -0.4),
      volume: 10,
    })
  }
  return out
}

const everyTenBars: Strategy = {
  id: 'TEST-01',
  name: 'Fixture strategy',
  interval: '1h',
  warmupBars: 0,
  defaultParams: {},
  sides: ['long'],
  onBar(ctx) {
    if (ctx.index % 10 !== 0) return null
    const close = ctx.candles[ctx.index].close
    return { side: 'long', entry: 'market', stop: close - 2, target: close + 3 }
  },
}

/** A real RunResult from the engine over `bars` hourly candles of one symbol. */
export function makeRunResult(options: { bars?: number; startedAt?: string } = {}): RunResult {
  const bars = options.bars ?? 300
  const result = runBacktest({
    strategy: everyTenBars,
    config: { costs: DEFAULT_COSTS, risk: DEFAULT_RISK },
    data: { BTCUSDT: zigzagCandles(bars) },
    spec: {
      exchange: 'binance',
      start: new Date(T0).toISOString(),
      end: new Date(T0 + bars * HOUR).toISOString(),
    },
  })
  return options.startedAt ? { ...result, startedAt: options.startedAt } : result
}

export async function writeRun(
  resultsDir: string,
  strategyId: string,
  runId: string,
  result: unknown,
  report?: string,
): Promise<string> {
  const dir = path.join(resultsDir, strategyId, runId)
  await mkdir(dir, { recursive: true })
  await writeFile(
    path.join(dir, 'result.json'),
    typeof result === 'string' ? result : JSON.stringify(result),
  )
  if (report !== undefined) await writeFile(path.join(dir, 'report.md'), report)
  return dir
}

/** A validation folder as `pnpm backtest validate` writes it (only the fields the server reads). */
export async function writeValidation(
  resultsDir: string,
  strategyId: string,
  folder: string,
  report: Partial<ValidationReport> | string,
): Promise<string> {
  const dir = path.join(resultsDir, strategyId, folder)
  await mkdir(dir, { recursive: true })
  await writeFile(
    path.join(dir, 'validation.json'),
    typeof report === 'string' ? report : JSON.stringify(report),
  )
  await writeFile(path.join(dir, 'validation.md'), `# ${strategyId} validation\n`)
  return dir
}

export function makeValidation(
  overrides: Partial<ValidationReport> = {},
): Partial<ValidationReport> {
  return {
    schemaVersion: 1,
    kind: 'validation',
    stage: 'is',
    verdict: 'FAIL',
    verdictReasons: ['Gate 1-is failed: expectancy below +0.10R'],
    gates: [
      {
        id: '1-is',
        name: 'In-sample edge',
        status: 'fail',
        measured: { trades: 120, expectancyR: 0.02 },
        threshold: '>= 200 trades; expectancy >= +0.10R',
        notes: [],
      },
      {
        id: '3-placebo',
        name: 'Placebo',
        status: 'not-testable',
        measured: {},
        threshold: 'beats 95% of placebo runs',
        notes: ['skipped: gate 1 failed'],
      },
    ],
    startedAt: '2026-12-08T06:00:00.000Z',
    forced: false,
    unsealed: false,
    ...overrides,
  }
}

export function makeBotConfig(botId: string, overrides: Partial<BotConfig> = {}): BotConfig {
  return {
    version: 1,
    botId,
    paperOnly: true,
    strategyId: 'TEAM-01',
    strategyName: 'Team setup',
    interval: '1h',
    htfIntervals: [],
    warmupBars: 50,
    params: {},
    symbols: ['BTCUSDT', 'ETHUSDT'],
    exchange: 'mexc',
    engine: { costs: DEFAULT_COSTS, risk: { ...DEFAULT_RISK, allowShorts: false } },
    windowBars: 500,
    historyBars: 300,
    createdAt: '2026-12-01T00:00:00.000Z',
    tradeStart: T0,
    fillModel: PAPER_FILL_MODEL,
    ...overrides,
  }
}

export function makeTrade(id: string, exitTime: number, rMultiple: number): Trade {
  return {
    id,
    strategyId: 'TEAM-01',
    symbol: 'BTCUSDT',
    side: 'long',
    signalTime: exitTime - 3 * HOUR,
    entryTime: exitTime - 2 * HOUR,
    entryPrice: 100,
    qty: 1,
    initialStop: 98,
    exitTime,
    exitPrice: 100 + 2 * rMultiple,
    exitReason: rMultiple > 0 ? 'target' : 'stop',
    riskPerUnit: 2,
    grossPnl: 2 * rMultiple,
    fees: 0,
    netPnl: 2 * rMultiple,
    rMultiple,
    barsHeld: 2,
    maeR: -0.5,
    mfeR: 1,
  }
}

export function makeBotStatus(botId: string, overrides: Partial<BotStatus> = {}): BotStatus {
  return {
    botId,
    paperOnly: true,
    fillModel: PAPER_FILL_MODEL,
    strategyId: 'TEAM-01',
    strategyName: 'Team setup',
    params: {},
    exchange: 'mexc',
    interval: '1h',
    symbols: ['BTCUSDT', 'ETHUSDT'],
    running: false,
    mode: null,
    pid: null,
    heartbeatAt: '2026-12-08T10:00:15.000Z',
    startedAt: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    tradeStart: T0,
    lastProcessedTime: T0 + 10 * HOUR,
    lastBars: [{ symbol: 'BTCUSDT', openTime: T0 + 10 * HOUR, close: 101 }],
    equity: {
      initial: 10_000,
      realized: 10_050,
      current: 10_040,
      unrealizedPnl: -10,
      returnPct: 0.4,
    },
    openPositions: [],
    pendingOrders: [],
    counts: {
      cycles: 3,
      barsProcessed: 20,
      catchUpBars: 5,
      dataGaps: 0,
      errors: 0,
      trades: 2,
      wins: 1,
      losses: 1,
      blocked: 3,
      blockedByReason: { 'shorts-disabled': 2, cooldown: 1 },
      events: 4,
    },
    metrics: computeMetrics([], [], 10_000),
    lastError: null,
    ...overrides,
  }
}

export function makeEvent(seq: number, overrides: Partial<BotEvent> = {}): BotEvent {
  return {
    seq,
    at: new Date(T0 + seq * HOUR).toISOString(),
    type: 'warmup',
    catchUp: false,
    message: `event ${seq}`,
    ...overrides,
  }
}

export interface BotFiles {
  config?: BotConfig | string
  status?: BotStatus | string
  events?: BotEvent[]
  /** state.json content; only `sim.trades` is read by the server. */
  state?: { sim: { trades: Trade[] } } | string
  /** bot.lock content (pid of the driving process). */
  lockPid?: number
}

export async function writeBot(dataDir: string, botId: string, files: BotFiles): Promise<string> {
  const dir = path.join(dataDir, 'paper', botId)
  await mkdir(dir, { recursive: true })
  const json = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v, null, 2))
  if (files.config !== undefined) await writeFile(path.join(dir, 'config.json'), json(files.config))
  if (files.status !== undefined) await writeFile(path.join(dir, 'status.json'), json(files.status))
  if (files.state !== undefined) await writeFile(path.join(dir, 'state.json'), json(files.state))
  if (files.events !== undefined) {
    const text = files.events.map((e) => JSON.stringify(e)).join('\n')
    await writeFile(path.join(dir, 'events.jsonl'), text ? `${text}\n` : '')
  }
  if (files.lockPid !== undefined) {
    await writeFile(
      path.join(dir, 'bot.lock'),
      JSON.stringify({ pid: files.lockPid, startedAt: '2026-12-08T09:00:00.000Z' }),
    )
  }
  return dir
}
