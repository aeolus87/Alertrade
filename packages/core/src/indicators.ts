import type { Candle } from './market.js'

export const DEFAULT_ATR_PERIOD = 14

export function trueRanges(candles: Candle[]): number[] {
  const tr: number[] = []
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]
    if (i === 0) {
      tr.push(c.high - c.low)
      continue
    }
    const prevClose = candles[i - 1].close
    tr.push(Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose)))
  }
  return tr
}

export function atrSeries(candles: Candle[], period = DEFAULT_ATR_PERIOD): number[] {
  const out = new Array<number>(candles.length).fill(NaN)
  if (period <= 0 || candles.length < period) return out

  const tr = trueRanges(candles)
  let sum = 0
  for (let i = 0; i < period; i++) sum += tr[i]
  let prev = sum / period
  out[period - 1] = prev

  for (let i = period; i < candles.length; i++) {
    prev = (prev * (period - 1) + tr[i]) / period
    out[i] = prev
  }
  return out
}

export function latestAtr(candles: Candle[], period = DEFAULT_ATR_PERIOD): number {
  const series = atrSeries(candles, period)
  const last = series[series.length - 1]
  return Number.isFinite(last) ? last : 0
}

export function atrMultiple(distance: number, atr: number): number {
  if (!Number.isFinite(atr) || atr <= 0) return 0
  return Math.abs(distance) / atr
}

export const DEFAULT_RSI_PERIOD = 14

function rsiFromAverages(avgGain: number, avgLoss: number): number {
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100
  const rs = avgGain / avgLoss
  return 100 - 100 / (1 + rs)
}

export function rsiSeries(candles: Candle[], period = DEFAULT_RSI_PERIOD): number[] {
  const out = new Array<number>(candles.length).fill(NaN)
  if (period <= 0 || candles.length < period + 1) return out

  let gainSum = 0
  let lossSum = 0
  for (let i = 1; i <= period; i++) {
    const diff = candles[i].close - candles[i - 1].close
    if (diff >= 0) gainSum += diff
    else lossSum += -diff
  }

  let avgGain = gainSum / period
  let avgLoss = lossSum / period
  out[period] = rsiFromAverages(avgGain, avgLoss)

  for (let i = period + 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close
    const gain = diff > 0 ? diff : 0
    const loss = diff < 0 ? -diff : 0
    avgGain = (avgGain * (period - 1) + gain) / period
    avgLoss = (avgLoss * (period - 1) + loss) / period
    out[i] = rsiFromAverages(avgGain, avgLoss)
  }
  return out
}

export function latestRsi(candles: Candle[], period = DEFAULT_RSI_PERIOD): number {
  const series = rsiSeries(candles, period)
  const last = series[series.length - 1]
  return Number.isFinite(last) ? last : NaN
}
