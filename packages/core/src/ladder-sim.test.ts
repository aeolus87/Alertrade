import { describe, it, expect } from 'vitest'
import {
  calculateLadder,
  distributeEntryPrices,
  entryWeights,
  ladderEntryPrices,
  marginFromEntryRisk,
  slDistancePct,
} from './ladder-sim.js'

describe('entryWeights', () => {
  it('returns geometric weights 1 toward first entry, rising toward last', () => {
    expect(entryWeights(2)).toEqual([1, 3])
    expect(entryWeights(5)).toEqual([1, 3, 9, 27, 81])
  })
})

describe('ladderEntryPrices', () => {
  it('lists short low to high (toward SL above)', () => {
    expect(ladderEntryPrices('short', 0.446, 0.47, 4)[0]).toBe(0.446)
    expect(ladderEntryPrices('short', 0.446, 0.47, 4)[3]).toBe(0.47)
  })

  it('lists long high to low (entry 1 first to fill, last nearest SL)', () => {
    expect(ladderEntryPrices('long', 0.029106, 0.03198, 4)).toEqual([
      0.03198,
      0.031022,
      0.030064,
      0.029106,
    ])
  })
})

describe('distributeEntryPrices', () => {
  it('spaces entries evenly across range low to high', () => {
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
  it('matches short reference: weight rises with entry # toward SL', () => {
    const result = calculateLadder({
      mode: 'short',
      rangeStart: 0.446,
      rangeEnd: 0.47,
      stopLoss: 0.48,
      takeProfit: 0.34,
      riskBudget: 5,
      leverage: 200,
      numEntries: 4,
    })
    expect(result.summary.totalPnlSl).toBeCloseTo(5, 4)
    expect(result.entries[0]).toMatchObject({ price: 0.446, weight: 1 })
    expect(result.entries[3]).toMatchObject({ price: 0.47, weight: 27 })
    expect(result.entries[3].margin).toBeGreaterThan(result.entries[0].margin)
    expect(result.summary.weightedAvgEntry).toBeCloseTo(0.4664, 3)
    expect(result.summary.totalPosition).toBeCloseTo(171.47, -1)
  })

  it('long entry #1 is top of range, last entry nearest SL with heaviest weight', () => {
    const result = calculateLadder({
      mode: 'long',
      rangeStart: 0.029106,
      rangeEnd: 0.03198,
      stopLoss: 0.02806,
      takeProfit: 0.065,
      riskBudget: 7,
      leverage: 50,
      numEntries: 4,
    })
    expect(result.summary.totalPnlSl).toBeCloseTo(7, 4)
    expect(result.entries[0]).toMatchObject({ price: 0.03198, weight: 1 })
    expect(result.entries[3]).toMatchObject({ price: 0.029106, weight: 27 })
    expect(result.entries[3].margin).toBeGreaterThan(result.entries[0].margin)
    expect(result.entries[3].pnlIfSl).toBeGreaterThan(result.entries[0].pnlIfSl)
  })

  it('total SL loss equals risk budget for multi-entry short', () => {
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
    expect(result.entries[2].weight).toBe(9)
    expect(result.entries[2].pnlIfSl).toBeGreaterThan(result.entries[0].pnlIfSl)
  })

  it('computes long P&L and liquidation on bottom rung', () => {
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
    expect(result.entries[0]).toMatchObject({ price: 110, weight: 1 })
    expect(result.entries[1]).toMatchObject({ price: 100, weight: 3 })
    const nearSl = result.entries[1]
    expect(nearSl.margin).toBeGreaterThan(result.entries[0].margin)
    expect(result.summary.totalPnlSl).toBeCloseTo(40, 8)
    expect(nearSl.liqPrice).toBeCloseTo(100 * (1 - 1 / 200), 5)
    expect(nearSl.pnlIfTp).toBeCloseTo((120 - 100) * nearSl.contracts, 5)
  })
})
