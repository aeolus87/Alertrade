import { describe, it, expect } from 'vitest'
import {
  parseKlines,
  findSwingPoints,
  analyzeStructure,
  analyzeMtfStructure,
  buildAlerts,
  buildMarketConfidence,
  computeConfidence,
  detectTrend,
  type Candle,
  type MarketStructure,
} from './market.js'

function makeCandles(prices: number[]): Candle[] {
  return prices.map((close, i) => ({
    openTime: i * 3_600_000,
    open: close - 1,
    high: close + 2,
    low: close - 2,
    close,
    volume: 100,
  }))
}

describe('parseKlines', () => {
  it('parses a valid kline row', () => {
    const candles = parseKlines([[1700000000000, '100', '110', '90', '105', '1000']])
    expect(candles[0]).toEqual({
      openTime: 1700000000000,
      open: 100,
      high: 110,
      low: 90,
      close: 105,
      volume: 1000,
    })
  })

  it('throws on invalid row', () => {
    expect(() => parseKlines([['bad']])).toThrow('Invalid kline row')
  })
})

describe('findSwingPoints', () => {
  it('returns empty for short series', () => {
    expect(findSwingPoints(makeCandles([100, 101, 102]), 5)).toEqual([])
  })

  it('detects a local high', () => {
    const prices = [10, 11, 12, 13, 14, 20, 14, 13, 12, 11, 10, 9, 8, 7, 6]
    const swings = findSwingPoints(makeCandles(prices), 2)
    const highs = swings.filter((s) => s.type === 'high')
    expect(highs.some((s) => s.price === 22)).toBe(true)
  })
})

describe('analyzeStructure', () => {
  it('detects bullish trend from rising swings', () => {
    const prices = [
      100, 102, 104, 106, 108, 110, 108, 106, 104, 102, 100, 102, 104, 106, 108, 110, 112, 114, 116,
      118, 120, 118, 116, 114, 112, 110, 112, 114, 116, 118, 120, 122, 124, 126,
    ]
    const structure = analyzeStructure(makeCandles(prices))
    expect(structure.trend['1h']).toBe('bullish')
    expect(structure.minorSupport).not.toBeNull()
  })
})

describe('analyzeMtfStructure', () => {
  it('clusters swings into zones with touch counts', () => {
    const prices = [
      100, 102, 104, 106, 108, 110, 108, 106, 104, 102, 100, 102, 104, 106, 108, 110, 112, 114, 116,
      118, 120, 118, 116, 114, 112, 110, 112, 114, 116, 118, 120, 122, 124, 126,
    ]
    const candles = makeCandles(prices)
    const structure = analyzeMtfStructure(
      candles,
      candles,
      candles,
      126,
      detectTrend,
      findSwingPoints,
    )
    expect(structure.majorSupport?.touchCount).toBeGreaterThanOrEqual(1)
    expect(structure.majorSupport?.low).toBeLessThanOrEqual(structure.majorSupport?.high ?? 0)
  })
})

describe('buildAlerts', () => {
  it('adds near-support alert when price is close', () => {
    const structure: MarketStructure = {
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
    const alerts = buildAlerts(structure, 100.5, 2)
    expect(alerts.some((a) => a.message.toLowerCase().includes('support'))).toBe(true)
  })

  it('includes MTF trend info alert', () => {
    const structure = {
      trend: { '1d': 'bearish' as const, '4h': 'bearish' as const, '1h': 'bearish' as const },
      majorSupport: null,
      majorResistance: null,
      midSupport: null,
      midResistance: null,
      minorSupport: null,
      minorResistance: null,
      nearbyZones: [],
      swings: [],
    }
    const alerts = buildAlerts(structure, 100)
    expect(alerts[0].message).toContain('1D trend')
  })
})

describe('computeConfidence', () => {
  it('scores aligned MTF structure higher than ranging', () => {
    const bullish: MarketStructure = {
      trend: { '1d': 'bullish', '4h': 'bullish', '1h': 'bullish' },
      majorSupport: {
        low: 100,
        high: 102,
        mid: 101,
        timeframe: '1d',
        touchCount: 3,
        ageBars: 20,
        strength: 75,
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
    const ranging: MarketStructure = {
      trend: { '1d': 'ranging', '4h': 'ranging', '1h': 'ranging' },
      majorSupport: null,
      majorResistance: null,
      midSupport: null,
      midResistance: null,
      minorSupport: null,
      minorResistance: null,
      nearbyZones: [],
      swings: [],
    }
    const bullishScore = computeConfidence(bullish, buildAlerts(bullish, 108))
    const rangingScore = computeConfidence(ranging, buildAlerts(ranging, 108))
    expect(bullishScore).toBeGreaterThan(rangingScore)
  })
})

describe('buildMarketConfidence', () => {
  it('matches computeConfidence with MTF zone alerts only', () => {
    const structure: MarketStructure = {
      trend: { '1d': 'bullish', '4h': 'bullish', '1h': 'bullish' },
      majorSupport: {
        low: 100,
        high: 102,
        mid: 101,
        timeframe: '1d',
        touchCount: 3,
        ageBars: 20,
        strength: 75,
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
    const lastPrice = 108
    const built = buildMarketConfidence(structure, lastPrice)
    const legacy = computeConfidence(structure, buildAlerts(structure, lastPrice))
    expect(built.confidence).toBe(legacy)
    expect(built.confidenceBreakdown.total).toBe(legacy)
  })

  it('surfaces signal factors and lowers confidence on an unconfirmed knife', () => {
    const structure: MarketStructure = {
      trend: { '1d': 'bullish', '4h': 'bullish', '1h': 'bullish' },
      majorSupport: {
        low: 100,
        high: 102,
        mid: 101,
        timeframe: '1d',
        touchCount: 3,
        ageBars: 20,
        strength: 75,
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
    const base = buildMarketConfidence(structure, 108)
    const withSignals = buildMarketConfidence(structure, 108, {
      volume: { relativeVolume: 0.4, level: 'dead', isClimax: false, isDeadVolume: true },
      knife: {
        isFallingKnife: true,
        severity: 'severe',
        reversalConfirmed: false,
        consecutiveDownCloses: 6,
        rangeAtrMultiple: 3,
        atrBelowSupport: 2,
      },
    })
    expect(withSignals.confidence).toBeLessThan(base.confidence)
    expect(
      withSignals.confidenceBreakdown.factors.some((f) => f.label.includes('falling knife')),
    ).toBe(true)
  })
})
