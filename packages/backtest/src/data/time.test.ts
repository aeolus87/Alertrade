import { describe, expect, it } from 'vitest'
import {
  alignUp,
  bucketStart,
  formatDuration,
  isAligned,
  parseInterval,
  parseTime,
} from './time.js'

describe('time helpers', () => {
  it('parses ISO dates as UTC, ms epochs, and rejects garbage', () => {
    expect(parseTime('2019-01-01')).toBe(Date.UTC(2019, 0, 1))
    expect(parseTime('2019-01-01T05:30')).toBe(Date.UTC(2019, 0, 1, 5, 30))
    expect(parseTime('2019-01-01T05:30:00+02:00')).toBe(Date.UTC(2019, 0, 1, 3, 30))
    expect(parseTime(1546300800000)).toBe(1546300800000)
    expect(parseTime('1546300800000')).toBe(1546300800000)
    expect(() => parseTime('yesterday', '--start')).toThrow("Invalid --start 'yesterday'")
    expect(() => parseTime('2019-13-45')).toThrow(/Invalid time/)
    expect(() => parseTime(Number.NaN)).toThrow(/Invalid time/)
  })

  it('aligns buckets to UTC, weeks to Monday', () => {
    const thu = Date.UTC(2017, 7, 17, 13, 45)
    expect(bucketStart(thu, '4h')).toBe(Date.UTC(2017, 7, 17, 12))
    expect(bucketStart(thu, '1d')).toBe(Date.UTC(2017, 7, 17))
    expect(bucketStart(thu, '1w')).toBe(Date.UTC(2017, 7, 14))
    expect(new Date(bucketStart(thu, '1w')).getUTCDay()).toBe(1)
    expect(alignUp(thu, '1w')).toBe(Date.UTC(2017, 7, 21))
    expect(alignUp(Date.UTC(2017, 7, 21), '1w')).toBe(Date.UTC(2017, 7, 21))
    expect(isAligned(Date.UTC(2017, 7, 17, 15), '15m')).toBe(true)
    expect(isAligned(Date.UTC(2017, 7, 17, 15, 1), '5m')).toBe(false)
  })

  it('parses intervals and formats durations', () => {
    expect(parseInterval(' 4h ')).toBe('4h')
    expect(() => parseInterval('60m')).toThrow("Unknown interval '60m'")
    expect(formatDuration(3 * 86_400_000 + 3_600_000)).toBe('3d 1h')
    expect(formatDuration(45 * 60_000)).toBe('45m')
    expect(formatDuration(0)).toBe('0m')
  })
})
