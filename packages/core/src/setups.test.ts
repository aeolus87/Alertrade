import { describe, it, expect } from 'vitest'
import { detectSetups, matchesSetupFilter, computeEntryScore } from './setups.js'
import type { MtfMarketStructure } from './market-zones.js'
import type { FvgAnalysis } from './fvg.js'

const baseStructure: MtfMarketStructure = {
  trend: { '1d': 'bullish', '4h': 'bullish', '1h': 'bullish' },
  majorSupport: {
    low: 99,
    high: 101,
    mid: 100,
    timeframe: '1d',
    touchCount: 3,
    ageBars: 10,
    strength: 70,
    kind: 'support',
  },
  majorResistance: null,
  midSupport: null,
  midResistance: null,
  minorSupport: null,
  minorResistance: null,
  nearbyZones: [],
  swings: [],
}

describe('detectSetups', () => {
  it('tags near 1D support and bull combo', () => {
    const tags = detectSetups(baseStructure, 100.2)
    expect(tags.some((t) => t.type === 'near_1d_support')).toBe(true)
    expect(tags.some((t) => t.type === 'bull_near_support')).toBe(true)
  })

  it('tags demand sniper at tight major support', () => {
    const tags = detectSetups(baseStructure, 100.05)
    expect(tags.some((t) => t.type === 'demand_sniper')).toBe(true)
  })

  it('does not tag demand sniper when 1D bearish', () => {
    const bearish = {
      ...baseStructure,
      trend: { '1d': 'bearish' as const, '4h': 'bearish' as const, '1h': 'bearish' as const },
    }
    const tags = detectSetups(bearish, 100.05)
    expect(tags.some((t) => t.type === 'demand_sniper')).toBe(false)
  })

  it('tags open FVG when actionable gaps exist', () => {
    const fvgs: FvgAnalysis = {
      all: [],
      nearbyUnmitigated: [],
      actionable: [
        {
          low: 95,
          high: 98,
          mid: 96.5,
          direction: 'bullish',
          timeframe: '1h',
          formedAt: 1,
          status: 'unmitigated',
          ageBars: 3,
        },
      ],
      htf: { '1h': [], '4h': [] },
    }
    const tags = detectSetups(baseStructure, 100, fvgs)
    expect(tags.some((t) => t.type === 'open_fvg')).toBe(true)
  })
})

describe('computeEntryScore', () => {
  it('ranks demand sniper with high confidence highest', () => {
    const sniper = detectSetups(baseStructure, 100.05)
    const score = computeEntryScore(85, sniper, 'bullish')
    expect(score).toBeGreaterThan(70)
  })

  it('scores empty setups from confidence only', () => {
    expect(computeEntryScore(80, [], 'ranging')).toBe(20)
  })

  it('adds trend alignment bonus for bull near support', () => {
    const setups = detectSetups(baseStructure, 100.2)
    const aligned = computeEntryScore(60, setups, 'bullish')
    const misaligned = computeEntryScore(60, setups, 'bearish')
    expect(aligned).toBeGreaterThan(misaligned)
  })
})

describe('computeEntryScore veto multipliers', () => {
  it('crushes a strong setup running into an unconfirmed severe knife', () => {
    const sniper = detectSetups(baseStructure, 100.05)
    const clean = computeEntryScore(85, sniper, 'bullish')
    const knifed = computeEntryScore(85, sniper, 'bullish', {
      knife: {
        isFallingKnife: true,
        severity: 'severe',
        reversalConfirmed: false,
        consecutiveDownCloses: 5,
        rangeAtrMultiple: 3,
        atrBelowSupport: 2,
      },
    })
    expect(knifed).toBeLessThan(clean)
    expect(knifed).toBeLessThan(40)
  })

  it('does not veto once the knife reversal is confirmed', () => {
    const sniper = detectSetups(baseStructure, 100.05)
    const confirmed = computeEntryScore(85, sniper, 'bullish', {
      knife: {
        isFallingKnife: true,
        severity: 'severe',
        reversalConfirmed: true,
        consecutiveDownCloses: 5,
        rangeAtrMultiple: 3,
        atrBelowSupport: 2,
      },
    })
    const clean = computeEntryScore(85, sniper, 'bullish')
    expect(confirmed).toBe(clean)
  })

  it('penalizes counter-trend longs', () => {
    const sniper = detectSetups(baseStructure, 100.05)
    const withTrend = computeEntryScore(70, sniper, 'bullish', { trend4h: 'bullish' })
    const counter = computeEntryScore(70, sniper, 'bearish', { trend4h: 'bearish' })
    expect(counter).toBeLessThan(withTrend)
  })

  it('rewards volume confirmation and penalizes dead volume', () => {
    const sniper = detectSetups(baseStructure, 100.05)
    const confirmed = computeEntryScore(70, sniper, 'bullish', {
      volume: { relativeVolume: 2.4, level: 'climax', isClimax: true, isDeadVolume: false },
    })
    const dead = computeEntryScore(70, sniper, 'bullish', {
      volume: { relativeVolume: 0.4, level: 'dead', isClimax: false, isDeadVolume: true },
    })
    expect(confirmed).toBeGreaterThan(dead)
  })

  it('discounts high-impact news windows', () => {
    const sniper = detectSetups(baseStructure, 100.05)
    const calm = computeEntryScore(70, sniper, 'bullish', { newsRisk: 'none' })
    const risky = computeEntryScore(70, sniper, 'bullish', { newsRisk: 'high' })
    expect(risky).toBeLessThan(calm)
  })
})

describe('matchesSetupFilter', () => {
  it('OR mode matches any', () => {
    expect(matchesSetupFilter(['near_1d_support'], ['open_fvg', 'near_1d_support'], 'or')).toBe(
      true,
    )
  })

  it('AND mode requires all', () => {
    expect(matchesSetupFilter(['near_1d_support'], ['open_fvg', 'near_1d_support'], 'and')).toBe(
      false,
    )
    expect(
      matchesSetupFilter(['near_1d_support', 'open_fvg'], ['open_fvg', 'near_1d_support'], 'and'),
    ).toBe(true)
  })
})
