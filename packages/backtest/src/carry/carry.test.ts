import { describe, expect, it } from 'vitest'
import type { Candle } from '../types.js'
import type { FundingPoint } from '../data/funding.js'
import {
  DAY_MS,
  decidePositions,
  positionPath,
  simulateCarry,
  trailingFundingPct,
  type CarryCoin,
  type CarryCosts,
  type CarryInput,
  type CarryParams,
} from './simulate.js'
import { placeboNets } from './validate.js'

// 2024-01-01 is a Monday.
const D0 = Date.UTC(2024, 0, 1) / DAY_MS
const FREE: CarryCosts = { spotFeePct: 0, perpFeePct: 0, slippageBps: 0 }
const PARAMS: CarryParams = {
  lookbackDays: 14,
  entryAnnualPct: 10,
  exitAnnualPct: 0,
  maxPositions: 10,
  positionPct: 5,
}

function bars(
  days: number,
  price: (d: number) => number,
  skip: number[] = [],
): Map<number, Candle> {
  const m = new Map<number, Candle>()
  for (let i = 0; i < days; i++) {
    if (skip.includes(i)) continue
    const p = price(i)
    const prev = i === 0 ? p : price(i - 1)
    m.set(D0 + i, {
      openTime: (D0 + i) * DAY_MS,
      open: prev,
      high: Math.max(p, prev),
      low: Math.min(p, prev),
      close: p,
      volume: 1,
    })
  }
  return m
}

/** Funding every 8h from day 0; `rate(dayIndex)` per settlement. */
function funding(days: number, rate: (d: number) => number): FundingPoint[] {
  const out: FundingPoint[] = []
  for (let i = 0; i < days; i++) {
    for (const h of [0, 8, 16])
      out.push({ time: (D0 + i) * DAY_MS + h * 3_600_000, rate: rate(i), intervalHours: 8 })
  }
  return out
}

function coin(
  key: string,
  o: {
    days?: number
    rate?: (d: number) => number
    price?: (d: number) => number
    perpPrice?: (d: number) => number
    skipPerp?: number[]
  } = {},
): CarryCoin {
  const days = o.days ?? 70
  return {
    key,
    perp: key,
    mult: 1,
    spot: bars(days, o.price ?? (() => 100)),
    perpBars: bars(days, o.perpPrice ?? o.price ?? (() => 100), o.skipPerp),
    funding: funding(days, o.rate ?? (() => 0.0003)),
  }
}

const input = (coins: CarryCoin[]): CarryInput => ({ coins, isMember: () => true })

describe('trailing funding signal', () => {
  it('uses only settlements strictly before the decision time and needs coverage', () => {
    const f = funding(30, (d) => (d < 20 ? 0.0001 : 0.01))
    const t = (D0 + 20) * DAY_MS // day 20 00:00: its own settlement (0.01) is excluded
    expect(trailingFundingPct(f, t, 14)).toBeCloseTo(0.0001 * 3 * 365 * 100, 9)
    expect(trailingFundingPct(f, (D0 + 5) * DAY_MS, 14)).toBeNull() // not enough history
  })
})

describe('decidePositions', () => {
  it('enters on a Monday when funding is high and exits when it turns negative', () => {
    const c = coin('AUSDT', { rate: (d) => (d < 35 ? 0.0003 : -0.0003) })
    const plan = decidePositions(input([c]), PARAMS, D0, D0 + 70)
    expect(plan).toHaveLength(1)
    expect(plan[0].entryDay).toBe(D0 + 14) // first Monday with 13+ days of history
    expect(new Date(plan[0].entryDay * DAY_MS).getUTCDay()).toBe(1)
    expect(plan[0].exitReason).toBe('signal')
    expect(plan[0].exitDay).toBe(D0 + 49) // the trailing 14-day mean turns ≤ 0 on day 49's decision
  })

  it('ranks by funding when slots are short', () => {
    const plan = decidePositions(
      input([coin('LOW', { rate: () => 0.0002 }), coin('HIGH', { rate: () => 0.0009 })]),
      { ...PARAMS, maxPositions: 1 },
      D0,
      D0 + 30,
    )
    expect(plan.map((p) => p.key)).toStrictEqual(['HIGH'])
  })

  it('never looks ahead: changing the future does not change earlier decisions', () => {
    const a = decidePositions(
      input([coin('X', { rate: (d) => (d % 20 < 10 ? 0.0004 : -0.0004) })]),
      PARAMS,
      D0,
      D0 + 70,
    )
    const b = decidePositions(
      input([coin('X', { rate: (d) => (d >= 50 ? 0.05 / 3 : d % 20 < 10 ? 0.0004 : -0.0004) })]),
      PARAMS,
      D0,
      D0 + 70,
    )
    const before = (ps: typeof a) =>
      ps
        .filter((p) => p.entryDay < D0 + 50)
        .map((p) => ({
          ...p,
          ...(p.exitDay !== null && p.exitDay < D0 + 50
            ? {}
            : { exitDay: 'later', exitReason: 'later' }),
        }))
    expect(before(b)).toStrictEqual(before(a))
  })

  it('missing bars alone never force an exit', () => {
    const c = coin('G', { skipPerp: [21] }) // the Monday of day 21 has no perp bar
    const plan = decidePositions(input([c]), PARAMS, D0, D0 + 70)
    expect(plan).toHaveLength(1)
    expect(plan[0].exitReason).toBe('end')
  })
})

