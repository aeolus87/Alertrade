import type { Candle } from './market.js'
import type { SetupTag } from './setups.js'
import { SETUP_LABELS } from './setups.js'
import { DEFAULT_RSI_PERIOD, rsiSeries } from './indicators.js'

export type DivergenceResult = {
  bullish: boolean
  bearish: boolean
}

const NEUTRAL_DIVERGENCE: DivergenceResult = { bullish: false, bearish: false }

function pivotLowIndices(candles: Candle[], lookback: number): number[] {
  const out: number[] = []
  for (let i = lookback; i < candles.length - lookback; i++) {
    let isLow = true
    for (let j = 1; j <= lookback; j++) {
      if (candles[i - j].low <= candles[i].low || candles[i + j].low <= candles[i].low) {
        isLow = false
        break
      }
    }
    if (isLow) out.push(i)
  }
  return out
}

function pivotHighIndices(candles: Candle[], lookback: number): number[] {
  const out: number[] = []
  for (let i = lookback; i < candles.length - lookback; i++) {
    let isHigh = true
    for (let j = 1; j <= lookback; j++) {
      if (candles[i - j].high >= candles[i].high || candles[i + j].high >= candles[i].high) {
        isHigh = false
        break
      }
    }
    if (isHigh) out.push(i)
  }
  return out
}

export function detectRsiDivergence(
  candles: Candle[],
  rsiPeriod = DEFAULT_RSI_PERIOD,
  lookback = 3,
): DivergenceResult {
  if (candles.length < rsiPeriod + lookback * 2 + 2) return NEUTRAL_DIVERGENCE

  const rsi = rsiSeries(candles, rsiPeriod)
  const valid = (i: number) => Number.isFinite(rsi[i])

  const lows = pivotLowIndices(candles, lookback).filter(valid)
  const highs = pivotHighIndices(candles, lookback).filter(valid)

  let bullish = false
  if (lows.length >= 2) {
    const [a, b] = lows.slice(-2)
    bullish = candles[b].low < candles[a].low && rsi[b] > rsi[a]
  }

  let bearish = false
  if (highs.length >= 2) {
    const [a, b] = highs.slice(-2)
    bearish = candles[b].high > candles[a].high && rsi[b] < rsi[a]
  }

  return { bullish, bearish }
}

export function divergenceSetupTags(result: DivergenceResult): SetupTag[] {
  const tags: SetupTag[] = []
  if (result.bullish) tags.push({ type: 'rsi_bull_div', label: SETUP_LABELS.rsi_bull_div })
  if (result.bearish) tags.push({ type: 'rsi_bear_div', label: SETUP_LABELS.rsi_bear_div })
  return tags
}
