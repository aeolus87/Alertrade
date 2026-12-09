/**
 * Multi-bar stop-entry orders with cancel-if-the-other-side-trades-first, on an engine whose
 * resting orders cannot be cancelled.
 *
 * The strategy emits the order with expiryBars = 1 and, while it is still live, emits it again at
 * each close (the engine calls onBar on the same bar an unfilled order expires). Whether a setup's
 * order is still live is a pure function of the bars after the setup bar, so the strategy stays
 * stateless and causal:
 *  - consumed: some bar in (setupIndex, index] traded through `entry` (the order filled there);
 *  - cancelled: some bar in (setupIndex, index] traded beyond `cancel` (the setup's other side).
 * The caller bounds the age (index − setupIndex < orderBars).
 */
import type { Candle } from '@alertrade/core'

export function stopEntryLive(
  candles: readonly Candle[],
  setupIndex: number,
  index: number,
  long: boolean,
  entry: number,
  cancel: number,
): boolean {
  for (let k = setupIndex + 1; k <= index; k++) {
    const b = candles[k]
    if (long ? b.high >= entry || b.low < cancel : b.low <= entry || b.high > cancel) return false
  }
  return true
}
