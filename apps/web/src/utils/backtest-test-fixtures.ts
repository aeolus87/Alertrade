/** Hand-written API payloads for the backtest / paper-bot page tests (not used by the app). */
import type {
  BotDetailResponse,
  BotEventsResponse,
  BotListResponse,
  BotStatus,
  Metrics,
  RunDetailResponse,
  RunSummary,
  StrategyValidation,
  Trade,
} from './backtest-api.types'

export const T0 = Date.UTC(2024, 0, 1)
export const HOUR = 3_600_000

export function runSummary(overrides: Partial<RunSummary> = {}): RunSummary {
  return {
    strategyId: 'TEAM-01',
    runId: '20261208-050422-b520e55c',
    exchange: 'binance',
    symbols: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT'],
    interval: '1h',
    start: '2019-01-01',
    end: '2024-01-01',
    trades: 120,
    expectancyR: 0.1,
    expectancyCI95: [-0.05, 0.25],
    totalR: 12,
    maxDrawdownPct: 8.5,
    maxDrawdownR: 9,
    profitFactorR: 1.2,
    winRate: 0.41,
    startedAt: '2026-12-08T05:04:22.736Z',
    validation: null,
    ...overrides,
  }
}

export function strategyValidation(
  overrides: Partial<StrategyValidation> = {},
): StrategyValidation {
  return {
    folder: 'validate-is-20261208-060000-deadbeef',
    stage: 'is',
    verdict: 'FAIL',
    verdictReasons: ['Gate 1-is failed: expectancy below +0.10R'],
    gates: [
      {
        id: '1-is',
        name: 'In-sample edge',
        status: 'fail',
        threshold: '>= 200 trades; expectancy >= +0.10R',
        notes: [],
        measured: { trades: 14 },
      },
      {
        id: '3-placebo',
        name: 'Placebo',
        status: 'not-testable',
        threshold: 'beats 95% of placebo runs',
        notes: ['skipped: gate 1 failed'],
        measured: {},
      },
    ],
    startedAt: '2026-12-08T06:00:00.000Z',
    forced: false,
    unsealed: false,
    spec: {
      exchange: 'binance',
      symbols: ['BTCUSDT'],
      interval: '1d',
      window: { start: '2018-01-01', end: '2023-01-01' },
      params: { maPeriod: 200, trailPct: 20 },
    },
    matchesRun: { params: true, exchange: true, interval: true, symbols: true, window: false },
    ...overrides,
  }
}

export function metrics(overrides: Partial<Metrics> = {}): Metrics {
  return {
    trades: 14,
    wins: 7,
    losses: 7,
    winRate: 0.5,
    avgWinR: 2.1,
    avgLossR: -0.65,
    payoffRatio: 3.2,
    expectancyR: 0.7267,
    expectancyCI95: [-0.4139, 2.2616],
    profitFactorR: 2.789,
    totalR: 10.174,
    netPnl: 1017.4,
    returnPct: 10.174,
    maxDrawdownPct: 5.938,
    maxDrawdownR: 3.66,
    longestLosingStreak: 3,
    worst20TradeR: 10.174,
    sharpe: 0.61,
    sortino: 0.9,
    exposure: 0.42,
    avgBarsHeld: 37.5,
    byYear: [
      { year: 2019, trades: 4, totalR: 3.2, expectancyR: 0.8, winRate: 0.5 },
      { year: 2020, trades: 10, totalR: 6.974, expectancyR: 0.6974, winRate: 0.5 },
    ],
    bySymbol: [
      { symbol: 'BTCUSDT', trades: 14, totalR: 10.174, expectancyR: 0.7267, winRate: 0.5 },
    ],
    bySide: [{ side: 'long', trades: 14, totalR: 10.174, expectancyR: 0.7267, winRate: 0.5 }],
    ...overrides,
  }
}

