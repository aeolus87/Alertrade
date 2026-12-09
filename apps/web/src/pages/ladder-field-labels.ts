import type { StrategyMode } from '@alertrade/core'

export type LadderFieldLabels = {
  rangeStart: string
  rangeEnd: string
  stopLoss: string
  takeProfit: string
}

export function ladderFieldLabels(mode: StrategyMode): LadderFieldLabels {
  if (mode === 'long') {
    return {
      rangeStart: 'Entry range low (nearest SL)',
      rangeEnd: 'Entry range high (first fill)',
      stopLoss: 'Stop loss (below entries)',
      takeProfit: 'Take profit (above entries)',
    }
  }
  return {
    rangeStart: 'Entry range low (first fill)',
    rangeEnd: 'Entry range high (nearest SL)',
    stopLoss: 'Stop loss (above entries)',
    takeProfit: 'Take profit (below entries)',
  }
}