describe('positionPath', () => {
  it('flat prices, no costs: earns exactly the funding settled inside the holding period', () => {
    const c = coin('F', { rate: () => 0.0001 })
    const r = positionPath(
      c,
      { entryDay: D0 + 14, exitDay: D0 + 21, exitReason: 'signal', signalPct: 0 },
      500,
      FREE,
      D0 + 70,
    )
    // 7 days × 3 settlements, minus the one at the entry open (00:00 day 14), plus none at the exit open.
    expect(r.fundingPnl).toBeCloseTo(500 * 0.0001 * (7 * 3 - 1), 9)
    expect(r.spotPnl + r.perpPnl).toBeCloseTo(0, 9)
    expect(r.net).toBeCloseTo(r.fundingPnl, 9)
  })

  it('price moves cancel across the two legs; fees and slippage are charged on four fills', () => {
    const price = (d: number) => 100 * (1 + 0.01 * d)
    const c = coin('P', { price, rate: () => 0 })
    const costs: CarryCosts = { spotFeePct: 0.1, perpFeePct: 0.05, slippageBps: 5 }
    const r = positionPath(
      c,
      { entryDay: D0 + 14, exitDay: D0 + 28, exitReason: 'signal', signalPct: 0 },
      500,
      costs,
      D0 + 70,
    )
    expect(Math.abs(r.spotPnl + r.perpPnl)).toBeLessThan(500 * 0.003) // slippage only, ~4 × 5 bps
    expect(r.fees).toBeGreaterThan(500 * 0.0029)
    expect(r.net).toBeLessThan(0)
  })

  it('a widening basis hurts the short perp leg', () => {
    const c = coin('B', { perpPrice: (d) => (d < 20 ? 100 : 105), rate: () => 0 })
    const r = positionPath(
      c,
      { entryDay: D0 + 14, exitDay: D0 + 28, exitReason: 'signal', signalPct: 0 },
      500,
      FREE,
      D0 + 70,
    )
    expect(r.perpPnl).toBeCloseTo(-25, 9)
  })
})

describe('simulateCarry and placebo', () => {
  it('equity is the starting equity plus the sum of position P&L', () => {
    const inp = input([coin('A'), coin('B', { rate: () => 0.0005 })])
    const run = simulateCarry(inp, PARAMS, FREE, {
      startDay: D0,
      endDay: D0 + 70,
      initialEquity: 10_000,
    })
    const net = run.positions.reduce((s, p) => s + p.net, 0)
    expect(run.equity.at(-1)?.equity).toBeCloseTo(10_000 + net, 6)
    expect(run.equity).toHaveLength(70)
  })

  it('placebo is deterministic and sorted', () => {
    const inp = input([
      coin('A'),
      coin('B', { rate: () => 0.0005 }),
      coin('C', { rate: () => -0.0002 }),
    ])
    const run = simulateCarry(inp, PARAMS, FREE, {
      startDay: D0,
      endDay: D0 + 70,
      initialEquity: 10_000,
    })
    const a = placeboNets(inp, run, 50, 3)
    expect([...a]).toStrictEqual([...placeboNets(inp, run, 50, 3)])
    expect([...a]).toStrictEqual([...a].sort((x, y) => x - y))
  })
})
