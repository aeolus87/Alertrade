import { describe, it, expect } from 'vitest'
import {
  CANDLE_PATTERN_IDS,
  CANDLE_PATTERN_INFO,
  detectPatterns,
  isBearishEngulfing,
  isBearishHarami,
  isBearishInsideBarFalseBreakout,
  isBearishPinBar,
  isBullishEngulfing,
  isBullishHarami,
  isBullishInsideBarFalseBreakout,
  isBullishPinBar,
  isDoji,
  isDragonflyDoji,
  isEveningStar,
  isGravestoneDoji,
  isInsideBar,
  isMorningStar,
  isTweezerBottom,
  isTweezerTop,
  patternSeries,
  type CandlePatternId,
  type CandlePatternOptions,
} from './candle-patterns.js'
import { atrSeries } from './indicators.js'
import type { Candle } from './market.js'

// Unless stated otherwise every example uses ATR = 10, so 0.5·ATR = 5, ε = 0.05·ATR = 0.5, etc.
const ATR = 10

function bar(open: number, high: number, low: number, close: number): Candle {
  return { open, high, low, close, volume: 1, openTime: 0 }
}

/** Ids found at the last bar. */
function ids(bars: Candle[], atr = ATR, options?: CandlePatternOptions): CandlePatternId[] {
  return detectPatterns(bars, bars.length - 1, atr, options).map((m) => m.id)
}

/** Price-negated copy: bullish geometry becomes the bearish mirror (H ↔ −L). */
function mirror(c: Candle): Candle {
  return { ...c, open: -c.open, high: -c.low, low: -c.high, close: -c.close }
}

function randomCandles(n: number, seed = 99): Candle[] {
  let s = seed
  const rand = () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
  const out: Candle[] = []
  let price = 100
  for (let i = 0; i < n; i++) {
    const open = price
    const close = open + (rand() - 0.5) * 4
    out.push({
      open,
      high: Math.max(open, close) + rand() ** 2 * 3,
      low: Math.min(open, close) - rand() ** 2 * 3,
      close,
      volume: 1,
      openTime: 60_000 * i,
    })
    price = close
  }
  return out
}

describe('P-01 bullish engulfing', () => {
  // bar 1 bear 105→100; bar 2 bull 100.3→106: O2 ≤ C1 + ε (100.3 ≤ 100.5), C2 > O1, body2 5.7 ≥ 5
  const pos = [bar(105, 106, 99, 100), bar(100.3, 107, 99.5, 106)]

  it('matches the doc definition', () => {
    expect(ids(pos)).toContain('P-01')
    expect(isBullishEngulfing(pos, 1, ATR)).toBe(true)
    expect(detectPatterns(pos, 1, ATR).find((m) => m.id === 'P-01')).toEqual({
      id: 'P-01',
      name: 'Bullish engulfing',
      direction: 'bullish',
      bars: 2,
      engulfedCount: 1,
    })
  })

  it('near miss: O2 just above C1 + ε (100.6 > 100.5)', () => {
    expect(isBullishEngulfing([pos[0], bar(100.6, 107, 99.5, 106)], 1, ATR)).toBe(false)
  })

  it('near miss: body2 4.9 < 0.5·ATR', () => {
    expect(
      isBullishEngulfing([bar(103, 104, 99.5, 100), bar(100, 105.5, 99.8, 104.9)], 1, ATR),
    ).toBe(false)
  })

  it('near miss: C2 equal to O1 is not beyond it', () => {
    expect(isBullishEngulfing([pos[0], bar(100, 107, 99.5, 105)], 1, ATR)).toBe(false)
  })

  it('engMode range also needs H2 ≥ H1 and L2 ≤ L1', () => {
    expect(isBullishEngulfing(pos, 1, ATR, { engMode: 'range' })).toBe(false) // L2 99.5 > L1 99
    const wide = [pos[0], bar(100.3, 107, 98.9, 106)]
    expect(isBullishEngulfing(wide, 1, ATR, { engMode: 'range' })).toBe(true)
  })

  it('engRequireOpposite = false accepts a bullish first bar', () => {
    const sameColour = [bar(100, 105.5, 99.5, 105), bar(99.8, 106.5, 99, 106)]
    expect(isBullishEngulfing(sameColour, 1, ATR)).toBe(false)
    expect(isBullishEngulfing(sameColour, 1, ATR, { engRequireOpposite: false })).toBe(true)
  })

  it('engulfedCount counts consecutive earlier bodies inside [O2 − ε, C2]', () => {
    const bars = [
      bar(95, 96.5, 94.5, 96), // body 95–96: below O2 − ε = 99.8 → stops the count
      bar(101, 102.5, 100.5, 102), // inside
      bar(103.5, 104, 101, 101.5), // inside
      ...pos,
    ]
    expect(detectPatterns(bars, 4, ATR).find((m) => m.id === 'P-01')?.engulfedCount).toBe(3)
  })
})

