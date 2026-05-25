import { describe, it, expect } from 'vitest'
import {
  analyzeFvgs,
  buildFvgAlerts,
  dedupeFvgs,
  findFvgs,
  isActionableFvg,
  selectFvgsForDisplay,
  type FairValueGap,
} from './fvg.js'
import type { Candle } from './market.js'

function c(openTime: number, o: number, h: number, l: number, cl: number): Candle {
  return { openTime, open: o, high: h, low: l, close: cl, volume: 100 }
}

describe('findFvgs', () => {
  it('detects a bullish FVG', () => {
    const candles = [
      c(0, 98, 100, 97, 99),
      c(1, 102, 108, 101, 107),
      c(2, 110, 115, 109, 114),
    ]
    const fvgs = findFvgs(candles, '1h')
    expect(fvgs).toHaveLength(1)
    expect(fvgs[0].direction).toBe('bullish')
    expect(fvgs[0].low).toBe(100)
    expect(fvgs[0].high).toBe(109)
    expect(fvgs[0].status).toBe('unmitigated')
  })

  it('marks FVG as mitigated when price returns', () => {
    const candles = [
      c(0, 98, 100, 97, 99),
      c(1, 102, 108, 101, 107),
      c(2, 110, 115, 109, 114),
      c(3, 108, 109, 104, 105),
    ]
    const fvgs = findFvgs(candles, '1h')
    expect(fvgs[0].status).toBe('mitigated')
    expect(fvgs[0].mitigatedAt).toBe(3)
  })

  it('detects bearish FVG', () => {
    const candles = [
      c(0, 112, 115, 110, 111),
      c(1, 105, 106, 100, 101),
      c(2, 98, 99, 95, 96),
    ]
    const fvgs = findFvgs(candles, '1h')
    expect(fvgs[0].direction).toBe('bearish')
    expect(fvgs[0].low).toBe(99)
    expect(fvgs[0].high).toBe(110)
  })
})

describe('isActionableFvg', () => {
  const bullish: FairValueGap = {
    low: 100,
    high: 105,
    mid: 102.5,
    direction: 'bullish',
    timeframe: '1h',
    formedAt: 1,
    status: 'unmitigated',
    ageBars: 5,
  }

  it('includes bullish gap below price', () => {
    expect(isActionableFvg(bullish, 110, true)).toBe(true)
  })

  it('excludes bullish gap already above price', () => {
    expect(isActionableFvg(bullish, 95, true)).toBe(false)
  })
})

describe('selectFvgsForDisplay', () => {
  const analysis = {
    all: [
      {
        low: 100,
        high: 105,
        mid: 102.5,
        direction: 'bullish' as const,
        timeframe: '1h' as const,
        formedAt: 1,
        status: 'unmitigated' as const,
        ageBars: 5,
      },
      {
        low: 200,
        high: 210,
        mid: 205,
        direction: 'bearish' as const,
        timeframe: '1h' as const,
        formedAt: 2,
        status: 'mitigated' as const,
        ageBars: 10,
      },
    ],
    nearbyUnmitigated: [
      {
        low: 100,
        high: 105,
        mid: 102.5,
        direction: 'bullish' as const,
        timeframe: '1h' as const,
        formedAt: 1,
        status: 'unmitigated' as const,
        ageBars: 5,
      },
    ],
    actionable: [
      {
        low: 100,
        high: 105,
        mid: 102.5,
        direction: 'bullish' as const,
        timeframe: '1h' as const,
        formedAt: 1,
        status: 'unmitigated' as const,
        ageBars: 5,
      },
    ],
    htf: { '1h': [], '4h': [] },
  }

  it('caps to actionable unmitigated gaps', () => {
    const visible = selectFvgsForDisplay(analysis, true, 110)
    expect(visible.length).toBeLessThanOrEqual(3)
    expect(visible[0].status).toBe('unmitigated')
  })
})

describe('dedupeFvgs', () => {
  it('merges overlapping gaps same direction', () => {
    const a: FairValueGap = {
      low: 100,
      high: 105,
      mid: 102.5,
      direction: 'bullish',
      timeframe: '1h',
      formedAt: 1,
      status: 'unmitigated',
      ageBars: 5,
    }
    const b: FairValueGap = { ...a, low: 101, high: 108, mid: 104.5, formedAt: 2 }
    const deduped = dedupeFvgs([a, b])
    expect(deduped).toHaveLength(1)
    expect(deduped[0].high).toBe(108)
  })
})

describe('analyzeFvgs', () => {
  it('returns actionable subset', () => {
    const candles = [
      c(0, 98, 100, 97, 99),
      c(1, 102, 108, 101, 107),
      c(2, 110, 115, 109, 114),
    ]
    const analysis = analyzeFvgs(candles, '1h', 110)
    expect(analysis.all).toHaveLength(1)
    expect(analysis.actionable.length).toBeLessThanOrEqual(3)
  })
})

describe('buildFvgAlerts', () => {
  it('alerts when price is inside unmitigated FVG', () => {
    const fvg: FairValueGap = {
      low: 100,
      high: 105,
      mid: 102.5,
      direction: 'bullish',
      timeframe: '1h',
      formedAt: 1,
      status: 'unmitigated',
      ageBars: 3,
    }
    const alerts = buildFvgAlerts([fvg], 103)
    expect(alerts[0].message).toContain('inside')
    expect(alerts[0].message).toContain('FVG')
  })
})

describe('isFvgMitigated ce50', () => {
  it('ce50 requires mid touch; wick mitigates on partial gap touch', () => {
    const candles = [
      c(0, 98, 100, 97, 99),
      c(1, 102, 108, 101, 107),
      c(2, 110, 115, 109, 114),
      c(3, 100, 102, 99, 101),
    ]
    const wick = findFvgs(candles, '1h', false, 'wick')
    const ce50 = findFvgs(candles, '1h', false, 'ce50')
    expect(wick[0].status).toBe('mitigated')
    expect(ce50[0].status).toBe('unmitigated')
  })

  it('wick mode mitigates on full gap touch', () => {
    const candles = [
      c(0, 98, 100, 97, 99),
      c(1, 102, 108, 101, 107),
      c(2, 110, 115, 109, 114),
      c(3, 108, 109, 104, 105),
    ]
    const wick = findFvgs(candles, '1h', false, 'wick')
    expect(wick[0].status).toBe('mitigated')
  })
})
