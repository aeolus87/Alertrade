/**
 * Price Action Trading Secrets bar-shape rules (docs/research/sources/price-action-secrets.md D1,
 * D3, D4) that the PA-derived family strategies share. Each reads only the bars it names.
 *
 *  - closeLocation: CLV = (C − L) / R for longs, 1 − CLV for shorts (D1; NaN when R = 0).
 *  - strongRejection: R >= rangeAtr·ATR and close location >= clvMin (D3 StrongRejection).
 *  - powerMove: D4 PowerMove into a zone, measured on the `bars` bars BEFORE `index` (the trigger):
 *    at least `minCloses` of them close in the move's direction (red for a move down), their mean
 *    body is >= bodyAtr·ATR, and the net move (open of the first to close of the last) is >=
 *    netAtr·ATR. ATR is the caller's value at `index`.
 */
import type { Candle } from '@alertrade/core'

export function closeLocation(c: Candle, long: boolean): number {
  const r = c.high - c.low
  if (!(r > 0)) return Number.NaN
  const clv = (c.close - c.low) / r
  return long ? clv : 1 - clv
}

export function strongRejection(
  c: Candle,
  atr: number,
  long: boolean,
  rangeAtr: number,
  clvMin: number,
): boolean {
  if (!(atr > 0)) return false
  return c.high - c.low >= rangeAtr * atr && closeLocation(c, long) >= clvMin
}

export interface PowerMoveOptions {
  bars: number
  minCloses: number
  bodyAtr: number
  netAtr: number
}

/** price-action-secrets.md D4 PowerMove thresholds (all our interpretation in the extraction). */
export const PA_POWER_MOVE: Readonly<PowerMoveOptions> = {
  bars: 5,
  minCloses: 4,
  bodyAtr: 0.6,
  netAtr: 2.5,
}

/** PowerMove in direction `down` (true = falling into support) over bars index − bars .. index − 1. */
export function powerMove(
  candles: readonly Candle[],
  index: number,
  atr: number,
  down: boolean,
  o: PowerMoveOptions = PA_POWER_MOVE,
): boolean {
  const first = index - o.bars
  if (first < 0 || !(atr > 0)) return false
  const d = down ? -1 : 1
  let closes = 0
  let bodies = 0
  for (let k = first; k < index; k++) {
    const c = candles[k]
    if ((c.close - c.open) * d > 0) closes++
    bodies += Math.abs(c.close - c.open)
  }
  if (closes < o.minCloses) return false
  if (bodies / o.bars < o.bodyAtr * atr) return false
  return (candles[index - 1].close - candles[first].open) * d >= o.netAtr * atr
}