describe('P-02 bearish engulfing', () => {
  // bar 1 bull 100→105; bar 2 bear 104.7→99: O2 ≥ C1 − ε (104.7 ≥ 104.5), C2 < O1, body2 5.7
  const pos = [bar(100, 106, 99, 105), bar(104.7, 106.5, 98.5, 99)]

  it('matches the doc definition', () => {
    expect(ids(pos)).toContain('P-02')
    expect(isBearishEngulfing(pos, 1, ATR)).toBe(true)
  })

  it('near miss: O2 just below C1 − ε (104.4 < 104.5)', () => {
    expect(isBearishEngulfing([pos[0], bar(104.4, 106.5, 98.5, 99)], 1, ATR)).toBe(false)
  })
})

describe('P-03 doji', () => {
  it('body ≤ 0.1·range and range ≥ 0.3·ATR', () => {
    // range 4 ≥ 3, body 0.2 ≤ 0.4
    expect(ids([bar(100, 103, 99, 100.2)])).toContain('P-03')
    expect(isDoji([bar(100, 103, 99, 100.2)], 0, ATR)).toBe(true)
  })

  it('near miss: body 0.5 > 0.1·range (0.4)', () => {
    expect(isDoji([bar(100, 103, 99, 100.5)], 0, ATR)).toBe(false)
  })

  it('near miss: range 2.8 < 0.3·ATR', () => {
    expect(isDoji([bar(100, 102, 99.2, 100.1)], 0, ATR)).toBe(false)
  })
})

describe('P-04 dragonfly doji', () => {
  // range 10.5, body 0.4 ≤ 1.05, upper 0.1 ≤ 1.05
  const pos = [bar(100, 100.5, 90, 100.4)]

  it('matches, and also reports the overlapping doji and bullish pin bar', () => {
    expect(isDragonflyDoji(pos, 0, ATR)).toBe(true)
    expect(ids(pos)).toEqual(['P-03', 'P-04', 'P-08'])
  })

  it('near miss: upper 1.2 > 0.1·range (1.16)', () => {
    expect(isDragonflyDoji([bar(100, 101.6, 90, 100.4)], 0, ATR)).toBe(false)
  })

  it('near miss: range 10.5 < 0.5·ATR when ATR = 21.2', () => {
    expect(isDragonflyDoji(pos, 0, 21.2)).toBe(false)
  })
})

describe('P-05 gravestone doji', () => {
  it('body ≤ 0.1·range and lower ≤ 0.1·range', () => {
    expect(isGravestoneDoji([bar(100, 110, 99.5, 99.6)], 0, ATR)).toBe(true)
    expect(ids([bar(100, 110, 99.5, 99.6)])).toEqual(['P-03', 'P-05', 'P-09'])
  })

  it('near miss: lower 1.2 > 0.1·range (1.16)', () => {
    expect(isGravestoneDoji([bar(100, 110, 98.4, 99.6)], 0, ATR)).toBe(false)
  })
})

describe('P-06 morning star', () => {
  // bar 1 bear 110→100 (body 10, mid 105); star 101→102.5 (body 1.5 ≤ 3, top < 105);
  // bar 3 bull 102.5→106 (> 105)
  const b1 = bar(110, 111, 99, 100)
  const b2 = bar(101, 103, 99.5, 102.5)
  const b3 = bar(102.5, 106.5, 102, 106)

  it('matches the doc definition (no gap required)', () => {
    expect(ids([b1, b2, b3])).toContain('P-06')
    expect(isMorningStar([b1, b2, b3], 2, ATR)).toBe(true)
  })

  it('near miss: bar 3 closes at 104.9, below bar 1 body mid', () => {
    expect(isMorningStar([b1, b2, bar(102.5, 106.5, 102, 104.9)], 2, ATR)).toBe(false)
  })

  it('near miss: star body 3.1 > 0.3·body1', () => {
    expect(isMorningStar([b1, bar(101, 104.5, 99.5, 104.1), b3], 2, ATR)).toBe(false)
  })

  it('near miss: star body top 105.1 reaches the upper half of bar 1', () => {
    expect(isMorningStar([b1, bar(103, 105.5, 102.5, 105.1), b3], 2, ATR)).toBe(false)
  })

  it('near miss: bar 1 body 5.9 < 0.6·ATR', () => {
    const small = bar(105.9, 106.5, 99.5, 100) // mid 102.95
    const smallStar = bar(100.5, 101.5, 99.8, 101.2) // body 0.7, top below 102.95
    expect(isMorningStar([small, smallStar, b3], 2, ATR)).toBe(false)
    expect(isMorningStar([small, smallStar, b3], 2, 9.8)).toBe(true) // 0.6·9.8 = 5.88
  })

  it('starRequireGap needs bar 3 to open above the star body', () => {
    expect(isMorningStar([b1, b2, b3], 2, ATR, { starRequireGap: true })).toBe(false)
    const gapped = bar(102.8, 106.5, 102.6, 106)
    expect(isMorningStar([b1, b2, gapped], 2, ATR, { starRequireGap: true })).toBe(true)
  })
})

