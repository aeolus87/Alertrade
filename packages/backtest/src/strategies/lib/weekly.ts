/**
 * Closed weekly bars built inside a DAILY strategy, so it can read a weekly level without
 * declaring '1w' in `htfIntervals` (a declared 1w makes the MEXC cross-feed untestable, and is
 * only worth it when the strategy's default variant reads it).
 *
 * The weekly series is `data/resample.ts` over the daily candles: Monday 00:00 UTC buckets, only
 * complete weeks (a week with a missing or misaligned day is dropped, never filled). At daily bar
 * t the visible weekly bar is the last one whose week had ended by t's close
 * (openTime + 7d <= openTime[t] + 1d), the engine's own HTF rule. A week ending after t is never
 * visible, so building the series once over the full array is lookahead-free; series computed on
 * it through the frame memo (ATR, swings, patterns) must be causal, as for any frame.
 */
import { resample } from '../../data/resample.js'
import { INTERVAL_MS } from '../../types.js'
import type { Frame } from './frame.js'

const DAY = INTERVAL_MS['1d']
const WEEK = INTERVAL_MS['1w']

/** Weekly frame of a 1d base frame `f`; index = -1 until a whole week has closed. */
export function weeklyFrame(f: Frame): Frame {
  const candles = f.memo('weekly:candles', () => resample(f.candles, '1d', '1w'))
  let index = -1
  if (f.index >= 0) {
    const until = f.candles[f.index].openTime + DAY
    let lo = 0
    let hi = candles.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (candles[mid].openTime + WEEK <= until) lo = mid + 1
      else hi = mid
    }
    index = lo - 1
  }
  return {
    candles,
    index,
    memo: <T>(key: string, compute: () => T): T => f.memo(`weekly:${key}`, compute),
  }
}
