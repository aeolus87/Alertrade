import { describe, it, expect } from 'vitest'
import {
  cancelPaperTrade,
  createPaperTradeFromLadder,
  evaluatePaperTrade,
  paperTradePnl,
  type PaperTradePlan,
} from './paper-trade.js'
import type { LadderEntryResult } from './ladder-sim.js'

function basePlan(overrides: Partial<PaperTradePlan> = {}): PaperTradePlan {
  return {
    id: 'test-1',
    symbol: 'BTCUSDT',
    exchange: 'mexc',
    mode: 'long',
    createdAt: '2026-01-01T00:00:00.000Z',
    chartInterval: '1h',
    rangeStart: 100,
    rangeEnd: 110,
    stopLoss: 95,
    takeProfit: 120,
    entries: [
      { index: 1, price: 110, weight: 1, filled: false },
      { index: 2, price: 105, weight: 3, filled: false },
      { index: 3, price: 100, weight: 9, filled: false },
    ],
    riskBudget: 10,
    leverage: 100,
    status: 'pending',
    ...overrides,
  }
}

const ladderEntries: LadderEntryResult[] = [
  { index: 1, price: 110, weight: 1, entryRisk: 1, margin: 1, position: 100, contracts: 0.9, liqPrice: 0, pnlIfSl: -1, pnlIfTp: 9 },
  { index: 2, price: 105, weight: 3, entryRisk: 3, margin: 3, position: 300, contracts: 2.8, liqPrice: 0, pnlIfSl: -3, pnlIfTp: 27 },
]

describe('createPaperTradeFromLadder', () => {
  it('creates pending plan from ladder entries', () => {
    const plan = createPaperTradeFromLadder({
      symbol: 'ethusdt',
      mode: 'short',
      chartInterval: '4h',
      rangeStart: 200,
      rangeEnd: 210,
      stopLoss: 215,
      takeProfit: 180,
      entries: ladderEntries,
      riskBudget: 5,
      leverage: 50,
    })
    expect(plan.symbol).toBe('ETHUSDT')
    expect(plan.status).toBe('pending')
    expect(plan.entries.every((e) => !e.filled)).toBe(true)
  })
})

describe('evaluatePaperTrade long', () => {
  it('fills entries when price drops to level', () => {
    const plan = basePlan()
    const next = evaluatePaperTrade(plan, 109)
    expect(next.entries[0].filled).toBe(true)
    expect(next.status).toBe('active')
  })

  it('partial fills before TP', () => {
    let plan = basePlan()
    plan = evaluatePaperTrade(plan, 109)
    plan = evaluatePaperTrade(plan, 104)
    expect(plan.entries.filter((e) => e.filled).length).toBe(2)
    expect(plan.status).toBe('active')
  })

  it('completes on TP hit', () => {
    let plan = basePlan()
    plan = evaluatePaperTrade(plan, 100)
    plan = evaluatePaperTrade(plan, 121)
    expect(plan.status).toBe('completed')
    expect(plan.exitReason).toBe('tp')
  })

  it('stops on SL after fill', () => {
    let plan = basePlan()
    plan = evaluatePaperTrade(plan, 109)
    plan = evaluatePaperTrade(plan, 94)
    expect(plan.status).toBe('stopped')
    expect(plan.exitReason).toBe('sl')
  })

  it('SL before any fill cancels', () => {
    const plan = basePlan({
      entries: [
        { index: 1, price: 80, weight: 1, filled: false },
        { index: 2, price: 85, weight: 3, filled: false },
      ],
      stopLoss: 95,
    })
    const next = evaluatePaperTrade(plan, 94)
    expect(next.status).toBe('cancelled')
    expect(next.entries.every((e) => !e.filled)).toBe(true)
  })
})

describe('evaluatePaperTrade short', () => {
  it('fills when price rises to entry', () => {
    const plan = basePlan({
      mode: 'short',
      rangeStart: 110,
      rangeEnd: 100,
      stopLoss: 115,
      takeProfit: 90,
      entries: [
        { index: 1, price: 100, weight: 1, filled: false },
        { index: 2, price: 105, weight: 3, filled: false },
      ],
    })
    const next = evaluatePaperTrade(plan, 101)
    expect(next.entries[0].filled).toBe(true)
    expect(next.status).toBe('active')
  })

  it('TP hit on short completes', () => {
    let plan = basePlan({
      mode: 'short',
      stopLoss: 115,
      takeProfit: 90,
      entries: [{ index: 1, price: 100, weight: 1, filled: false }],
    })
    plan = evaluatePaperTrade(plan, 100)
    plan = evaluatePaperTrade(plan, 89)
    expect(plan.status).toBe('completed')
  })
})

describe('paperTradePnl', () => {
  it('returns zero when no fills', () => {
    expect(paperTradePnl(basePlan(), 105).total).toBe(0)
  })

  it('computes unrealized for active long', () => {
    const plan = evaluatePaperTrade(basePlan(), 109)
    const pnl = paperTradePnl(plan, 112)
    expect(pnl.unrealized).not.toBe(0)
  })
})

describe('cancelPaperTrade', () => {
  it('cancels active plan', () => {
    let plan = evaluatePaperTrade(basePlan(), 109)
    plan = cancelPaperTrade(plan)
    expect(plan.status).toBe('cancelled')
    expect(plan.exitReason).toBe('manual')
  })
})
