/**
 * Builders shared by the engine tests (tiny synthetic candle arrays, scripted strategies, round
 * cost numbers). Not exported from the package barrel.
 */
import {
  INTERVAL_MS,
  type Candle,
  type CostModel,
  type EngineConfig,
  type ExitInstruction,
  type Interval,
  type RiskConfig,
  type Signal,
  type Strategy,
  type StrategyContext,
} from '../types.js'
import { mulberry32 } from './prng.js'
import { Simulator } from './simulator.js'

/** 2024-01-01T00:00:00Z */
export const T0 = Date.UTC(2024, 0, 1)
export const H = INTERVAL_MS['1h']

/** Round numbers so expected values can be computed by hand. */
export const TEST_COSTS: CostModel = {
  takerFeePct: 0.1,
  makerFeePct: 0.05,
  slippageBps: 10,
  stopSlippageBps: 20,
}

export const TEST_RISK: RiskConfig = {
  initialEquity: 10_000,
  riskPct: 1,
  compounding: false,
  maxConcurrentPositions: 10,
  maxLossesPerDay: 0,
  cooldownBarsAfterLoss: 0,
  allowShorts: true,
  maxNotionalPct: 100,
}

export function testConfig(
  risk: Partial<RiskConfig> = {},
  costs: Partial<CostModel> = {},
): EngineConfig {
  return { costs: { ...TEST_COSTS, ...costs }, risk: { ...TEST_RISK, ...risk } }
}

/** OHLC rows -> candles at T0 + i × interval. */
export function candles(rows: Array<[number, number, number, number]>, t0 = T0, ms = H): Candle[] {
  return rows.map(([open, high, low, close], i) => ({
    openTime: t0 + i * ms,
    open,
    high,
    low,
    close,
    volume: 1,
  }))
}

export interface ScriptOptions {
  id?: string
  interval?: Interval
  htfIntervals?: Interval[]
  warmupBars?: number
  /** Signal to emit at the close of bar `index` (per symbol), or null. */
  signal?: (ctx: StrategyContext) => Signal | null
  manage?: (ctx: StrategyContext) => ExitInstruction | null
}

export function scripted(options: ScriptOptions): Strategy {
  const strategy: Strategy = {
    id: options.id ?? 'TEST',
    name: 'scripted test strategy',
    interval: options.interval ?? '1h',
    htfIntervals: options.htfIntervals,
    warmupBars: options.warmupBars ?? 0,
    defaultParams: {},
    sides: ['long', 'short'],
    onBar: (ctx) => (options.signal ? options.signal(ctx) : null),
  }
  if (options.manage) strategy.manage = options.manage
  return strategy
}

/** Signals keyed by bar index (single-symbol scenarios). */
export function at(byIndex: Record<number, Signal>): (ctx: StrategyContext) => Signal | null {
  return (ctx) => byIndex[ctx.index] ?? null
}

/** Feed one symbol's bars into a fresh Simulator, calling `after` after each bar. */
export function drive(
  strategy: Strategy,
  bars: Candle[],
  config: EngineConfig,
  after?: (sim: Simulator, index: number) => void,
  symbol = 'TESTUSDT',
): Simulator {
  const sim = new Simulator({ strategy, config })
  for (let i = 0; i < bars.length; i++) {
    sim.onBar(symbol, { candles: bars, index: i })
    sim.markToMarket(bars[i].openTime + INTERVAL_MS[strategy.interval])
    after?.(sim, i)
  }
  sim.finish()
  return sim
}

/** Deterministic random-walk candles (for determinism, snapshot and perf tests). */
export function randomWalk(
  count: number,
  seed: number,
  t0 = T0,
  ms = H,
  startPrice = 100,
): Candle[] {
  const rand = mulberry32(seed)
  const out: Candle[] = new Array(count)
  let price = startPrice
  for (let i = 0; i < count; i++) {
    const open = price
    const close = Math.max(0.01, open * (1 + (rand() - 0.5) * 0.02))
    const high = Math.max(open, close) * (1 + rand() * 0.006)
    const low = Math.min(open, close) * (1 - rand() * 0.006)
    out[i] = { openTime: t0 + i * ms, open, high, low, close, volume: 1 + rand() * 100 }
    price = close
  }
  return out
}

