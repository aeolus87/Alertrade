/**
 * Aggregate a finer series into UTC-aligned coarser buckets (1w buckets start Monday 00:00 UTC,
 * like Binance). Only COMPLETE buckets are emitted: a bucket with any missing or misaligned
 * sub-bar is dropped and reported, never filled in.
 */
import { INTERVAL_MS, type Candle, type Interval } from '../types.js'
import { bucketStart, INTERVALS } from './time.js'

export interface IncompleteBucket {
  openTime: number
  subBars: number
  expected: number
  /** True for the first or last bucket of the input (listing day, still-forming period). */
  edge: boolean
}

export interface ResampleResult {
  candles: Candle[]
  incomplete: IncompleteBucket[]
}

export function canResample(from: Interval, to: Interval): boolean {
  const fromMs = INTERVAL_MS[from]
  const toMs = INTERVAL_MS[to]
  return toMs > fromMs && toMs % fromMs === 0
}

/** Finer intervals `to` can be built from, coarsest first (e.g. 1w → 1d, 4h, 1h, 15m, 5m). */
export function resampleSources(to: Interval): Interval[] {
  return INTERVALS.filter((from) => canResample(from, to)).reverse()
}

export function resampleDetailed(
  candles: readonly Candle[],
  from: Interval,
  to: Interval,
): ResampleResult {
  if (!canResample(from, to)) throw new Error(`Cannot resample ${from} into ${to}`)
  for (let k = 1; k < candles.length; k++) {
    if (candles[k].openTime <= candles[k - 1].openTime) {
      throw new Error(
        `resample(${from}→${to}) needs sorted, unique candles: openTime ${candles[k].openTime} follows ${candles[k - 1].openTime}`,
      )
    }
  }
  const fromMs = INTERVAL_MS[from]
  const toMs = INTERVAL_MS[to]
  const expected = toMs / fromMs
  const out: Candle[] = []
  const incomplete: IncompleteBucket[] = []
  let i = 0
  while (i < candles.length) {
    const open = bucketStart(candles[i].openTime, to)
    const end = open + toMs
    let j = i
    let aligned = true
    while (j < candles.length && candles[j].openTime < end) {
      if (candles[j].openTime !== open + (j - i) * fromMs) aligned = false
      j++
    }
    const count = j - i
    if (count === expected && aligned) {
      let high = candles[i].high
      let low = candles[i].low
      let volume = 0
      for (let k = i; k < j; k++) {
        if (candles[k].high > high) high = candles[k].high
        if (candles[k].low < low) low = candles[k].low
        volume += candles[k].volume
      }
      out.push({
        openTime: open,
        open: candles[i].open,
        high,
        low,
        close: candles[j - 1].close,
        volume,
      })
    } else {
      incomplete.push({
        openTime: open,
        subBars: count,
        expected,
        edge: i === 0 || j === candles.length,
      })
    }
    i = j
  }
  return { candles: out, incomplete }
}

export function resample(candles: readonly Candle[], from: Interval, to: Interval): Candle[] {
  return resampleDetailed(candles, from, to).candles
}