export function trade(i: number, rMultiple = i % 2 === 0 ? 1.5 : -1): Trade {
  const exitTime = T0 + (i + 2) * HOUR
  return {
    id: `PA-14-${i}`,
    strategyId: 'PA-14',
    symbol: 'BTCUSDT',
    side: 'long',
    signalTime: T0 + i * HOUR,
    entryTime: T0 + (i + 1) * HOUR,
    entryPrice: 42_000,
    qty: 0.05,
    initialStop: 40_000,
    exitTime,
    exitPrice: 42_000 + 2000 * rMultiple,
    exitReason: rMultiple > 0 ? 'trail' : 'stop',
    riskPerUnit: 2000,
    grossPnl: 100 * rMultiple,
    fees: 4.2,
    netPnl: 100 * rMultiple - 4.2,
    rMultiple,
    barsHeld: 1,
    maeR: -0.4,
    mfeR: 2,
  }
}

export function runDetail(overrides: Partial<RunDetailResponse> = {}): RunDetailResponse {
  const m = metrics()
  return {
    strategyId: 'PA-14',
    runId: '20261208-050422-ec662d8b',
    result: {
      spec: {
        strategyId: 'PA-14',
        params: { maPeriod: 200, trailPct: 20 },
        exchange: 'binance',
        symbols: ['BTCUSDT'],
        interval: '1d',
        start: '2018-01-01',
        end: '2026-12-01',
        config: {
          costs: { takerFeePct: 0.1, makerFeePct: 0.1, slippageBps: 5, stopSlippageBps: 10 },
          risk: {
            initialEquity: 10_000,
            riskPct: 1,
            compounding: false,
            maxConcurrentPositions: 5,
            maxLossesPerDay: 3,
            cooldownBarsAfterLoss: 3,
            allowShorts: true,
            maxNotionalPct: 100,
          },
        },
      },
      trades: Array.from({ length: 60 }, (_, i) => trade(i)),
      blocked: [],
      equity: [
        { time: T0, equity: 10_000 },
        { time: T0 + HOUR, equity: 10_100 },
        { time: T0 + 2 * HOUR, equity: 10_050 },
      ],
      metrics: m,
      dataQuality: [
        {
          exchange: 'binance',
          symbol: 'BTCUSDT',
          interval: '1d',
          firstOpenTime: T0,
          lastOpenTime: T0 + 100 * 24 * HOUR,
          bars: 101,
          missingBars: 0,
          gaps: [],
          duplicates: 0,
          outOfOrder: 0,
          zeroVolumeBars: 0,
          ok: true,
          problems: [],
        },
      ],
      dataHash: '03e3694c6d6c8ee10d91e9773f5d07eddfc21cbc5164a94d06cf1537de306fe4',
      startedAt: '2026-12-08T05:04:22.183Z',
      durationMs: 10,
    },
    report: '# PA-14 report\n\nSome **markdown**.\n',
    reportTruncated: false,
    equitySampling: {
      downsampled: true,
      method: 'min-max-buckets',
      originalPoints: 3256,
      returnedPoints: 3,
      note: 'Equity curve downsampled from 3256 to 3 points for display (per-bucket min/max kept). Metrics are computed on the full curve.',
    },
    blockedSampling: {
      truncated: false,
      total: 19,
      returned: 19,
      byReason: { 'max-concurrent': 12, cooldown: 7 },
    },
    validation: null,
    ...overrides,
  }
}