describe('P-07 evening star', () => {
  // bar 1 bull 100→110 (mid 105); star 109→107.5 (bottom > 105); bar 3 bear 107.5→102
  // (C3 < 105, body3 5.5 ≥ 0.5·body1)
  const b1 = bar(100, 111, 99, 110)
  const b2 = bar(109, 109.5, 107, 107.5)
  const b3 = bar(107.5, 108, 101.5, 102)

  it('matches the doc definition', () => {
    expect(ids([b1, b2, b3])).toContain('P-07')
    expect(isEveningStar([b1, b2, b3], 2, ATR)).toBe(true)
  })

  it('near miss: body3 4.9 < 0.5·body1', () => {
    expect(isEveningStar([b1, b2, bar(107.5, 108, 102, 102.6)], 2, ATR)).toBe(false)
  })

  it('near miss: bar 3 closes at 105.2, above bar 1 body mid', () => {
    expect(isEveningStar([b1, b2, bar(110.5, 111, 104.9, 105.2)], 2, ATR)).toBe(false)
  })

  it('the body3 rule is P-07 only: the mirrored near miss is a P-06', () => {
    const nearMiss = [b1, b2, bar(107.5, 108, 102, 102.6)]
    expect(isMorningStar(nearMiss.map(mirror), 2, ATR)).toBe(true)
  })
})

describe('P-08 bullish pin bar', () => {
  // range 10, lower 7 (≥ 6, ≥ 2·1.5), upper 1.5 ≤ 2, body 1.5 ≤ 3.3
  const pos = [bar(97, 100, 90, 98.5)]

  it('matches the doc definition with quality = tail/range + 0.1 bull bonus', () => {
    expect(isBullishPinBar(pos, 0, ATR)).toBe(true)
    const m = detectPatterns(pos, 0, ATR).find((x) => x.id === 'P-08')
    expect(m?.quality).toBeCloseTo(0.8, 12)
    const bearBody = detectPatterns([bar(98.5, 100, 90, 97)], 0, ATR).find((x) => x.id === 'P-08')
    expect(bearBody?.quality).toBeCloseTo(0.7, 12)
  })

  it('near miss: lower 5.9 < 0.6·range', () => {
    expect(isBullishPinBar([bar(95.9, 100, 90, 98.5)], 0, ATR)).toBe(false)
  })

  it('near miss: upper 2.1 > 0.2·range', () => {
    expect(isBullishPinBar([bar(97, 100, 90, 97.9)], 0, ATR)).toBe(false)
  })

  it('near miss: lower 6.2 < 2·body (6.4), the book rule; pinTailBodyMult 1.9 accepts it', () => {
    const c = [bar(96.2, 100, 90, 99.4)]
    expect(isBullishPinBar(c, 0, ATR)).toBe(false)
    expect(isBullishPinBar(c, 0, ATR, { pinTailBodyMult: 1.9 })).toBe(true)
  })

  it('near miss: body 99.5 > 0.33·range (99) with every other rule passing', () => {
    // range 300, lower 199.5 ≥ 2·99.5, upper 1
    expect(isBullishPinBar([bar(1199.5, 1300, 1000, 1299)], 0, 100)).toBe(false)
    expect(isBullishPinBar([bar(1199, 1300, 1000, 1298)], 0, 100)).toBe(true)
  })

  it('near miss: range 10 < 0.5·ATR when ATR = 20.5 (noise floor)', () => {
    expect(isBullishPinBar(pos, 0, 20.5)).toBe(false)
  })
})

