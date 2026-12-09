import { describe, it, expect } from 'vitest'
import { calculateLadder, slDistancePct } from './ladder-sim.js'
import {
  buildEntryRange,
  buildLadderPrefill,
  buildLadderPrefillForMode,
  computeLadderWarnings,
  ensureLongStopBelowEntries,
  findLadderConfirmationTime,
  helpsFillLadderEntries,
  stopLossFromEntries,
  suggestStrategyMode,
} from './ladder-bridge.js'
import type { Candle } from './market.js'
import type { MtfMarketStructure } from './market-zones.js'

const baseStructure: MtfMarketStructure = {
  trend: { '1d': 'bullish', '4h': 'bullish', '1h': 'bullish' },
  majorSupport: {
    low: 95,
    high: 98,
    mid: 96.5,
    timeframe: '1d',
    touchCount: 3,
    ageBars: 10,
    strength: 70,
    kind: 'support',
  },
  majorResistance: {
    low: 108,
    high: 112,
    mid: 110,
    timeframe: '1d',
    touchCount: 2,
    ageBars: 8,
    strength: 65,
    kind: 'resistance',
  },
  midSupport: null,
  midResistance: null,
  minorSupport: {
    low: 99,
    high: 100,
    mid: 99.5,
    timeframe: '1h',
    touchCount: 2,
    ageBars: 5,
    strength: 50,
    kind: 'support',
  },
  minorResistance: {
    low: 104,
    high: 106,
    mid: 105,
    timeframe: '1h',
    touchCount: 2,
    ageBars: 5,
    strength: 50,
    kind: 'resistance',
  },
  nearbyZones: [],
  swings: [],
}

const bearishStructure: MtfMarketStructure = {
  ...baseStructure,
  trend: { '1d': 'bearish', '4h': 'bearish', '1h': 'bearish' },
  majorSupport: {
    low: 0.34,
    high: 0.36,
    mid: 0.35,
    timeframe: '1d',
    touchCount: 3,
    ageBars: 10,
    strength: 70,
    kind: 'support',
  },
  majorResistance: {
    low: 0.468,
    high: 0.475,
    mid: 0.471,
    timeframe: '1d',
    touchCount: 2,
    ageBars: 8,
    strength: 65,
    kind: 'resistance',
  },
  minorSupport: null,
  minorResistance: null,
  midSupport: null,
  midResistance: null,
}

describe('suggestStrategyMode', () => {
  it('suggests long when 1D and 4H bullish', () => {
    expect(suggestStrategyMode({ '1d': 'bullish', '4h': 'bullish' })).toEqual({
      mode: 'long',
      conflictingSignals: false,
    })
  })

  it('suggests short when 1D and 4H bearish', () => {
    expect(suggestStrategyMode({ '1d': 'bearish', '4h': 'bearish' })).toEqual({
      mode: 'short',
      conflictingSignals: false,
    })
  })

  it('flags conflicting signals when mixed', () => {
    expect(suggestStrategyMode({ '1d': 'bullish', '4h': 'bearish' }).conflictingSignals).toBe(true)
  })

  it('suggests short when price is near major resistance', () => {
    const structure: MtfMarketStructure = {
      ...baseStructure,
      trend: { '1d': 'ranging', '4h': 'ranging', '1h': 'ranging' },
      majorResistance: {
        low: 101,
        high: 103,
        mid: 102,
        timeframe: '1d',
        touchCount: 2,
        ageBars: 5,
        strength: 60,
        kind: 'resistance',
      },
    }
    expect(suggestStrategyMode(structure.trend, structure, 102.2).mode).toBe('short')
  })

  it('suggests long when price is near major support', () => {
    const structure: MtfMarketStructure = {
      ...baseStructure,
      trend: { '1d': 'ranging', '4h': 'ranging', '1h': 'ranging' },
      majorSupport: {
        low: 99,
        high: 101,
        mid: 100,
        timeframe: '1d',
        touchCount: 3,
        ageBars: 8,
        strength: 70,
        kind: 'support',
      },
      majorResistance: null,
      minorSupport: null,
      minorResistance: null,
    }
    expect(suggestStrategyMode(structure.trend, structure, 100.5).mode).toBe('long')
  })

  it('suggests short at resistance even when 1D/4H are bullish', () => {
    const structure: MtfMarketStructure = {
      ...baseStructure,
      trend: { '1d': 'bullish', '4h': 'bullish', '1h': 'bullish' },
      minorResistance: {
        low: 654,
        high: 660,
        mid: 657,
        timeframe: '1h',
        touchCount: 3,
        ageBars: 5,
        strength: 65,
        kind: 'resistance',
      },
      majorResistance: {
        low: 680,
        high: 690,
        mid: 685,
        timeframe: '1d',
        touchCount: 2,
        ageBars: 10,
        strength: 70,
        kind: 'resistance',
      },
    }
    expect(suggestStrategyMode(structure.trend, structure, 657).mode).toBe('short')
  })

  it('suggests short for ZEC-style rejection (1H bearish, below 700 resistance)', () => {
    const zecStructure: MtfMarketStructure = {
      ...baseStructure,
      trend: { '1d': 'bullish', '4h': 'ranging', '1h': 'bearish' },
      majorSupport: {
        low: 480,
        high: 520,
        mid: 500,
        timeframe: '1d',
        touchCount: 3,
        ageBars: 20,
        strength: 75,
        kind: 'support',
      },
      majorResistance: {
        low: 680,
        high: 720,
        mid: 700,
        timeframe: '1d',
        touchCount: 2,
        ageBars: 10,
        strength: 70,
        kind: 'resistance',
      },
      minorSupport: null,
      minorResistance: null,
      midSupport: null,
      midResistance: null,
    }
    expect(suggestStrategyMode(zecStructure.trend, zecStructure, 657.03).mode).toBe('short')
  })

  it('suggests short on 1H bearish alone when HTF is mixed', () => {
    expect(
      suggestStrategyMode({ '1d': 'bullish', '4h': 'ranging', '1h': 'bearish' }).mode,
    ).toBe('short')
  })
})

