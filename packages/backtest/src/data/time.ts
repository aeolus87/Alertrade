/** Time, interval and UTC-alignment helpers shared by the data module. */
import { INTERVAL_MS, type Interval } from '../types.js'

export const INTERVALS: readonly Interval[] = ['5m', '15m', '1h', '4h', '1d', '1w']

export const DAY_MS = 86_400_000

/** 1970-01-05 00:00 UTC, a Monday: weekly buckets are aligned to Monday 00:00 UTC, like Binance. */
export const WEEK_ANCHOR_MS = 4 * DAY_MS

export function isInterval(value: string): value is Interval {
  return (INTERVALS as readonly string[]).includes(value)
}

export function parseInterval(value: string): Interval {
  const trimmed = value.trim()
  if (!isInterval(trimmed)) {
    throw new Error(`Unknown interval '${value}' (expected one of ${INTERVALS.join(', ')})`)
  }
  return trimmed
}

/** Open time of the UTC-aligned bucket of `interval` that contains `t`. */
export function bucketStart(t: number, interval: Interval): number {
  const ms = INTERVAL_MS[interval]
  const anchor = interval === '1w' ? WEEK_ANCHOR_MS : 0
  return Math.floor((t - anchor) / ms) * ms + anchor
}

/** Smallest aligned bucket open time that is >= t. */
export function alignUp(t: number, interval: Interval): number {
  const start = bucketStart(t, interval)
  return start === t ? t : start + INTERVAL_MS[interval]
}

export function isAligned(t: number, interval: Interval): boolean {
  return bucketStart(t, interval) === t
}

const HAS_TIMEZONE = /(Z|[+-]\d{2}:?\d{2})$/i

/**
 * Parse a point in time: ms epoch (number or digit string), an ISO date ('2019-01-01', read as
 * 00:00 UTC) or an ISO date-time (read as UTC when it carries no offset). Throws on anything else.
 */
export function parseTime(value: string | number, label = 'time'): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`Invalid ${label}: ${value}`)
    return value
  }
  const text = value.trim()
  if (/^\d+$/.test(text)) return Number(text)
  let iso = text
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) iso = `${text}T00:00:00Z`
  else if (text.includes('T') && !HAS_TIMEZONE.test(text)) iso = `${text}Z`
  const ms = Date.parse(iso)
  if (!/^\d{4}-\d{2}-\d{2}/.test(text) || Number.isNaN(ms)) {
    throw new Error(
      `Invalid ${label} '${value}' (expected an ISO date like 2019-01-01 or ms epoch)`,
    )
  }
  return ms
}

export function utcYear(t: number): number {
  return new Date(t).getUTCFullYear()
}

/** '2017-08-17' for daily and weekly series, '2017-08-17 04:00' for intraday ones. */
export function formatBarTime(t: number, interval: Interval): string {
  const iso = new Date(t).toISOString()
  return interval === '1d' || interval === '1w'
    ? iso.slice(0, 10)
    : `${iso.slice(0, 10)} ${iso.slice(11, 16)}`
}

export function formatDate(t: number): string {
  return new Date(t).toISOString().slice(0, 10)
}

/** Compact duration: '3d 4h', '5h', '45m'. */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  const parts: string[] = []
  if (days) parts.push(`${days}d`)
  if (hours) parts.push(`${hours}h`)
  if (mins || parts.length === 0) parts.push(`${mins}m`)
  return parts.join(' ')
}