export function botStatus(overrides: Partial<BotStatus> = {}): BotStatus {
  return {
    botId: 'team01-majors',
    paperOnly: true,
    fillModel: 'Bar-based, identical to the backtest.',
    strategyId: 'TEAM-01',
    strategyName: 'Team setup',
    params: {},
    exchange: 'mexc',
    interval: '1h',
    symbols: ['BTCUSDT', 'ETHUSDT'],
    running: true,
    mode: 'loop',
    pid: 4242,
    heartbeatAt: '2026-12-08T10:00:15.000Z',
    startedAt: '2026-12-08T09:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
    tradeStart: T0,
    lastProcessedTime: Date.UTC(2026, 11, 8, 9, 0),
    lastBars: [],
    equity: {
      initial: 10_000,
      realized: 10_050,
      current: 10_040,
      unrealizedPnl: -10,
      returnPct: 0.5,
    },
    openPositions: [
      {
        symbol: 'ETHUSDT',
        side: 'long',
        entryTime: Date.UTC(2026, 11, 8, 7, 0),
        entryPrice: 3500,
        qty: 0.1,
        initialStop: 3400,
        stop: 3450,
        barsHeld: 2,
        riskPerUnit: 100,
        lastClose: 3490,
        unrealizedPnl: -10,
        stopSource: 'trail',
        closeAtNextOpen: false,
      },
    ],
    pendingOrders: [],
    counts: {
      cycles: 30,
      barsProcessed: 60,
      catchUpBars: 10,
      dataGaps: 0,
      errors: 0,
      trades: 2,
      wins: 1,
      losses: 1,
      blocked: 3,
      blockedByReason: { 'shorts-disabled': 2, cooldown: 1 },
      events: 40,
    },
    metrics: metrics({ trades: 2, expectancyR: 0.25, expectancyCI95: [-1, 1.5], totalR: 0.5 }),
    lastError: null,
    processAlive: true,
    ...overrides,
  }
}

export function botList(): BotListResponse {
  return {
    paperOnly: true,
    notice: 'PAPER trading: simulated fills, no real orders are ever placed.',
    bots: [
      {
        botId: 'team01-majors',
        strategyId: 'TEAM-01',
        strategyName: 'Team setup',
        exchange: 'mexc',
        interval: '1h',
        symbols: ['BTCUSDT', 'ETHUSDT'],
        createdAt: '2026-12-01T00:00:00.000Z',
        processAlive: true,
        status: botStatus(),
        error: null,
      },
      {
        botId: 'old-bot',
        strategyId: 'PA-14',
        strategyName: '200-day high',
        exchange: 'mexc',
        interval: '1d',
        symbols: ['BTCUSDT'],
        createdAt: '2026-11-01T00:00:00.000Z',
        processAlive: false,
        status: botStatus({ botId: 'old-bot', running: true, processAlive: false }),
        error: null,
      },
    ],
  }
}

export function botDetail(): BotDetailResponse {
  const s = botStatus()
  return {
    paperOnly: true,
    notice: 'PAPER trading: simulated fills, no real orders are ever placed.',
    botId: s.botId,
    config: {
      version: 1,
      botId: s.botId,
      paperOnly: true,
      strategyId: 'TEAM-01',
      strategyName: 'Team setup',
      interval: '1h',
      htfIntervals: ['4h'],
      warmupBars: 50,
      params: { emaFast: 20 },
      symbols: ['BTCUSDT', 'ETHUSDT'],
      exchange: 'mexc',
      engine: runDetail().result.spec.config,
      windowBars: 500,
      historyBars: 300,
      createdAt: '2026-12-01T00:00:00.000Z',
      tradeStart: T0,
      fillModel: 'Bar-based, identical to the backtest.',
    },
    status: s,
    statusError: null,
    closedTrades: [trade(2), trade(1)],
    closedTradesTotal: 2,
    closedTradesError: null,
  }
}

export function botEvents(): BotEventsResponse {
  return {
    paperOnly: true,
    notice: 'PAPER trading: simulated fills, no real orders are ever placed.',
    botId: 'team01-majors',
    limit: 100,
    events: [
      {
        seq: 2,
        at: '2026-12-08T09:00:15.000Z',
        type: 'order-filled',
        catchUp: false,
        message: 'ETHUSDT long market entry filled at 3500',
        symbol: 'ETHUSDT',
        barTime: Date.UTC(2026, 11, 8, 8, 0),
      },
      {
        seq: 1,
        at: '2026-12-08T08:30:00.000Z',
        type: 'catch-up',
        catchUp: true,
        message: 'Catching up 10 missed bar(s)',
      },
    ],
  }
}
