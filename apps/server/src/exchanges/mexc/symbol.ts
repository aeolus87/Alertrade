export const MARKET_SYMBOL_PATTERN = /^[A-Z0-9]{1,20}USDT$/
export const MARKET_SYMBOL_MIN_LENGTH = 5
export const MARKET_SYMBOL_MAX_LENGTH = 24

export function normalizeMarketSymbol(raw: string): string | null {
  const upper = raw.trim().toUpperCase()
  if (!MARKET_SYMBOL_PATTERN.test(upper)) return null
  return upper
}

export function isMarketSymbolFormat(symbol: string): boolean {
  return MARKET_SYMBOL_PATTERN.test(symbol)
}

export function sanitizeUpstreamError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback

  const msg = err.message
  if (/<html|<!doctype/i.test(msg)) return fallback
  if (msg.includes('403') || msg.includes('circuit open') || msg.includes('MEXC blocked')) {
    return 'Market data provider temporarily unavailable (403). Try again shortly.'
  }
  if (msg.includes('429')) {
    return 'Market data rate limit exceeded. Try again shortly.'
  }
  if (/^MEXC \w+ error: \d+$/.test(msg)) return msg
  if (msg.length > 200) return fallback
  return msg
}
