import type { ChartInterval } from './chart-intervals.js'
import type { LadderEntryResult } from './ladder-sim.js'

export type PaperTradeStatus = 'pending' | 'active' | 'stopped' | 'completed' | 'cancelled'

export type PaperTradeEntry = {
  index: number
  price: number
  weight: number
  filled: boolean
  filledAt?: string
}

export type PaperTradePlan = {
  id: string
  symbol: string
  exchange: 'mexc'
  mode: 'long' | 'short'
  createdAt: string
  chartInterval: ChartInterval
  rangeStart: number
  rangeEnd: number
  stopLoss: number
  takeProfit: number
  entries: PaperTradeEntry[]
  riskBudget: number
  leverage: number
  status: PaperTradeStatus
  exitReason?: 'sl' | 'tp' | 'manual'
  closedAt?: string
  bridgeSnapshot?: { confidence: number; suggestedMode?: 'long' | 'short' }
}

export type PaperTradePnl = {
  unrealized: number
  realized: number
  total: number
}

export function createPaperTradeFromLadder(input: {
  symbol: string
  mode: 'long' | 'short'
  chartInterval: ChartInterval
  rangeStart: number
  rangeEnd: number
  stopLoss: number
  takeProfit: number
  entries: LadderEntryResult[]
  riskBudget: number
  leverage: number
  bridgeSnapshot?: PaperTradePlan['bridgeSnapshot']
}): Omit<PaperTradePlan, 'id'> {
  return {
    symbol: input.symbol.toUpperCase(),
    exchange: 'mexc',
    mode: input.mode,
    createdAt: new Date().toISOString(),
    chartInterval: input.chartInterval,
    rangeStart: input.rangeStart,
    rangeEnd: input.rangeEnd,
    stopLoss: input.stopLoss,
    takeProfit: input.takeProfit,
    entries: input.entries.map((e) => ({
      index: e.index,
      price: e.price,
      weight: e.weight,
      filled: false,
    })),
    riskBudget: input.riskBudget,
    leverage: input.leverage,
    status: 'pending',
    bridgeSnapshot: input.bridgeSnapshot,
  }
}

function entryFilled(mode: 'long' | 'short', entryPrice: number, lastPrice: number): boolean {
  if (mode === 'long') return lastPrice <= entryPrice
  return lastPrice >= entryPrice
}

function slHit(mode: 'long' | 'short', stopLoss: number, lastPrice: number): boolean {
  if (mode === 'long') return lastPrice <= stopLoss
  return lastPrice >= stopLoss
}

function tpHit(mode: 'long' | 'short', takeProfit: number, lastPrice: number): boolean {
  if (mode === 'long') return lastPrice >= takeProfit
  return lastPrice <= takeProfit
}

export function evaluatePaperTrade(plan: PaperTradePlan, lastPrice: number): PaperTradePlan {
  if (plan.status === 'cancelled' || plan.status === 'stopped' || plan.status === 'completed') {
    return plan
  }

  const now = new Date().toISOString()
  const entries = plan.entries.map((e) => {
    if (e.filled) return e
    if (entryFilled(plan.mode, e.price, lastPrice)) {
      return { ...e, filled: true, filledAt: now }
    }
    return e
  })

  const anyFilled = entries.some((e) => e.filled)

  if (slHit(plan.mode, plan.stopLoss, lastPrice)) {
    return {
      ...plan,
      entries,
      status: anyFilled ? 'stopped' : 'cancelled',
      exitReason: 'sl',
      closedAt: now,
    }
  }

  if (tpHit(plan.mode, plan.takeProfit, lastPrice) && anyFilled) {
    return {
      ...plan,
      entries,
      status: 'completed',
      exitReason: 'tp',
      closedAt: now,
    }
  }


  return {
    ...plan,
    entries,
    status: anyFilled ? 'active' : 'pending',
  }
}

export function paperTradePnl(plan: PaperTradePlan, lastPrice: number): PaperTradePnl {
  const filled = plan.entries.filter((e) => e.filled)
  if (filled.length === 0) {
    return { unrealized: 0, realized: 0, total: 0 }
  }

  const totalWeight = filled.reduce((s, e) => s + e.weight, 0)
  const avgEntry = filled.reduce((s, e) => s + e.price * e.weight, 0) / totalWeight
  const notional = plan.riskBudget * plan.leverage * (totalWeight / plan.entries.reduce((s, e) => s + e.weight, 0))
  const contracts = avgEntry > 0 ? notional / avgEntry : 0

  let unrealized = 0
  if (plan.mode === 'long') unrealized = (lastPrice - avgEntry) * contracts
  else unrealized = (avgEntry - lastPrice) * contracts

  let realized = 0
  if (plan.status === 'completed') {
    if (plan.mode === 'long') realized = (plan.takeProfit - avgEntry) * contracts
    else realized = (avgEntry - plan.takeProfit) * contracts
  } else if (plan.status === 'stopped') {
    if (plan.mode === 'long') realized = (plan.stopLoss - avgEntry) * contracts
    else realized = (avgEntry - plan.stopLoss) * contracts
  }

  return {
    unrealized: plan.status === 'active' || plan.status === 'pending' ? unrealized : 0,
    realized,
    total: realized + (plan.status === 'active' ? unrealized : 0),
  }
}

export function cancelPaperTrade(plan: PaperTradePlan): PaperTradePlan {
  if (plan.status !== 'pending' && plan.status !== 'active') return plan
  return {
    ...plan,
    status: 'cancelled',
    exitReason: 'manual',
    closedAt: new Date().toISOString(),
  }
}