describe('buildEntryRange', () => {
  it('matches TradingView short ladder on GRASS (entry 1 near price)', () => {
    const price = 0.4451
    const { rangeStart, rangeEnd } = buildEntryRange(price, 'short')
    expect(rangeStart).toBeCloseTo(0.446, 3)
    expect(rangeEnd).toBeCloseTo(0.47, 3)
    expect(rangeStart).toBeGreaterThan(price)
    expect(rangeEnd).toBeGreaterThan(rangeStart)
  })

  it('keeps long range below current price', () => {
    const price = 102
    const { rangeStart, rangeEnd } = buildEntryRange(price, 'long')
    expect(rangeEnd).toBeLessThan(price)
    expect(rangeStart).toBeLessThan(rangeEnd)
  })
})

describe('stopLossFromEntries', () => {
  it('places SL beyond last short entry (~2.1%)', () => {
    const rangeEnd = 0.47
    const sl = stopLossFromEntries('short', 0.446, rangeEnd)
    expect(sl).toBeCloseTo(0.48, 2)
    expect(sl).toBeGreaterThan(rangeEnd * 1.02)
  })
})

describe('buildLadderPrefill', () => {
  it('prefills long with SL below entries and TP at resistance when at support', () => {
    const atSupport: MtfMarketStructure = {
      ...baseStructure,
      minorResistance: null,
    }
    const { prefill } = buildLadderPrefill(atSupport, 97)
    expect(prefill.mode).toBe('long')
    expect(prefill.stopLoss).toBeLessThan(prefill.rangeStart)
    expect(prefill.takeProfit).toBeGreaterThan(prefill.rangeEnd)
    expect(prefill.rangeEnd).toBeLessThan(97)
  })

  it('prefills short when price sits inside resistance (BNB-style)', () => {
    const bnbAtResistance: MtfMarketStructure = {
      ...baseStructure,
      trend: { '1d': 'bullish', '4h': 'bullish', '1h': 'bullish' },
      minorResistance: {
        low: 654,
        high: 660,
        mid: 657,
        timeframe: '1h',
        touchCount: 3,
        ageBars: 5,
        strength: 65,
        kind: 'resistance',
      },
    }
    const { prefill } = buildLadderPrefill(bnbAtResistance, 657)
    expect(prefill.mode).toBe('short')
    expect(prefill.rangeStart).toBeGreaterThan(657)
    expect(prefill.rangeEnd).toBeGreaterThan(prefill.rangeStart)
    expect(prefill.takeProfit).toBeLessThan(657)
  })

  it('prefills GRASS-style short with TP at major support', () => {
    const price = 0.4451
    const { prefill } = buildLadderPrefill(bearishStructure, price)
    expect(prefill.mode).toBe('short')
    expect(prefill.rangeStart).toBeCloseTo(0.446, 3)
    expect(prefill.rangeEnd).toBeCloseTo(0.47, 3)
    expect(prefill.stopLoss).toBeCloseTo(0.48, 2)
    expect(prefill.takeProfit).toBeCloseTo(0.35, 2)
  })

  it('prefills tight Demand Sniper long at 1D support (LTC-style)', () => {
    const ltcAtSupport: MtfMarketStructure = {
      ...baseStructure,
      trend: { '1d': 'bullish', '4h': 'bullish', '1h': 'bullish' },
      majorSupport: {
        low: 52.66,
        high: 52.72,
        mid: 52.69,
        timeframe: '1d',
        touchCount: 3,
        ageBars: 12,
        strength: 75,
        kind: 'support',
      },
      majorResistance: {
        low: 55.5,
        high: 55.98,
        mid: 55.74,
        timeframe: '1d',
        touchCount: 2,
        ageBars: 10,
        strength: 70,
        kind: 'resistance',
      },
      minorSupport: null,
      minorResistance: {
        low: 54.0,
        high: 54.6,
        mid: 54.3,
        timeframe: '1h',
        touchCount: 2,
        ageBars: 5,
        strength: 55,
        kind: 'resistance',
      },
      midSupport: null,
      midResistance: null,
    }
    const price = 52.71
    const { prefill } = buildLadderPrefill(ltcAtSupport, price)

    expect(prefill.mode).toBe('long')
    expect(prefill.rangeStart).toBeGreaterThan(52.4)
    expect(prefill.rangeStart).toBeLessThan(52.66)
    expect(prefill.rangeEnd).toBeLessThan(price)
    expect((price - prefill.rangeStart) / price).toBeLessThan(0.02)
    expect(prefill.stopLoss).toBeLessThan(prefill.rangeStart)
    expect(slDistancePct('long', prefill.rangeStart, prefill.stopLoss)).toBeGreaterThanOrEqual(0.0209)
    expect(prefill.stopLoss).toBe(ensureLongStopBelowEntries(prefill.rangeStart, 52.66 * 0.995))
    expect(prefill.takeProfit).toBeGreaterThan(54.3)
    expect(prefill.takeProfit).toBeCloseTo(55.74 * 1.002, 1)

    const ladder = calculateLadder({
      mode: 'long',
      rangeStart: prefill.rangeStart,
      rangeEnd: prefill.rangeEnd,
      stopLoss: prefill.stopLoss,
      takeProfit: prefill.takeProfit,
      riskBudget: 100,
      leverage: 10,
      numEntries: 5,
    })
    expect(ladder.entries.every((e) => e.margin > 0)).toBe(true)
    expect(ladder.summary.riskReward).toBeGreaterThanOrEqual(1)
  })
})

