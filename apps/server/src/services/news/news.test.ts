import { describe, it, expect } from 'vitest'
import { parseForexFactoryEvents } from './calendar.js'
import { computeNewsRisk } from './index.js'

const NOW = Date.UTC(2026, 4, 29, 12, 0, 0)

describe('parseForexFactoryEvents', () => {
  it('parses and normalizes the forex factory feed shape', () => {
    const events = parseForexFactoryEvents([
      {
        title: 'FOMC Statement',
        country: 'USD',
        date: '2026-05-29T14:00:00-04:00',
        impact: 'High',
      },
      { title: 'Holiday', country: 'GBP', date: '2026-05-29T00:00:00-04:00', impact: 'Holiday' },
      { title: 'Bad row', country: 'USD', date: 'not-a-date', impact: 'High' },
    ])
    expect(events).toHaveLength(2)
    expect(events[0].impact).toBe('high')
    expect(events[1].impact).toBe('holiday')
  })

  it('returns empty for non-array input', () => {
    expect(parseForexFactoryEvents(null)).toEqual([])
    expect(parseForexFactoryEvents({})).toEqual([])
  })
})

describe('computeNewsRisk', () => {
  it('flags high risk for a high-impact event within 2 hours', () => {
    const result = computeNewsRisk(
      [{ title: 'CPI', country: 'USD', impact: 'high', time: NOW + 60 * 60 * 1000 }],
      NOW,
    )
    expect(result.level).toBe('high')
    expect(result.available).toBe(true)
    expect(result.nextHighImpact?.title).toBe('CPI')
  })

  it('flags elevated risk within 12 hours', () => {
    const result = computeNewsRisk(
      [{ title: 'NFP', country: 'USD', impact: 'high', time: NOW + 6 * 60 * 60 * 1000 }],
      NOW,
    )
    expect(result.level).toBe('elevated')
  })

  it('returns none when the next high-impact event is far away', () => {
    const result = computeNewsRisk(
      [{ title: 'FOMC', country: 'USD', impact: 'high', time: NOW + 48 * 60 * 60 * 1000 }],
      NOW,
    )
    expect(result.level).toBe('none')
    expect(result.available).toBe(true)
  })

  it('ignores past events and non-high impact', () => {
    const result = computeNewsRisk(
      [
        { title: 'Old', country: 'USD', impact: 'high', time: NOW - 3_600_000 },
        { title: 'Minor', country: 'EUR', impact: 'low', time: NOW + 3_600_000 },
      ],
      NOW,
    )
    expect(result.level).toBe('none')
    expect(result.nextHighImpact).toBeNull()
  })
})
