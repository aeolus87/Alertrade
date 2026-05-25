import { describe, it, expect } from 'vitest'
import {
  calculateLadder,
  distributeEntryPrices,
  entryWeights,
  marginFromEntryRisk,
  slDistancePct,
} from './ladder-sim.js'

describe('entryWeights', () => {
  it('returns geometric weights for entry count', () => {
    expect(entryWeights(2)).toEqual([1, 3])
    expect(entryWeights(5)).toEqual([1, 3, 9, 27, 81])
  })
})

describe('distributeEntryPrices', () => {
  it('spaces entries evenly across range', () => {
    expect(distributeEntryPrices(100, 200, 3)).toEqual([100, 150, 200])
  })
})

describe('marginFromEntryRisk', () => {
  it('sizes margin so SL loss equals entry risk', () => {
    const entryRisk = 5
    const entryPrice = 100
    const slPrice = 105
    const leverage = 200
    const slPct = slDistancePct('short', entryPrice, slPrice)
    const margin = marginFromEntryRisk(entryRisk, slPct, leverage)
    const contracts = (margin * leverage) / entryPrice
    const slLoss = (slPrice - entryPrice) * contracts
    expect(slLoss).toBeCloseTo(entryRisk, 8)
  })
})

describe('calculateLadder', () => {
  it('total SL loss equals risk budget exactly', () => {
    const result = calculateLadder({
      mode: 'short',
      rangeStart: 100,
      rangeEnd: 110,
      stopLoss: 115,
      takeProfit: 90,
      riskBudget: 5,
      leverage: 200,
      numEntries: 3,
    })
    expect(result.summary.totalPnlSl).toBeCloseTo(5, 8)
    expect(result.entries).toHaveLength(3)
    expect(result.entries[0].entryRisk).toBeCloseTo(5 / 13, 8)
    expect(result.entries[2].entryRisk).toBeCloseTo((5 * 9) / 13, 8)
    result.entries.forEach((e) => {
      expect(e.pnlIfSl).toBeCloseTo(e.entryRisk, 8)
    })
  })

  it('computes short P&L formulas', () => {
    const result = calculateLadder({
      mode: 'short',
      rangeStart: 100,
      rangeEnd: 100,
      stopLoss: 105,
      takeProfit: 95,
      riskBudget: 13,
      leverage: 200,
      numEntries: 2,
    })
    const entry = result.entries[0]
    expect(entry.pnlIfSl).toBeCloseTo(entry.entryRisk, 8)
    expect(entry.pnlIfTp).toBeCloseTo((100 - 95) * entry.contracts, 5)
    expect(entry.liqPrice).toBeCloseTo(100 * (1 + 1 / 200), 5)
    expect(result.summary.totalPnlSl).toBeCloseTo(13, 8)
  })

  it('computes long P&L and liquidation', () => {
    const result = calculateLadder({
      mode: 'long',
      rangeStart: 100,
      rangeEnd: 110,
      stopLoss: 95,
      takeProfit: 120,
      riskBudget: 40,
      leverage: 200,
      numEntries: 2,
    })
    const entry = result.entries[0]
    expect(entry.pnlIfSl).toBeCloseTo(entry.entryRisk, 8)
    expect(entry.pnlIfTp).toBeCloseTo((120 - 100) * entry.contracts, 5)
    expect(entry.liqPrice).toBeCloseTo(100 * (1 - 1 / 200), 5)
    expect(result.summary.totalPnlSl).toBeCloseTo(40, 8)
  })
})
