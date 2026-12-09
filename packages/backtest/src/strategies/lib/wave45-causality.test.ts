/**
 * Truncation parity for the helpers added with the wave 4-5 family strategies (F3, F4, F8, F9,
 * F10): each value for bar t must be the same on the full series and on the series cut to t + 1
 * bars (swings, ATR and weekly bars recomputed on the cut series).
 */
import { atrSeries, swingsWithConfirmation, type Candle } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import { INTERVAL_MS } from '../../types.js'
import { syntheticCandles } from '../test-utils.js'
import { atrOf, cbPatternsOf, swingsOf, type Frame } from './frame.js'
import { closeLocation, powerMove, strongRejection } from './pa-shapes.js'
import { pivotZones } from './pivot-zones.js'
import { CB_RANGE_DEFAULTS, rangeBoundsAt } from './range.js'
import { weeklyFrame } from './weekly.js'

const FULL = syntheticCandles('4h', 2_500, 7_331)
const SAMPLES = Array.from({ length: 60 }, (_, k) => 320 + k * 36)

function frameAt(candles: Candle[], index = candles.length - 1): Frame {
  const memo = new Map<string, unknown>()
  return {
    candles,
    index,
    memo<T>(key: string, compute: () => T): T {
      if (!memo.has(key)) memo.set(key, compute())
      return memo.get(key) as T
    },
  }
}

/** `probe` on the full series and on the series cut at each sample bar must agree. */
function parity(
  full: Candle[],
  samples: readonly number[],
  probe: (candles: Candle[], t: number) => unknown,
): number {
  let nonEmpty = 0
  for (const t of samples) {
    const a = probe(full, t)
    const b = probe(full.slice(0, t + 1), t)
    expect(b, `bar ${t}`).toStrictEqual(a)
    if (a !== null && a !== false && !(Array.isArray(a) && a.length === 0)) nonEmpty++
  }
  return nonEmpty
}

const swingCache = new WeakMap<Candle[], ReturnType<typeof swingsWithConfirmation>>()
const swings5 = (candles: Candle[]) => {
  let s = swingCache.get(candles)
  if (!s) {
    s = swingsWithConfirmation(candles, 5)
    swingCache.set(candles, s)
  }
  return s
}

describe('wave 4-5 helpers are point-in-time', () => {
  it('rangeBoundsAt', () => {
    const everyBar = Array.from({ length: 2_000 }, (_, k) => 400 + k)
    const hits = parity(FULL, everyBar, (c, t) =>
      rangeBoundsAt(c, swings5(c), t, atrSeries(c, 14)[t], CB_RANGE_DEFAULTS),
    )
    expect(hits).toBeGreaterThan(0)
  })

  it('closeLocation, strongRejection and powerMove', () => {
    parity(FULL, SAMPLES, (c, t) => {
      const atr = atrSeries(c, 20)[t]
      return [true, false].map((long) => ({
        clv: closeLocation(c[t], long),
        strong: strongRejection(c[t], atr, long, 1.5, 0.75),
        power: powerMove(c, t, atr, long),
      }))
    })
    // Both fire somewhere on this series, so the checks above are not vacuous.
    let anyStrong = false
    let anyPower = false
    const atr = atrSeries(FULL, 20)
    for (let t = 30; t < FULL.length; t++) {
      anyStrong ||= strongRejection(FULL[t], atr[t], true, 1.5, 0.75)
      anyPower ||= powerMove(FULL, t, atr[t], true)
    }
    expect(anyStrong && anyPower).toBe(true)
  })

  describe('weeklyFrame', () => {
    const DAILY = syntheticCandles('1d', 1_500, 4_242)
    const DAY = INTERVAL_MS['1d']
    const WEEK = INTERVAL_MS['1w']

    it('shows only weeks that have closed by the daily close', () => {
      // SYNTH_T0 is a Monday: bar 6 is the first Sunday, which closes the first week.
      expect(weeklyFrame(frameAt(DAILY, 5)).index).toBe(-1)
      const w = weeklyFrame(frameAt(DAILY, 6))
      expect(w.index).toBe(0)
      expect(w.candles[0].openTime).toBe(DAILY[0].openTime)
      expect(w.candles[0].high).toBe(Math.max(...DAILY.slice(0, 7).map((c) => c.high)))
      expect(w.candles[0].close).toBe(DAILY[6].close)
      expect(weeklyFrame(frameAt(DAILY, 13)).index).toBe(1)
      for (const t of [6, 100, 777, 1_499]) {
        const v = weeklyFrame(frameAt(DAILY, t))
        expect(v.candles[v.index].openTime + WEEK).toBeLessThanOrEqual(DAILY[t].openTime + DAY)
        const next = v.candles[v.index + 1]
        if (next) expect(next.openTime + WEEK).toBeGreaterThan(DAILY[t].openTime + DAY)
      }
    })

    it('weekly bars, ATR, patterns and zones agree on full and cut daily series', () => {
      const samples = Array.from({ length: 70 }, (_, k) => 40 + k * 20)
      const hits = parity(DAILY, samples, (c, t) => {
        const w = weeklyFrame(frameAt(c, t))
        if (w.index < 0) return null
        const atr = atrOf(w, 14)[w.index]
        return {
          index: w.index,
          bars: w.candles.slice(0, w.index + 1),
          atr,
          patterns: cbPatternsOf(w)[w.index].map((m) => m.id),
          zones: pivotZones(swingsOf(w, 3), w.index, atr, {
            lookback: 104,
            clusterAtr: 0.5,
            minSwings: 2,
            minWidthAtr: 0.25,
          }),
        }
      })
      expect(hits).toBe(samples.length)
    })
  })
})