describe('buildLadderPrefillForMode', () => {
  it('builds opposite entry bands for long vs short', () => {
    const long = buildLadderPrefillForMode(baseStructure, 102, 'long')
    const short = buildLadderPrefillForMode(baseStructure, 102, 'short')
    expect(short.prefill.rangeStart).toBeGreaterThan(102)
    expect(long.prefill.rangeEnd).toBeLessThan(102)
    expect(long.prefill.stopLoss).toBeLessThan(long.prefill.rangeStart)
    expect(short.prefill.stopLoss).toBeGreaterThan(short.prefill.rangeEnd)
  })

  it('short at support scales entries toward resistance with balanced TP', () => {
    const gweiAtSupport: MtfMarketStructure = {
      ...baseStructure,
      trend: { '1d': 'bullish', '4h': 'bearish', '1h': 'bearish' },
      majorSupport: {
        low: 0.1094,
        high: 0.1146,
        mid: 0.112,
        timeframe: '1d',
        touchCount: 2,
        ageBars: 10,
        strength: 70,
        kind: 'support',
      },
      majorResistance: {
        low: 0.128,
        high: 0.135,
        mid: 0.1315,
        timeframe: '1d',
        touchCount: 2,
        ageBars: 8,
        strength: 65,
        kind: 'resistance',
      },
      minorSupport: null,
      minorResistance: null,
      midSupport: null,
      midResistance: null,
    }
    const price = 0.1151
    const { prefill, structureWarnings } = buildLadderPrefillForMode(gweiAtSupport, price, 'short')

    expect(prefill.rangeEnd).toBeGreaterThan(0.118)
    expect(prefill.rangeEnd).toBeLessThan(0.128)
    expect(prefill.stopLoss).toBeGreaterThan(0.135)
    expect(prefill.takeProfit).toBeLessThan(0.112)
    expect(structureWarnings.some((w) => w.includes('support'))).toBe(true)

    const ladder = calculateLadder({
      mode: 'short',
      rangeStart: prefill.rangeStart,
      rangeEnd: prefill.rangeEnd,
      stopLoss: prefill.stopLoss,
      takeProfit: prefill.takeProfit,
      riskBudget: 100,
      leverage: 10,
      numEntries: 5,
    })
    expect(ladder.summary.riskReward).toBeGreaterThanOrEqual(0.95)
  })

  it('decouples alternate short SL/TP from suggested long targets', () => {
    const gweiAtSupport: MtfMarketStructure = {
      ...baseStructure,
      trend: { '1d': 'bullish', '4h': 'bearish', '1h': 'bearish' },
      majorSupport: {
        low: 0.1094,
        high: 0.1146,
        mid: 0.112,
        timeframe: '1d',
        touchCount: 2,
        ageBars: 10,
        strength: 70,
        kind: 'support',
      },
      majorResistance: {
        low: 0.128,
        high: 0.135,
        mid: 0.1315,
        timeframe: '1d',
        touchCount: 2,
        ageBars: 8,
        strength: 65,
        kind: 'resistance',
      },
      minorSupport: {
        low: 0.095,
        high: 0.102,
        mid: 0.0985,
        timeframe: '4h',
        touchCount: 2,
        ageBars: 6,
        strength: 55,
        kind: 'support',
      },
      minorResistance: null,
      midSupport: null,
      midResistance: null,
    }
    const price = 0.1151
    const suggested = buildLadderPrefillForMode(gweiAtSupport, price, 'long')
    const alternate = buildLadderPrefillForMode(gweiAtSupport, price, 'short', {
      suggestedMode: 'long',
      suggestedPrefill: suggested.prefill,
    })

    expect(alternate.prefill.stopLoss).toBeGreaterThan(suggested.prefill.takeProfit * 1.01)
    expect(alternate.prefill.takeProfit).toBeLessThan(suggested.prefill.stopLoss * 0.99)
    expect(alternate.structureWarnings.some((w) => w.includes('outer zone'))).toBe(true)
  })

  it('keeps short and alternate long levels positive when stop is far above entries', () => {
    const micro: MtfMarketStructure = {
      ...baseStructure,
      trend: { '1d': 'ranging', '4h': 'bearish', '1h': 'bearish' },
      majorSupport: {
        low: 0.0029,
        high: 0.0032,
        mid: 0.00305,
        timeframe: '1d',
        touchCount: 2,
        ageBars: 10,
        strength: 60,
        kind: 'support',
      },
      majorResistance: {
        low: 0.0038,
        high: 0.011,
        mid: 0.006,
        timeframe: '1d',
        touchCount: 2,
        ageBars: 8,
        strength: 65,
        kind: 'resistance',
      },
      minorSupport: null,
      minorResistance: null,
      midSupport: null,
      midResistance: null,
    }
    const price = 0.003304
    const short = buildLadderPrefillForMode(micro, price, 'short')
    expect(short.prefill.takeProfit).toBeGreaterThan(0)
    expect(short.prefill.stopLoss).toBeGreaterThan(short.prefill.rangeEnd)
    expect(short.prefill.takeProfit).toBeLessThan(short.prefill.rangeStart)

    const long = buildLadderPrefillForMode(micro, price, 'long', {
      suggestedMode: 'short',
      suggestedPrefill: short.prefill,
    })
    expect(long.prefill.stopLoss).toBeGreaterThan(0)
    expect(long.prefill.takeProfit).toBeGreaterThan(0)
    expect(long.prefill.stopLoss).toBeLessThan(long.prefill.rangeStart)
    expect(long.prefill.takeProfit).toBeGreaterThan(long.prefill.rangeEnd)
  })
})

