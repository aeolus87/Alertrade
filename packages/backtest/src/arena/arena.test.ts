import { describe, expect, it } from 'vitest'
import type { Candle, Trade } from '../types.js'
import {
  barsIn,
  equalWeightCurve,
  holdCurve,
  maxDrawdownOf,
  trendCurve,
  type BenchmarkCosts,
} from './benchmarks.js'
import {
  botStatsAt,
  DAY_MS,
  decide,
  failedChecks,
  utcMs,
  type ArenaRules,
  type BenchmarkSet,
  type BotWindowStats,
} from './evaluate.js'

const FREE: BenchmarkCosts = { feePct: 0, slippageBps: 0 }
const T0 = utcMs('2026-12-09')

function bar(day: number, open: number, close: number): Candle {
  return {
    openTime: T0 + day * DAY_MS,
    open,
    high: Math.max(open, close),
    low: Math.min(open, close),
    close,
    volume: 1,
  }
}

function trade(exitDay: number, r: number): Trade {
  return {
    id: `t${exitDay}`,
    strategyId: 'X',
    symbol: 'BTCUSDT',
    side: 'long',
    signalTime: T0,
    entryTime: T0,
    entryPrice: 100,
    qty: 1,
    initialStop: 90,
    exitTime: T0 + exitDay * DAY_MS,
    exitPrice: 100 + r * 10,
    exitReason: 'stop',
    riskPerUnit: 10,
    grossPnl: r * 10,
    fees: 0,
    netPnl: r * 10,
    rMultiple: r,
    barsHeld: 1,
    maeR: 0,
    mfeR: 0,
  }
}

const RULES: ArenaRules = {
  start: '2026-12-09',
  interim: '2027-03-09',
  verdict: '2027-06-07',
  extension: '2027-12-09',
  minTrades: 20,
  killDrawdownPct: 30,
  trendSmaDays: 200,
  benchmarkCosts: { feePct: 0.1, slippageBps: 5 },
}

function stats(over: Partial<BotWindowStats> = {}): BotWindowStats {
  return {
    trades: 25,
    wins: 10,
    returnPct: 12,
    maxDrawdownPct: 8,
    expectancyR: 0.3,
    sharpe: 1,
    days: 180,
    ...over,
  }
}

function benchSet(hold: number, trend: number, own: number, holdDd = 20): BenchmarkSet {
  return {
    btcHold: { returnPct: hold, maxDrawdownPct: holdDd, bars: 180 },
    btcTrend: { returnPct: trend, maxDrawdownPct: 5, bars: 180 },
    ownCoins: { returnPct: own, maxDrawdownPct: 30, bars: 180 },
  }
}

describe('arena benchmarks', () => {
  it('counts only bars fully closed by the end of the window', () => {
    const c = [bar(-1, 1, 1), bar(0, 1, 1), bar(1, 1, 1), bar(2, 1, 1)]
    expect(barsIn(c, T0, T0 + 2 * DAY_MS, DAY_MS).map((b) => b.openTime)).toEqual([T0, T0 + DAY_MS])
  })

  it('holds from the first open and marks at closes', () => {
    const c = [bar(0, 100, 110), bar(1, 110, 88), bar(2, 88, 120)]
    const h = holdCurve(c, T0, T0 + 3 * DAY_MS, DAY_MS, FREE)
    expect(h?.returnPct).toBeCloseTo(20, 10)
    expect(h?.maxDrawdownPct).toBeCloseTo(20, 10) // 110 -> 88
    expect(h?.bars).toBe(3)
    expect(holdCurve(c, T0 + 5 * DAY_MS, T0 + 9 * DAY_MS, DAY_MS, FREE)).toBeNull()
  })

  it('pays the entry fee and slippage', () => {
    const c = [bar(0, 100, 100)]
    const h = holdCurve(c, T0, T0 + DAY_MS, DAY_MS, { feePct: 0.1, slippageBps: 5 })
    expect(h?.returnPct).toBeCloseTo((0.999 / 1.0005 - 1) * 100, 10)
  })

  it('drawdown starts from the initial value', () => {
    expect(maxDrawdownOf([0.9, 1.2, 0.6])).toBeCloseTo(50, 10)
    expect(maxDrawdownOf([1.1, 1.2])).toBe(0)
  })

  it('trend benchmark holds only after a close above the moving average', () => {
    // 3-day average. History closes 10, 10, 10; then the window.
    const c = [
      bar(-3, 10, 10),
      bar(-2, 10, 10),
      bar(-1, 10, 10), // prev close 10 = avg 10: not above -> cash on day 0
      bar(0, 10, 12), // day 0 in cash; close 12 > avg 10 -> buy day 1
      bar(1, 12, 15), // held: 12 -> 15 (+25%)
      bar(2, 15, 9), // prev close 15 > avg(10,12,15) -> still held: 15 -> 9
      bar(3, 9, 30), // prev close 9 < avg(12,15,9)=12 -> sold at 9, in cash
    ]
    const t = trendCurve(c, T0, T0 + 4 * DAY_MS, 3, FREE)
    expect(t?.bars).toBe(4)
    expect(t?.returnPct).toBeCloseTo((9 / 12 - 1) * 100, 10)
    expect(t?.maxDrawdownPct).toBeCloseTo((1 - 9 / 15) * 100, 10)
  })

  it('trend benchmark needs contiguous history before the window', () => {
    const short = [bar(-1, 10, 10), bar(0, 10, 10)]
    expect(trendCurve(short, T0, T0 + DAY_MS, 3, FREE)).toBeNull()
    const gap = [bar(-5, 10, 10), bar(-2, 10, 10), bar(-1, 10, 10), bar(0, 10, 10)]
    expect(trendCurve(gap, T0, T0 + DAY_MS, 3, FREE)).toBeNull()
  })

  it('equal weight keeps a late coin in cash until its first bar', () => {
    const a = [bar(0, 100, 200), bar(1, 200, 200)]
    const b = [bar(1, 10, 5)]
    const e = equalWeightCurve([a, b], T0, T0 + 2 * DAY_MS, DAY_MS, FREE)
    // day 0: 0.5 * 2 + 0.5 cash = 1.5; day 1: 1.0 + 0.5 * 0.5 = 1.25
    expect(e?.returnPct).toBeCloseTo(25, 10)
    expect(e?.maxDrawdownPct).toBeCloseTo((1 - 1.25 / 1.5) * 100, 10)
  })
})