describe('P-09 bearish pin bar', () => {
  it('matches the mirror of P-08 with the bear bonus', () => {
    const pos = [bar(103, 110, 100, 101.5)]
    expect(isBearishPinBar(pos, 0, ATR)).toBe(true)
    expect(detectPatterns(pos, 0, ATR).find((x) => x.id === 'P-09')?.quality).toBeCloseTo(0.8, 12)
  })

  it('near miss: upper 5.9 < 0.6·range', () => {
    expect(isBearishPinBar([bar(104.1, 110, 100, 101.5)], 0, ATR)).toBe(false)
  })
})

describe('P-10 bullish harami', () => {
  // mother bear 110→100 (body 10 ≥ 6); baby 103→105.5 (body 2.5 ≤ 5) inside [100, 110]
  const mother = bar(110, 111, 99, 100)
  const pos = [mother, bar(103, 106, 102, 105.5)]

  it('matches (and is also an inside bar)', () => {
    expect(isBullishHarami(pos, 1, ATR)).toBe(true)
    expect(ids(pos)).toEqual(['P-10', 'P-12'])
  })

  it('near miss: baby body 5.1 > 0.5·body1', () => {
    expect(isBullishHarami([mother, bar(102, 107.5, 101.5, 107.1)], 1, ATR)).toBe(false)
  })

  it('near miss: mother body 5.9 < 0.6·ATR', () => {
    expect(
      isBullishHarami([bar(105.9, 106.5, 99.5, 100), bar(101, 103.5, 100.5, 103)], 1, ATR),
    ).toBe(false)
  })

  it('near miss: baby body bottom 99.9 below the mother close (p. 41 inside rule)', () => {
    expect(isBullishHarami([mother, bar(99.9, 102.5, 99.5, 102)], 1, ATR)).toBe(false)
  })
})

describe('P-11 bearish harami', () => {
  const mother = bar(100, 111, 99, 110)

  it('matches the mirror of P-10', () => {
    expect(isBearishHarami([mother, bar(107, 108, 104, 104.5)], 1, ATR)).toBe(true)
  })

  it('near miss: baby body 5.1 > 0.5·body1', () => {
    expect(isBearishHarami([mother, bar(107, 108, 101.5, 101.9)], 1, ATR)).toBe(false)
  })
})

describe('P-12 inside bar', () => {
  const mother = bar(101, 110, 100, 109) // range 10 ≥ 0.8·ATR

  it('matches range containment with a big enough mother', () => {
    expect(isInsideBar([mother, bar(105, 108, 102, 104)], 1, ATR)).toBe(true)
    // Body 109.5→103 sticks out of the mother body, so this one is not also a harami.
    expect(detectPatterns([mother, bar(109.5, 109.8, 102, 103)], 1, ATR)).toEqual([
      { id: 'P-12', name: 'Inside bar', direction: 'neutral', bars: 2 },
    ])
  })

  it('near miss: mother range 7.9 < 0.8·ATR', () => {
    expect(isInsideBar([bar(101, 107.9, 100, 107), bar(105, 106, 101, 104)], 1, ATR)).toBe(false)
  })

  it('near miss: H2 110.1 above the mother high', () => {
    expect(isInsideBar([mother, bar(105, 110.1, 102, 104)], 1, ATR)).toBe(false)
  })

  it('one equal extreme is fine, both equal is not', () => {
    expect(isInsideBar([mother, bar(105, 110, 102, 104)], 1, ATR)).toBe(true)
    expect(isInsideBar([mother, bar(105, 110, 100, 104)], 1, ATR)).toBe(false)
  })

  it('a zero-range bar never takes part in a pattern', () => {
    expect(isInsideBar([mother, bar(105, 105, 105, 105)], 1, ATR)).toBe(false)
    expect(detectPatterns([bar(5, 5, 5, 5)], 0, ATR)).toEqual([])
  })
})

