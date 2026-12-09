import type { Candle } from './market.js'

// All series here are causal (out[i] depends only on values[0..i]), O(n), the same length as the
// input, and NaN during warm-up. Non-finite inputs (e.g. another indicator's NaN warm-up) are
// treated as missing rather than poisoning the rest of the series.

export function closes(candles: Candle[]): number[] {
  const out = new Array<number>(candles.length)
  for (let i = 0; i < candles.length; i++) out[i] = candles[i].close
  return out
}

function isValidPeriod(period: number): boolean {
  return Number.isInteger(period) && period > 0
}

/**
 * Simple moving average over the last `period` values (rolling sum). NaN until the window is
 * full and whenever the window holds a non-finite value.
 */
export function smaSeries(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN)
  if (!isValidPeriod(period)) return out

  let sum = 0
  let missing = 0
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (Number.isFinite(v)) sum += v
    else missing++

    if (i >= period) {
      const old = values[i - period]
      if (Number.isFinite(old)) sum -= old
      else missing--
    }

    if (i >= period - 1 && missing === 0) out[i] = sum / period
  }
  return out
}

/**
 * Exponential moving average, alpha = 2 / (period + 1): out[i] = alpha·v[i] + (1 − alpha)·out[i−1].
 *
 * Seeding follows TA-Lib: the first output is the SMA of the first `period` values, at index
 * period − 1 (not the first value itself), so early values match TA-Lib instead of drifting in
 * from an arbitrary start. Leading non-finite values are skipped (the seed is the SMA of the first
 * `period` finite values); a non-finite value later outputs NaN and restarts the seed.
 */
export function emaSeries(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN)
  if (!isValidPeriod(period)) return out

  const alpha = 2 / (period + 1)
  let seedSum = 0
  let seedCount = 0
  let prev = NaN
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    if (!Number.isFinite(v)) {
      seedSum = 0
      seedCount = 0
      prev = NaN
      continue
    }

    if (seedCount < period) {
      seedSum += v
      seedCount++
      if (seedCount === period) {
        prev = seedSum / period
        out[i] = prev
      }
      continue
    }

    prev = alpha * v + (1 - alpha) * prev
    out[i] = prev
  }
  return out
}
