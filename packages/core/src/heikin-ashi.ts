import type { Candle } from './market.js'

/**
 * Heikin Ashi candles, same length as the input, keeping openTime and volume:
 *   haClose = (O + H + L + C) / 4
 *   haOpen  = (prevHaOpen + prevHaClose) / 2, seeded on the first bar with (O0 + C0) / 2
 *   haHigh  = max(H, haOpen, haClose),  haLow = min(L, haOpen, haClose)
 *
 * Causal (bar i uses only bars 0..i), but haOpen is recursive, so values depend on where the input
 * starts; the seed's weight halves every bar, so two different starts agree after a few dozen bars.
 */
export function heikinAshi(candles: Candle[]): Candle[] {
  const out = new Array<Candle>(candles.length)
  let prevOpen = NaN
  let prevClose = NaN

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]
    const haClose = (c.open + c.high + c.low + c.close) / 4
    const haOpen = i === 0 ? (c.open + c.close) / 2 : (prevOpen + prevClose) / 2
    out[i] = {
      open: haOpen,
      high: Math.max(c.high, haOpen, haClose),
      low: Math.min(c.low, haOpen, haClose),
      close: haClose,
      volume: c.volume,
      openTime: c.openTime,
    }
    prevOpen = haOpen
    prevClose = haClose
  }
  return out
}
