import type { Candle } from './market.js'
import { emaSeries, smaSeries } from './moving-averages.js'

// Causal, O(n), input-length series with NaN during warm-up (see moving-averages.ts).

export const DEFAULT_STOCH_K_PERIOD = 14
export const DEFAULT_STOCH_K_SMOOTH = 3
export const DEFAULT_STOCH_D_PERIOD = 3

export type StochasticSeries = {
  k: number[]
  d: number[]
}

/**
 * Slow stochastic. rawK = 100·(C − LL) / (HH − LL) over the last `kPeriod` bars (50 when
 * HH == LL), K = SMA(rawK, kSmooth), D = SMA(K, dPeriod). kSmooth = 1 gives the fast stochastic.
 * K starts at index kPeriod + kSmooth − 2, D at kPeriod + kSmooth + dPeriod − 3.
 * HH/LL use monotonic deques, so the whole series is O(n) regardless of kPeriod.
 */
export function stochasticSeries(
  candles: Candle[],
  kPeriod = DEFAULT_STOCH_K_PERIOD,
  kSmooth = DEFAULT_STOCH_K_SMOOTH,
  dPeriod = DEFAULT_STOCH_D_PERIOD,
): StochasticSeries {
  const n = candles.length
  const rawK = new Array<number>(n).fill(NaN)

  if (Number.isInteger(kPeriod) && kPeriod > 0) {
    // Indices of candidate highs (decreasing highs) and lows (increasing lows) in the window.
    const maxQ: number[] = []
    const minQ: number[] = []
    let maxHead = 0
    let minHead = 0

    for (let i = 0; i < n; i++) {
      const { high, low, close } = candles[i]
      while (maxQ.length > maxHead && candles[maxQ[maxQ.length - 1]].high <= high) maxQ.pop()
      maxQ.push(i)
      while (minQ.length > minHead && candles[minQ[minQ.length - 1]].low >= low) minQ.pop()
      minQ.push(i)

      const start = i - kPeriod + 1
      while (maxQ[maxHead] < start) maxHead++
      while (minQ[minHead] < start) minHead++
      if (start < 0) continue

      const hh = candles[maxQ[maxHead]].high
      const ll = candles[minQ[minHead]].low
      rawK[i] = hh === ll ? 50 : (100 * (close - ll)) / (hh - ll)
    }
  }

  const k = smaSeries(rawK, kSmooth)
  const d = smaSeries(k, dPeriod)
  return { k, d }
}

export const DEFAULT_MACD_FAST = 12
export const DEFAULT_MACD_SLOW = 26
export const DEFAULT_MACD_SIGNAL = 9

export type MacdSeries = {
  macd: number[]
  signal: number[]
  histogram: number[]
}

/**
 * MACD = EMA(fast) − EMA(slow); signal = EMA(MACD, signalPeriod); histogram = MACD − signal.
 * Every EMA is seeded with the SMA of its own first `period` inputs (see emaSeries), so MACD starts
 * at index slowPeriod − 1 and signal/histogram at slowPeriod + signalPeriod − 2. TA-Lib's MACD
 * seeds the fast EMA later (aligned to the slow one), so its first few dozen values differ
 * slightly from these; the two converge as the seed's weight decays.
 */
export function macdSeries(
  values: number[],
  fastPeriod = DEFAULT_MACD_FAST,
  slowPeriod = DEFAULT_MACD_SLOW,
  signalPeriod = DEFAULT_MACD_SIGNAL,
): MacdSeries {
  const n = values.length
  const fast = emaSeries(values, fastPeriod)
  const slow = emaSeries(values, slowPeriod)

  const macd = new Array<number>(n)
  for (let i = 0; i < n; i++) macd[i] = fast[i] - slow[i]

  const signal = emaSeries(macd, signalPeriod)
  const histogram = new Array<number>(n)
  for (let i = 0; i < n; i++) histogram[i] = macd[i] - signal[i]

  return { macd, signal, histogram }
}
