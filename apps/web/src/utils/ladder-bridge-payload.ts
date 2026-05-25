import type { Candle, ExchangeId, LadderBridgePayload, MarketStructure } from '@alertrade/core'
import { buildEntryRange, buildLadderPrefill, findLadderConfirmationTime, normalizeChartInterval, toTradingViewSymbol } from '@alertrade/core'
import type { ChartInterval } from '@alertrade/core'

export function createLadderBridgePayload(params: {
  symbol: string
  exchange: ExchangeId
  lastPrice: number
  changePct: number
  confidence: number
  structure: MarketStructure
  candles: Candle[]
  chartInterval?: ChartInterval
  entryRangeOnly?: boolean
}): LadderBridgePayload {
  const { prefill, conflictingSignals, structureWarnings } = buildLadderPrefill(
    params.structure,
    params.lastPrice,
  )

  const applyFields = params.entryRangeOnly ? 'range' : 'full'

  if (params.entryRangeOnly) {
    const { rangeStart, rangeEnd } = buildEntryRange(params.lastPrice, prefill.mode)
    prefill.rangeStart = rangeStart
    prefill.rangeEnd = rangeEnd
  }

  const suggestedMode = prefill.mode
  const confirmationTimeMs = findLadderConfirmationTime(
    params.candles,
    prefill.mode,
    params.structure,
    params.lastPrice,
  )

  return {
    symbol: params.symbol,
    exchange: params.exchange,
    tradingViewSymbol: toTradingViewSymbol(params.exchange, params.symbol),
    chartInterval: normalizeChartInterval(params.chartInterval ?? '1h'),
    lastPrice: params.lastPrice,
    changePct: params.changePct,
    confidence: params.confidence,
    trends: params.structure.trend,
    sparkline: params.candles.slice(-48).map((c) => c.close),
    prefill,
    applyFields,
    conflictingSignals,
    structureWarnings,
    structure: params.structure,
    suggestedMode,
    confirmationTimeMs,
  }
}