describe('P-13 tweezer bottom', () => {
  // bar 1 bear 106→100 (body 6); bar 2 bull, C2 105.5 ≥ O1 − 0.6; |L1 − L2| = 0.5 ≤ 1
  const b1 = bar(106, 106.5, 98, 100)
  const pos = [b1, bar(100.2, 106, 98.5, 105.5)]

  it('matches the doc definition', () => {
    expect(isTweezerBottom(pos, 1, ATR)).toBe(true)
    expect(ids(pos)).toContain('P-13')
  })

  it('near miss: lows 1.1 apart > 0.1·ATR; tweezerMatchExtremes = false accepts it', () => {
    const c = [b1, bar(100.2, 106, 96.9, 105.5)]
    expect(isTweezerBottom(c, 1, ATR)).toBe(false)
    expect(isTweezerBottom(c, 1, ATR, { tweezerMatchExtremes: false })).toBe(true)
  })

  it('near miss: C2 105.3 < O1 − 0.1·body1 (105.4)', () => {
    expect(isTweezerBottom([b1, bar(100.2, 106, 98.5, 105.3)], 1, ATR)).toBe(false)
  })

  it('near miss: body1 4.9 < 0.5·ATR', () => {
    expect(
      isTweezerBottom([bar(104.9, 105.5, 98, 100), bar(100.2, 105.5, 98.5, 104.8)], 1, ATR),
    ).toBe(false)
  })
})

describe('P-14 tweezer top', () => {
  const b1 = bar(100, 108, 99.5, 106)

  it('is bearish and matches the mirror of P-13', () => {
    const pos = [b1, bar(105.8, 107.5, 100, 100.5)]
    expect(isTweezerTop(pos, 1, ATR)).toBe(true)
    expect(detectPatterns(pos, 1, ATR).find((m) => m.id === 'P-14')?.direction).toBe('bearish')
  })

  it('near miss: highs 1.1 apart > 0.1·ATR', () => {
    expect(isTweezerTop([b1, bar(105.8, 109.1, 100, 100.5)], 1, ATR)).toBe(false)
  })
})

describe('P-15 bullish inside-bar false breakout', () => {
  // mother 100–110, inside 103–108, break bar dips to 99.5 and closes 104 back inside
  const mother = bar(101, 110, 100, 109)
  const inside = bar(106, 108, 103, 105)
  const pos = [mother, inside, bar(105, 106, 99.5, 104)]

  it('matches the doc definition', () => {
    expect(isBullishInsideBarFalseBreakout(pos, 2, ATR)).toBe(true)
    expect(ids(pos)).toContain('P-15')
  })

  it('near miss: L3 = L1 is no break of the mother; ibfbBreakRef inside accepts it', () => {
    const c = [mother, inside, bar(105, 106, 100, 104)]
    expect(isBullishInsideBarFalseBreakout(c, 2, ATR)).toBe(false)
    expect(isBullishInsideBarFalseBreakout(c, 2, ATR, { ibfbBreakRef: 'inside' })).toBe(true)
  })

  it('near miss: closes at 99.8, outside the mother range', () => {
    expect(isBullishInsideBarFalseBreakout([mother, inside, bar(105, 106, 99, 99.8)], 2, ATR)).toBe(
      false,
    )
  })

  it('near miss: the break bar also takes out the mother high', () => {
    expect(
      isBullishInsideBarFalseBreakout([mother, inside, bar(105, 110.5, 99.5, 104)], 2, ATR),
    ).toBe(false)
  })

  it('near miss: bars 1–2 are not a P-12', () => {
    expect(
      isBullishInsideBarFalseBreakout(
        [mother, bar(106, 110.2, 103, 105), bar(105, 106, 99.5, 104)],
        2,
        ATR,
      ),
    ).toBe(false)
  })

  it('ibfbCloseZone insideRange and ibfbRequireColor options', () => {
    const lowClose = [mother, inside, bar(105, 106, 99.5, 102.5)]
    expect(isBullishInsideBarFalseBreakout(lowClose, 2, ATR)).toBe(true)
    expect(
      isBullishInsideBarFalseBreakout(lowClose, 2, ATR, { ibfbCloseZone: 'insideRange' }),
    ).toBe(false)
    expect(isBullishInsideBarFalseBreakout(pos, 2, ATR, { ibfbRequireColor: true })).toBe(false)
    const bullBreak = [mother, inside, bar(103, 106, 99.5, 105)]
    expect(isBullishInsideBarFalseBreakout(bullBreak, 2, ATR, { ibfbRequireColor: true })).toBe(
      true,
    )
  })
})

