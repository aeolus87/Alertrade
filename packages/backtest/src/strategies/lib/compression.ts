/**
 * Compression detectors for breakout setups. Each looks only at bars <= `index`.
 *
 *  - tightBox: price-action-secrets.md D5 buildup — the last `bars` bars with
 *    maxH − minL <= heightAtr·ATR and mean(H − L) <= meanRangeAtr·ATR.
 *  - volumeBase: crypto-part1.md CR-10 base — `minBars`..`maxBars` bars ending at `index` with
 *    total range <= rangeAtr·ATR and mean volume below the VMA, right after a leg-in of `legBars`
 *    bars that moved >= legAtr·ATR in the trade direction (open of its first bar to close of its
 *    last) with >= `legVolBars` bars of the leg's colour above their VMA. The longest qualifying
 *    base is returned.
 * ATR (and the VMA for the base) are the values at `index`.
 */
import type { Candle } from '@alertrade/core'

export interface Box {
  low: number
  high: number
  /** First and last bar of the compression. */
  start: number
  end: number
}

export interface TightBoxOptions {
  bars: number
  heightAtr: number
  meanRangeAtr: number
}

export function tightBox(
  candles: readonly Candle[],
  atr: number,
  index: number,
  o: TightBoxOptions,
): Box | null {
  const start = index - o.bars + 1
  if (start < 0 || !(atr > 0)) return null
  let high = Number.NEGATIVE_INFINITY
  let low = Number.POSITIVE_INFINITY
  let sumRange = 0
  for (let k = start; k <= index; k++) {
    const c = candles[k]
    if (c.high > high) high = c.high
    if (c.low < low) low = c.low
    sumRange += c.high - c.low
  }
  if (high - low > o.heightAtr * atr) return null
  if (sumRange / o.bars > o.meanRangeAtr * atr) return null
  return { low, high, start, end: index }
}

export interface VolumeBaseOptions {
  minBars: number
  maxBars: number
  rangeAtr: number
  legBars: number
  legAtr: number
  legVolBars: number
}

export function volumeBase(
  candles: readonly Candle[],
  atr: number,
  vma: readonly number[],
  index: number,
  long: boolean,
  o: VolumeBaseOptions,
): Box | null {
  if (!(atr > 0) || !(vma[index] > 0)) return null
  const d = long ? 1 : -1
  for (let n = o.maxBars; n >= o.minBars; n--) {
    const start = index - n + 1
    const legEnd = start - 1
    const legStart = legEnd - o.legBars + 1
    if (legStart < 0) continue
    let high = Number.NEGATIVE_INFINITY
    let low = Number.POSITIVE_INFINITY
    let volume = 0
    for (let k = start; k <= index; k++) {
      const c = candles[k]
      if (c.high > high) high = c.high
      if (c.low < low) low = c.low
      volume += c.volume
    }
    if (high - low > o.rangeAtr * atr) continue
    if (!(volume / n < vma[index])) continue
    if ((candles[legEnd].close - candles[legStart].open) * d < o.legAtr * atr) continue
    let loud = 0
    for (let k = legStart; k <= legEnd; k++) {
      const c = candles[k]
      if ((c.close - c.open) * d > 0 && c.volume > vma[k]) loud++
    }
    if (loud < o.legVolBars) continue
    return { low, high, start, end: index }
  }
  return null
}