/**
 * A busy strategy exercising every engine path: all entry types, both sides, targets, ATR and
 * percent trailing, time stops, manage() closes and stop moves, plus a memoised indicator.
 */
export function busyStrategy(id = 'BUSY'): Strategy {
  return {
    id,
    name: 'busy test strategy',
    interval: '1h',
    htfIntervals: ['4h'],
    warmupBars: 20,
    defaultParams: { lookback: 10 },
    sides: ['long', 'short'],
    onBar(ctx) {
      const lookback = ctx.params.lookback as number
      const sma = ctx.memo('sma', () => {
        const out = new Array<number>(ctx.candles.length).fill(Number.NaN)
        let sum = 0
        for (let i = 0; i < ctx.candles.length; i++) {
          sum += ctx.candles[i].close
          if (i >= lookback) sum -= ctx.candles[i - lookback].close
          if (i >= lookback - 1) out[i] = sum / lookback
        }
        return out
      })
      const i = ctx.index
      const c = ctx.candles[i]
      const htf = ctx.htf('4h')
      const htfUp =
        htf.index >= 1 && htf.candles[htf.index].close > htf.candles[htf.index - 1].close
      const k = i % 7
      if (k === 0) return null
      const long = c.close > sma[i] === htfUp ? true : i % 3 === 0
      const side = long ? 'long' : 'short'
      const d = long ? 1 : -1
      if (k === 1) {
        return {
          side,
          entry: 'market',
          stop: c.close * (1 - d * 0.01),
          target: c.close * (1 + d * 0.02),
          tag: 'm',
        }
      }
      if (k === 2) {
        return {
          side,
          entry: 'stop',
          price: c.close * (1 + d * 0.002),
          stop: c.close * (1 - d * 0.008),
          expiryBars: 2,
          trailing: { type: 'atr', multiple: 2, period: 5 },
          tag: 's',
        }
      }
      if (k === 3) {
        return {
          side,
          entry: 'limit',
          price: c.close * (1 - d * 0.002),
          stop: c.close * (1 - d * 0.01),
          target: c.close * (1 + d * 0.015),
          timeStopBars: 6,
        }
      }
      if (k === 4) {
        return {
          side,
          entry: 'market',
          stop: c.close * (1 - d * 0.012),
          trailing: { type: 'percent', pct: 0.8 },
        }
      }
      if (k === 5) return { side, entry: 'market', stop: c.close * (1 + d * 0.01) }
      return { side, entry: 'market', stop: c.close * (1 - d * 0.015), timeStopBars: 4 }
    },
    manage(ctx) {
      const p = ctx.position
      if (p === null) return null
      const c = ctx.candles[ctx.index]
      if (p.barsHeld >= 5 && ctx.index % 5 === 0) return { action: 'close', reason: 'stale' }
      if (p.barsHeld === 2) {
        const be = p.entryPrice
        const inProfit = p.side === 'long' ? c.close > be * 1.003 : c.close < be * 0.997
        if (inProfit) return { action: 'moveStop', stop: be, reason: 'breakeven' }
        // A widening request: must be ignored by the engine.
        return { action: 'moveStop', stop: p.side === 'long' ? p.stop * 0.9 : p.stop * 1.1 }
      }
      return null
    },
  }
}

/** Resample hourly candles into 4h candles aligned to UTC 4h boundaries. */
export function to4h(hourly: readonly Candle[]): Candle[] {
  const out: Candle[] = []
  const ms = INTERVAL_MS['4h']
  for (const c of hourly) {
    const bucket = Math.floor(c.openTime / ms) * ms
    const last = out[out.length - 1]
    if (last !== undefined && last.openTime === bucket) {
      last.high = Math.max(last.high, c.high)
      last.low = Math.min(last.low, c.low)
      last.close = c.close
      last.volume += c.volume
    } else {
      out.push({ ...c, openTime: bucket })
    }
  }
  return out
}