describe('P-16 bearish inside-bar false breakout', () => {
  const mother = bar(109, 110, 100, 101)
  const inside = bar(104, 107, 102, 105)

  it('matches the mirror of P-15', () => {
    expect(
      isBearishInsideBarFalseBreakout([mother, inside, bar(105, 110.5, 104, 106)], 2, ATR),
    ).toBe(true)
  })

  it('near miss: a close exactly at H1 is not back inside (C3 < H1)', () => {
    expect(
      isBearishInsideBarFalseBreakout([mother, inside, bar(105, 110.5, 104, 110)], 2, ATR),
    ).toBe(false)
  })

  it('near miss: the break bar also takes out the mother low', () => {
    expect(
      isBearishInsideBarFalseBreakout([mother, inside, bar(105, 110.5, 99.9, 106)], 2, ATR),
    ).toBe(false)
  })
})

describe('detectPatterns', () => {
  it('returns [] without a usable ATR or for an out-of-range index', () => {
    const pin = [bar(97, 100, 90, 98.5)]
    expect(detectPatterns(pin, 0)).toEqual([]) // ATR(14) still warming up
    expect(detectPatterns(pin, 0, NaN)).toEqual([])
    expect(detectPatterns(pin, 0, 0)).toEqual([])
    expect(detectPatterns(pin, 1, ATR)).toEqual([])
    expect(detectPatterns(pin, -1, ATR)).toEqual([])
    expect(isBullishPinBar(pin, 0)).toBe(false)
  })

  it('computes ATR(14) from candles[0..index] when none is passed', () => {
    const candles = randomCandles(400)
    const atr = atrSeries(candles)
    for (let i = 0; i < candles.length; i += 13) {
      expect(detectPatterns(candles, i)).toEqual(detectPatterns(candles, i, atr[i]))
    }
  })

  it('every id has metadata', () => {
    expect(CANDLE_PATTERN_IDS).toHaveLength(16)
    expect(CANDLE_PATTERN_IDS[0]).toBe('P-01')
    expect(CANDLE_PATTERN_IDS[15]).toBe('P-16')
    for (const id of CANDLE_PATTERN_IDS)
      expect(CANDLE_PATTERN_INFO[id].name.length).toBeGreaterThan(0)
  })
})

describe('patternSeries', () => {
  const candles = randomCandles(2000)
  const atr = atrSeries(candles)
  const series = patternSeries(candles)

  it('equals detectPatterns at every bar', () => {
    expect(series).toHaveLength(candles.length)
    for (let i = 0; i < candles.length; i++) {
      expect(series[i]).toEqual(detectPatterns(candles, i, atr[i]))
    }
  })

  it('finds a variety of patterns on random data', () => {
    const found = new Set(series.flat().map((m) => m.id))
    expect(found.size).toBeGreaterThanOrEqual(10)
  })

  it('is causal: a prefix gives identical results for its bars', () => {
    for (const t of [0, 12, 13, 14, 15, 100, 777, 1500, 1999]) {
      expect(patternSeries(candles.slice(0, t + 1))).toEqual(series.slice(0, t + 1))
    }
  })

  it('options flow through', () => {
    const loose = patternSeries(candles, atr, { engRequireOpposite: false, engMinBodyAtr: 0.3 })
    const count = (s: typeof series) => s.flat().filter((m) => m.id === 'P-01').length
    expect(count(loose)).toBeGreaterThan(count(series))
  })

  it('mirror symmetry: negated prices swap each bullish/bearish pair exactly (stars excepted)', () => {
    const swap: Record<CandlePatternId, CandlePatternId> = {
      'P-01': 'P-02',
      'P-02': 'P-01',
      'P-03': 'P-03',
      'P-04': 'P-05',
      'P-05': 'P-04',
      'P-06': 'P-07',
      'P-07': 'P-06',
      'P-08': 'P-09',
      'P-09': 'P-08',
      'P-10': 'P-11',
      'P-11': 'P-10',
      'P-12': 'P-12',
      'P-13': 'P-14',
      'P-14': 'P-13',
      'P-15': 'P-16',
      'P-16': 'P-15',
    }
    const notStar = (id: CandlePatternId) => id !== 'P-06' && id !== 'P-07'
    const mirrored = patternSeries(candles.map(mirror))
    let compared = 0
    for (let i = 0; i < candles.length; i++) {
      const expected = series[i]
        .filter((m) => notStar(m.id))
        .map((m) => ({ id: swap[m.id], quality: m.quality, engulfedCount: m.engulfedCount }))
        .sort((a, b) => a.id.localeCompare(b.id))
      const actual = mirrored[i]
        .filter((m) => notStar(m.id))
        .map((m) => ({ id: m.id, quality: m.quality, engulfedCount: m.engulfedCount }))
      expect(actual).toEqual(expected)
      compared += expected.length
    }
    expect(compared).toBeGreaterThan(100)
  })
})
