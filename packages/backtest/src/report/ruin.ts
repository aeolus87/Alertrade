/**
 * Ruin flag. Sizing is fixed (non-compounding) by default, so the simulated equity can keep
 * falling below zero and "max drawdown" can read 352%, which means nothing to a reader. A real
 * account is gone the first time equity reaches zero: report that date instead. R metrics are
 * unaffected (they don't depend on equity).
 */
import type { EquityPoint, RuinInfo } from '../types.js'

export function detectRuin(
  equity: readonly EquityPoint[],
  initialEquity: number,
  riskPct: number,
): RuinInfo {
  let time: number | null = null
  let minEquity = initialEquity
  for (const p of equity) {
    if (p.equity < minEquity) minEquity = p.equity
    if (time === null && p.equity <= 0) time = p.time
  }
  return {
    wipedOut: time !== null,
    time,
    date: time === null ? null : new Date(time).toISOString().slice(0, 10),
    minEquity,
    minEquityPct: initialEquity > 0 ? (minEquity / initialEquity) * 100 : 0,
    riskPct,
  }
}

/** 'account wiped out on 2019-06-03 at 1% risk/trade', or null when equity stayed above zero. */
export function ruinSentence(ruin: RuinInfo): string | null {
  return ruin.wipedOut ? `account wiped out on ${ruin.date} at ${ruin.riskPct}% risk/trade` : null
}
