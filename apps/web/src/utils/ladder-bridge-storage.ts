import type { LadderBridgePayload } from '@alertrade/core'
import { normalizeChartInterval, normalizeExchange, toTradingViewSymbol } from '@alertrade/core'

const STORAGE_KEY = 'alertrade.ladder-bridge'

export function normalizeBridgePayload(raw: LadderBridgePayload): LadderBridgePayload {
  const exchange = normalizeExchange(raw.exchange)
  return {
    ...raw,
    exchange,
    tradingViewSymbol:
      raw.tradingViewSymbol ?? toTradingViewSymbol(exchange, raw.symbol),
    chartInterval: normalizeChartInterval(raw.chartInterval ?? '1h'),
  }
}

export function saveLadderBridge(payload: LadderBridgePayload): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeBridgePayload(payload)))
}

export function loadLadderBridge(): LadderBridgePayload | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    return normalizeBridgePayload(JSON.parse(raw) as LadderBridgePayload)
  } catch {
    return null
  }
}

export function clearLadderBridge(): void {
  sessionStorage.removeItem(STORAGE_KEY)
}

export function priceToInput(n: number): string {
  if (!Number.isFinite(n)) return ''
  const abs = Math.abs(n)
  if (abs >= 1000) return n.toFixed(2)
  if (abs >= 1) return n.toFixed(4)
  if (abs >= 0.01) return n.toFixed(6)
  return n.toFixed(8)
}
