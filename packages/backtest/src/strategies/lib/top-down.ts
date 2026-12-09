/**
 * Candlestick-bible F-2 top-down alignment, from confirmed swing structure on closed HTF bars only:
 *  - 4H signal: 1D trend = trade direction and 1W trend not opposite;
 *  - 1H signal: 1D trend = trade direction;
 *  - 1D signal: 1W trend = trade direction.
 * The strategy must declare the HTF intervals it reads ('1d', '1w' for a 4H signal).
 */
import type { Interval, StrategyContext } from '../../types.js'
import { htfFrame, swingsOf, trendAt } from './frame.js'

export function topDownAligned(
  ctx: StrategyContext,
  long: boolean,
  swingLookback: number,
): boolean {
  const want = long ? 'bullish' : 'bearish'
  const against = long ? 'bearish' : 'bullish'
  const trend = (interval: Interval) => {
    const hf = htfFrame(ctx, interval)
    return trendAt(swingsOf(hf, swingLookback), hf.index)
  }
  if (ctx.interval === '4h') return trend('1d') === want && trend('1w') !== against
  if (ctx.interval === '1h') return trend('1d') === want
  if (ctx.interval === '1d') return trend('1w') === want
  throw new Error(`top-down (F-2): no rule for signal interval ${ctx.interval}`)
}
