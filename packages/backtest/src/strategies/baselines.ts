/**
 * BASE-1 — Buy & hold, per coin (STRATEGY-CATALOG.md Wave 0). Not an engine strategy: a benchmark
 * computed straight from the candles over the run window, for the report's comparison table.
 *
 * Buy at the open of the first bar with openTime >= start, hold to the close of the last bar with
 * openTime < end. Gross of fees and slippage (one round trip would cost ~0.2–0.3%).
 */
import type { Candle } from '@alertrade/core'

const YEAR_MS = 365.25 * 86_400_000

export interface BuyAndHold {
  returnPct: number
  /** Largest peak-to-trough fall of the close-marked position, as a positive %. */
  maxDrawdownPct: number
  /** Compound annual growth over the held span (bar opens to last bar close). */
  cagrPct: number
  bars: number
  firstOpenTime: number
  lastOpenTime: number
  entryPrice: number
  exitPrice: number
}

function toMs(value: number | string, label: string): number {
  const t = typeof value === 'number' ? value : Date.parse(value)
  if (!Number.isFinite(t)) throw new Error(`buyAndHoldBenchmark: invalid ${label} '${String(value)}'`)
  return t
}

/**
 * Buy & hold over [start, end). Returns null when no bar falls in the window. `intervalMs` is the
 * bar length (used for the span of the last bar); inferred from the first two bars when omitted.
 */
export function buyAndHoldBenchmark(
  candles: readonly Candle[],
  start: number | string,
  end: number | string,
  intervalMs?: number,
): BuyAndHold | null {
  const from = toMs(start, 'start')
  const to = toMs(end, 'end')
  let first = -1
  let last = -1
  for (let i = 0; i < candles.length; i++) {
    const t = candles[i].openTime
    if (t < from) continue
    if (t >= to) break
    if (first < 0) first = i
    last = i
  }
  if (first < 0) return null
  const entry = candles[first].open
  const exit = candles[last].close
  let peak = entry
  let maxDd = 0
  for (let i = first; i <= last; i++) {
    const close = candles[i].close
    if (close > peak) peak = close
    const dd = (peak - close) / peak
    if (dd > maxDd) maxDd = dd
  }
  const barMs =
    intervalMs ?? (candles.length > 1 ? candles[1].openTime - candles[0].openTime : 86_400_000)
  const years = (candles[last].openTime + barMs - candles[first].openTime) / YEAR_MS
  const growth = exit / entry
  return {
    returnPct: (growth - 1) * 100,
    maxDrawdownPct: maxDd * 100,
    cagrPct: years > 0 && growth > 0 ? (Math.pow(growth, 1 / years) - 1) * 100 : 0,
    bars: last - first + 1,
    firstOpenTime: candles[first].openTime,
    lastOpenTime: candles[last].openTime,
    entryPrice: entry,
    exitPrice: exit,
  }
}
