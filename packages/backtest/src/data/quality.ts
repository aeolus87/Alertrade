/**
 * Data-quality gate. Real exchange outages exist (Binance had multi-hour maintenance gaps in
 * 2018–2023): they are reported, never papered over.
 *
 * Fails (ok=false) on: no bars, duplicate or out-of-order openTimes, openTimes off the UTC
 * interval grid, non-finite / negative / high<low bars, missing bars above 0.5% of the expected
 * count, or any single gap longer than 3 days (gap length = missing bars × interval).
 * Smaller gaps, zero-volume bars, open/close outside high–low, and history starting later
 * than requested are listed in `problems` without failing.
 *
 * `gaps` entries are [openTime of the first missing bar, openTime of the last missing bar,
 * missing bar count]; duplicates/out-of-order input is still measured on the sorted unique set.
 */
import {
  INTERVAL_MS,
  type Candle,
  type DataQualityReport,
  type Exchange,
  type Interval,
} from '../types.js'
import { alignUp, DAY_MS, formatBarTime, formatDuration, isAligned } from './time.js'

export const QUALITY_POLICY = {
  maxMissingPct: 0.5,
  maxGapMs: 3 * DAY_MS,
  /** Gaps listed individually in `problems` (largest first); the rest are summarised. */
  maxListedGaps: 20,
} as const

export interface QualityKey {
  exchange: Exchange
  symbol: string
  interval: Interval
}

export interface CheckDataOptions {
  /** Requested start: history beginning later than this is noted in `problems` (not a failure). */
  expectedStart?: number
}

export function checkData(
  candles: readonly Candle[],
  key: QualityKey,
  options: CheckDataOptions = {},
): DataQualityReport {
  const { interval } = key
  const ms = INTERVAL_MS[interval]
  const problems: string[] = []
  const fmt = (t: number) => formatBarTime(t, interval)

  let duplicates = 0
  let outOfOrder = 0
  let zeroVolumeBars = 0
  let longestZeroStreak = 0
  let zeroStreak = 0
  let misaligned = 0
  let invalid = 0
  let inconsistent = 0
  const seen = new Set<number>()
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]
    if (i > 0 && c.openTime < candles[i - 1].openTime) outOfOrder++
    if (seen.has(c.openTime)) duplicates++
    else seen.add(c.openTime)
    if (!isAligned(c.openTime, interval)) misaligned++
    const values = [c.open, c.high, c.low, c.close, c.volume]
    if (!values.every(Number.isFinite) || c.low < 0 || c.volume < 0 || c.high < c.low) invalid++
    else if (c.open > c.high || c.open < c.low || c.close > c.high || c.close < c.low)
      inconsistent++
    if (c.volume === 0) {
      zeroVolumeBars++
      zeroStreak++
      longestZeroStreak = Math.max(longestZeroStreak, zeroStreak)
    } else {
      zeroStreak = 0
    }
  }

  const times = [...seen].sort((a, b) => a - b)
  const firstOpenTime = times.length ? times[0] : 0
  const lastOpenTime = times.length ? times[times.length - 1] : 0
  const gaps: Array<[number, number, number]> = []
  let missingBars = 0
  for (let k = 1; k < times.length; k++) {
    const diff = times[k] - times[k - 1]
    if (diff <= ms) continue
    const missing = Math.ceil(diff / ms) - 1
    gaps.push([times[k - 1] + ms, times[k] - ms, missing])
    missingBars += missing
  }
  const expectedBars = times.length ? Math.floor((lastOpenTime - firstOpenTime) / ms) + 1 : 0
  const missingPct = expectedBars ? (missingBars / expectedBars) * 100 : 0
  const largest = gaps.reduce<[number, number, number] | null>(
    (a, g) => (!a || g[2] > a[2] ? g : a),
    null,
  )
  const largestGapMs = largest ? largest[2] * ms : 0

  if (candles.length === 0) problems.push('no candles')
  if (duplicates) problems.push(`${duplicates} duplicate openTime(s)`)
  if (outOfOrder) problems.push(`${outOfOrder} out-of-order bar(s)`)
  if (misaligned) problems.push(`${misaligned} bar(s) not aligned to the UTC ${interval} grid`)
  if (invalid) problems.push(`${invalid} invalid bar(s) (non-finite, negative, or high < low)`)
  if (missingPct > QUALITY_POLICY.maxMissingPct) {
    problems.push(
      `missing ${missingBars} of ${expectedBars} bars (${missingPct.toFixed(2)}%) exceeds ${QUALITY_POLICY.maxMissingPct}%`,
    )
  }
  if (largest && largestGapMs > QUALITY_POLICY.maxGapMs) {
    problems.push(
      `gap of ${formatDuration(largestGapMs)} (${fmt(largest[0])} → ${fmt(largest[1])}) exceeds ${formatDuration(QUALITY_POLICY.maxGapMs)}`,
    )
  }
  const listed = [...gaps]
    .sort((a, b) => b[2] - a[2] || a[0] - b[0])
    .slice(0, QUALITY_POLICY.maxListedGaps)
  for (const [from, to, missing] of listed) {
    problems.push(
      `gap ${fmt(from)} → ${fmt(to)}: ${missing} bar(s) missing (${formatDuration(missing * ms)})`,
    )
  }
  if (gaps.length > listed.length)
    problems.push(`… and ${gaps.length - listed.length} smaller gap(s)`)
  if (zeroVolumeBars)
    problems.push(`${zeroVolumeBars} zero-volume bar(s), longest streak ${longestZeroStreak}`)
  if (inconsistent)
    problems.push(`${inconsistent} bar(s) with open/close outside the high–low range`)
  if (
    options.expectedStart !== undefined &&
    times.length &&
    firstOpenTime > alignUp(options.expectedStart, interval)
  ) {
    problems.push(
      `history starts ${fmt(firstOpenTime)}, later than the requested ${fmt(options.expectedStart)}`,
    )
  }

  const ok =
    candles.length > 0 &&
    duplicates === 0 &&
    outOfOrder === 0 &&
    misaligned === 0 &&
    invalid === 0 &&
    missingPct <= QUALITY_POLICY.maxMissingPct &&
    largestGapMs <= QUALITY_POLICY.maxGapMs

  return {
    exchange: key.exchange,
    symbol: key.symbol,
    interval,
    firstOpenTime,
    lastOpenTime,
    bars: candles.length,
    missingBars,
    gaps,
    duplicates,
    outOfOrder,
    zeroVolumeBars,
    ok,
    problems,
  }
}