describe('findLadderConfirmationTime', () => {
  const zecResistance: MtfMarketStructure = {
    ...baseStructure,
    trend: { '1d': 'bullish', '4h': 'ranging', '1h': 'bearish' },
    majorResistance: {
      low: 680,
      high: 720,
      mid: 700,
      timeframe: '1d',
      touchCount: 2,
      ageBars: 10,
      strength: 70,
      kind: 'resistance',
    },
  }

  it('finds bearish rejection candle at resistance for short', () => {
    const rejectTime = 1_700_000_000_000
    const candles: Candle[] = [
      {
        openTime: rejectTime - 3_600_000,
        open: 690,
        high: 695,
        low: 685,
        close: 692,
        volume: 1,
      },
      {
        openTime: rejectTime,
        open: 692,
        high: 710,
        low: 688,
        close: 665,
        volume: 1,
      },
      {
        openTime: rejectTime + 3_600_000,
        open: 665,
        high: 668,
        low: 655,
        close: 657,
        volume: 1,
      },
    ]
    expect(
      findLadderConfirmationTime(candles, 'short', zecResistance, 657),
    ).toBe(rejectTime)
  })

  it('finds bullish bounce candle at support for long', () => {
    const bounceTime = 1_700_100_000_000
    const atSupport: MtfMarketStructure = {
      ...baseStructure,
      majorSupport: {
        low: 95,
        high: 100,
        mid: 97.5,
        timeframe: '1d',
        touchCount: 3,
        ageBars: 8,
        strength: 70,
        kind: 'support',
      },
    }
    const candles: Candle[] = [
      {
        openTime: bounceTime,
        open: 101,
        high: 102,
        low: 96,
        close: 101.5,
        volume: 1,
      },
      {
        openTime: bounceTime + 3_600_000,
        open: 101.5,
        high: 103,
        low: 100.5,
        close: 102.5,
        volume: 1,
      },
    ]
    expect(findLadderConfirmationTime(candles, 'long', atSupport, 102.5)).toBe(bounceTime)
  })

  it('uses recent pump high when no rejection but price rallied (GRASS-style)', () => {
    const oldReject = 1_700_000_000_000
    const pumpPeak = 1_700_500_000_000
    const resistance: MtfMarketStructure = {
      ...baseStructure,
      majorResistance: {
        low: 0.48,
        high: 0.52,
        mid: 0.5,
        timeframe: '1d',
        touchCount: 2,
        ageBars: 40,
        strength: 70,
        kind: 'resistance',
        firstTouchTime: oldReject,
        lastTouchTime: oldReject,
      },
    }
    const candles: Candle[] = [
      {
        openTime: oldReject,
        open: 0.46,
        high: 0.49,
        low: 0.45,
        close: 0.47,
        volume: 1,
      },
      ...Array.from({ length: 28 }, (_, i) => ({
        openTime: oldReject + (i + 1) * 86_400_000,
        open: 0.42,
        high: 0.43,
        low: 0.41,
        close: 0.425,
        volume: 1,
      })),
      {
        openTime: pumpPeak,
        open: 0.425,
        high: 0.472,
        low: 0.42,
        close: 0.468,
        volume: 1,
      },
      {
        openTime: pumpPeak + 86_400_000,
        open: 0.468,
        high: 0.47,
        low: 0.445,
        close: 0.446,
        volume: 1,
      },
    ]
    expect(findLadderConfirmationTime(candles, 'short', resistance, 0.446)).toBe(pumpPeak)
  })
})

describe('helpsFillLadderEntries', () => {
  it('treats 1H bullish as helpful for short ladder fills', () => {
    expect(helpsFillLadderEntries('short', 'bullish')).toBe(true)
  })

  it('treats 1H bearish as helpful for long ladder fills', () => {
    expect(helpsFillLadderEntries('long', 'bearish')).toBe(true)
  })
})

describe('computeLadderWarnings', () => {
  it('warns when SL is too close to last entry', () => {
    const warnings = computeLadderWarnings('short', 0.43, 0.446, 0.47, 0.471, baseStructure.trend)
    expect(warnings.some((w) => w.includes('last entry'))).toBe(true)
  })
})
