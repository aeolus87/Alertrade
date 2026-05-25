export type StrategyMode = 'long' | 'short'

export type LadderEntryCount = 2 | 3 | 4 | 5

export type LadderInput = {
  mode: StrategyMode
  rangeStart: number
  rangeEnd: number
  stopLoss: number
  takeProfit: number
  riskBudget: number
  leverage: number
  numEntries: LadderEntryCount
}

export type LadderEntryResult = {
  index: number
  price: number
  weight: number
  entryRisk: number
  margin: number
  position: number
  contracts: number
  liqPrice: number
  pnlIfTp: number
  pnlIfSl: number
}

export type LadderSummary = {
  weightedAvgEntry: number
  totalPosition: number
  totalMargin: number
  totalPnlTp: number
  totalPnlSl: number
  riskReward: number
}

export type LadderResult = {
  entries: LadderEntryResult[]
  summary: LadderSummary
}

const WEIGHTS = [1, 3, 9, 27, 81] as const

export function entryWeights(count: LadderEntryCount): number[] {
  return WEIGHTS.slice(0, count)
}

export function distributeEntryPrices(rangeStart: number, rangeEnd: number, count: number): number[] {
  const low = Math.min(rangeStart, rangeEnd)
  const high = Math.max(rangeStart, rangeEnd)
  if (count <= 1) return [(low + high) / 2]
  return Array.from({ length: count }, (_, i) => low + ((high - low) * i) / (count - 1))
}

/** SL distance as fraction of entry price (always positive when SL is valid). */
export function slDistancePct(
  mode: StrategyMode,
  entryPrice: number,
  slPrice: number,
): number {
  if (entryPrice <= 0) return 0
  if (mode === 'short') return (slPrice - entryPrice) / entryPrice
  return (entryPrice - slPrice) / entryPrice
}

function pnlAtTp(mode: StrategyMode, entryPrice: number, tpPrice: number, contracts: number): number {
  if (mode === 'short') return (entryPrice - tpPrice) * contracts
  return (tpPrice - entryPrice) * contracts
}

function pnlAtSl(mode: StrategyMode, entryPrice: number, slPrice: number, contracts: number): number {
  if (mode === 'short') return (slPrice - entryPrice) * contracts
  return (entryPrice - slPrice) * contracts
}

function liqPrice(mode: StrategyMode, entryPrice: number, leverage: number): number {
  if (leverage <= 0) return 0
  if (mode === 'short') return entryPrice * (1 + 1 / leverage)
  return entryPrice * (1 - 1 / leverage)
}

/** Margin sized so SL hit loses exactly entryRisk. */
export function marginFromEntryRisk(
  entryRisk: number,
  slPct: number,
  leverage: number,
): number {
  if (entryRisk <= 0 || slPct <= 0 || leverage <= 0) return 0
  return entryRisk / (slPct * leverage)
}

export function calculateLadder(input: LadderInput): LadderResult {
  const weights = entryWeights(input.numEntries)
  const totalWeight = weights.reduce((sum, w) => sum + w, 0)
  const prices = distributeEntryPrices(input.rangeStart, input.rangeEnd, input.numEntries)

  const entries: LadderEntryResult[] = prices.map((price, i) => {
    const weight = weights[i]
    const entryRisk = input.riskBudget * (weight / totalWeight)
    const slPct = slDistancePct(input.mode, price, input.stopLoss)
    const margin = marginFromEntryRisk(entryRisk, slPct, input.leverage)
    const position = margin * input.leverage
    const contracts = price > 0 ? position / price : 0
    const pnlIfSl = pnlAtSl(input.mode, price, input.stopLoss, contracts)

    return {
      index: i + 1,
      price,
      weight,
      entryRisk,
      margin,
      position,
      contracts,
      liqPrice: liqPrice(input.mode, price, input.leverage),
      pnlIfTp: pnlAtTp(input.mode, price, input.takeProfit, contracts),
      pnlIfSl,
    }
  })

  const totalContracts = entries.reduce((s, e) => s + e.contracts, 0)
  const weightedAvgEntry =
    totalContracts > 0
      ? entries.reduce((s, e) => s + e.price * e.contracts, 0) / totalContracts
      : 0

  const totalPosition = entries.reduce((s, e) => s + e.position, 0)
  const totalMargin = entries.reduce((s, e) => s + e.margin, 0)
  const totalPnlTp = entries.reduce((s, e) => s + e.pnlIfTp, 0)
  const totalPnlSl = entries.reduce((s, e) => s + e.pnlIfSl, 0)
  const riskReward = input.riskBudget > 0 ? totalPnlTp / input.riskBudget : 0

  return {
    entries,
    summary: {
      weightedAvgEntry,
      totalPosition,
      totalMargin,
      totalPnlTp,
      totalPnlSl,
      riskReward,
    },
  }
}
