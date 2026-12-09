import { smaSeries } from './moving-averages.js'

// Causal, O(n), input-length series with NaN during warm-up (see moving-averages.ts).

export const DEFAULT_BOLLINGER_PERIOD = 20
export const DEFAULT_BOLLINGER_MULT = 2

export type BollingerSeries = {
  middle: number[]
  upper: number[]
  lower: number[]
}

/**
 * Bollinger Bands: middle = SMA(period), upper/lower = middle ± mult·σ.
 *
 * σ is the POPULATION standard deviation of the window (divide by `period`, not period − 1). That
 * is what TradingView's `ta.stdev` (and so its built-in BB) uses; a sample σ would make the bands
 * √(period/(period−1)) wider (~2.6% at period 20).
 *
 * The sum of squared deviations is slid in O(1) per bar and recomputed exactly every `period` bars,
 * which keeps the series O(n) while stopping floating-point drift from accumulating.
 */
export function bollingerSeries(
  values: number[],
  period = DEFAULT_BOLLINGER_PERIOD,
  mult = DEFAULT_BOLLINGER_MULT,
): BollingerSeries {
  const n = values.length
  const middle = smaSeries(values, period)
  const upper = new Array<number>(n).fill(NaN)
  const lower = new Array<number>(n).fill(NaN)
  if (!Number.isInteger(period) || period <= 0) return { middle, upper, lower }

  // m2 = Σ (x − mean)² over the current window; NaN means "recompute from scratch".
  let m2 = NaN
  for (let i = period - 1; i < n; i++) {
    const mean = middle[i]
    if (Number.isNaN(mean)) {
      m2 = NaN
      continue
    }

    const prevMean = i >= period ? middle[i - 1] : NaN
    if (Number.isNaN(m2) || Number.isNaN(prevMean) || i % period === 0) {
      m2 = 0
      for (let j = i - period + 1; j <= i; j++) {
        const dev = values[j] - mean
        m2 += dev * dev
      }
    } else {
      // Window slides from [.., xOld] to [.., xNew]: ΔM2 = (xNew − xOld)(xNew − mean + xOld − prevMean).
      const xNew = values[i]
      const xOld = values[i - period]
      m2 += (xNew - xOld) * (xNew - mean + xOld - prevMean)
    }

    const sd = Math.sqrt(Math.max(m2, 0) / period)
    upper[i] = mean + mult * sd
    lower[i] = mean - mult * sd
  }
  return { middle, upper, lower }
}
