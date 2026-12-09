/**
 * Volume average (crypto-part1.md "VMA"): SMA of volume over `period` bars INCLUDING the current
 * bar, as the volume-pane MA on Binance / TradingView draws it. Causal; NaN during warm-up.
 */
import { smaSeries } from '@alertrade/core'
import type { Frame } from './frame.js'

export function vmaOf(f: Frame, period: number): number[] {
  return f.memo(`vma:${period}`, () =>
    smaSeries(
      f.candles.map((c) => c.volume),
      period,
    ),
  )
}