describe('arena verdict', () => {
  it('window stats use trades exited and equity marked before the end', () => {
    const trades = [trade(3, 1), trade(10, -1)]
    const equity = [
      { time: T0 + DAY_MS, equity: 10_000 },
      { time: T0 + 4 * DAY_MS, equity: 10_100 },
      { time: T0 + 11 * DAY_MS, equity: 9_000 },
    ]
    const s = botStatsAt(trades, equity, 10_000, T0, T0 + 5 * DAY_MS)
    expect(s.trades).toBe(1)
    expect(s.wins).toBe(1)
    expect(s.returnPct).toBeCloseTo(1, 10)
    expect(s.days).toBe(4)
    expect(s.sharpe).toBeNull()
    const all = botStatsAt(trades, equity, 10_000, T0, T0 + 40 * DAY_MS)
    expect(all.trades).toBe(2)
    expect(all.returnPct).toBeCloseTo(-10, 10)
  })

  it('passes only when every check holds', () => {
    expect(failedChecks(stats(), benchSet(5, 2, -10), RULES)).toEqual([])
    const fails = failedChecks(
      stats({ trades: 5, returnPct: 3, maxDrawdownPct: 31 }),
      benchSet(5, 2, -10, 25),
      RULES,
    )
    expect(fails).toEqual([
      'trades 5 < 20',
      'return 3.00% not > BTC hold 5.00%',
      'max DD 31.0% >= 30%',
      'max DD 31.0% > BTC hold 25.0%',
    ])
    expect(failedChecks(stats({ returnPct: 0 }), benchSet(-20, 0, -30), RULES)).toContain(
      'return 0.00% not > 0',
    )
    expect(failedChecks(stats(), { ...benchSet(1, 1, 1), btcTrend: null }, RULES)).toEqual([
      'BTC trend unavailable',
    ])
  })

  it('is RUNNING before the verdict date, except for the drawdown kill', () => {
    const now = utcMs('2027-01-01')
    const running = decide(now, RULES, () => ({
      bot: stats({ trades: 2 }),
      bench: benchSet(1, 0, 0),
    }))
    expect(running.state).toBe('RUNNING')
    expect(running.reasons).toEqual(['trades 2 < 20'])
    expect(running.nextDecision).toBe('2027-06-07')
    const killed = decide(now, RULES, () => ({
      bot: stats({ maxDrawdownPct: 30 }),
      bench: benchSet(1, 0, 0, 50),
    }))
    expect(killed.state).toBe('FAIL')
  })

  it('judges on the verdict window, not on later bars', () => {
    const verdict = utcMs('2027-06-07')
    const seen: number[] = []
    const v = decide(verdict + 30 * DAY_MS, RULES, (end) => {
      seen.push(end)
      return end === verdict
        ? { bot: stats(), bench: benchSet(5, 2, -10) }
        : { bot: stats({ returnPct: -50 }), bench: benchSet(5, 2, -10) }
    })
    expect(v.state).toBe('PASS')
    expect(seen).toEqual([verdict])
  })

  it('extends once with too few trades, then applies the same rule', () => {
    const verdict = utcMs('2027-06-07')
    const extension = utcMs('2027-12-09')
    const few = (end: number) => ({
      bot: stats({ trades: end >= extension ? 22 : 12 }),
      bench: benchSet(5, 2, -10),
    })
    const mid = decide(verdict + 10 * DAY_MS, RULES, few)
    expect(mid.state).toBe('INCONCLUSIVE')
    expect(mid.reasons).toEqual([
      'only 12 trades on 2027-06-07 (need 20); extended to 2027-12-09',
      'now: trades 12 < 20',
    ])
    expect(mid.nextDecision).toBe('2027-12-09')
    expect(decide(extension, RULES, few).state).toBe('PASS')
    const never = () => ({ bot: stats({ trades: 12 }), bench: benchSet(5, 2, -10) })
    const final = decide(extension, RULES, never)
    expect(final.state).toBe('FAIL')
    expect(final.reasons).toEqual(['trades 12 < 20'])
  })
})
