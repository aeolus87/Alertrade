/**
 * Truncation parity for the shared helpers of the F1/F5/F6/F7 family strategies: every value a
 * helper returns for bar t must be the same whether it is computed on the full series or on the
 * series cut to t + 1 bars (swings recomputed on the cut series). Synthetic data with regime
 * changes, long wicks and random volume.
 */
import { atrSeries, swingsWithConfirmation, type Candle } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import { syntheticCandles } from '../test-utils.js'
import { insideBarAt, rejectionAt } from './cb-triggers.js'
import { tightBox, volumeBase } from './compression.js'
import { fibBandAt } from './fib.js'
import type { Frame } from './frame.js'
import { findFreshZones, type FreshZone, type FreshZoneOptions } from './fresh-zones.js'
import { pivotZones } from './pivot-zones.js'
import { stopEntryLive } from './rolling-order.js'
import { trendlineAt } from './trendline.js'
import { vmaOf } from './volume.js'

const FULL = syntheticCandles('4h', 2_500, 7_331)
const SAMPLES = Array.from({ length: 60 }, (_, k) => 320 + k * 36)

function frameOf(candles: Candle[]): Frame {
  const memo = new Map<string, unknown>()
  return {
    candles,
    index: candles.length - 1,
    memo<T>(key: string, compute: () => T): T {
      if (!memo.has(key)) memo.set(key, compute())
      return memo.get(key) as T
    },
  }
}

/** Runs `probe` on the full series and on the series cut at each sample; results must match. */
function parity(probe: (candles: Candle[], frame: Frame, t: number) => unknown): number {
  const full = frameOf(FULL)
  let nonEmpty = 0
  for (const t of SAMPLES) {
    const cut = FULL.slice(0, t + 1)
    const a = probe(FULL, full, t)
    const b = probe(cut, frameOf(cut), t)
    expect(b, `bar ${t}`).toStrictEqual(a)
    if (a !== null && !(Array.isArray(a) && a.length === 0) && a !== false) nonEmpty++
  }
  return nonEmpty
}

const swingCache = new WeakMap<Candle[], ReturnType<typeof swingsWithConfirmation>>()
const swingsOf = (candles: Candle[]) => {
  let s = swingCache.get(candles)
  if (!s) {
    s = swingsWithConfirmation(candles, 5)
    swingCache.set(candles, s)
  }
  return s
}
const atrAt = (candles: Candle[], t: number) => atrSeries(candles, 14)[t]

describe('family helpers are point-in-time', () => {
  it('pivotZones', () => {
    const hits = parity((c, _f, t) =>
      pivotZones(swingsOf(c), t, atrAt(c, t), {
        lookback: 300,
        clusterAtr: 0.5,
        minSwings: 2,
        minWidthAtr: 0.25,
      }),
    )
    expect(hits).toBeGreaterThan(SAMPLES.length / 2)
  })

  it('fibBandAt and trendlineAt', () => {
    let fib = 0
    let line = 0
    parity((c, _f, t) => {
      const out = [true, false].map((long) => ({
        fib: fibBandAt(swingsOf(c), c, t, long, 0.5, 0.618),
        line: trendlineAt(swingsOf(c), c, t, long, 10, 0.25 * atrAt(c, t)),
      }))
      for (const o of out) {
        if (o.fib) fib++
        if (o.line) line++
      }
      return out
    })
    expect(fib).toBeGreaterThan(0)
    expect(line).toBeGreaterThan(0)
  })

  it('rejectionAt, insideBarAt and vmaOf', () => {
    const hits = parity((_c, f, t) => {
      const out: unknown[] = [vmaOf(f, 20)[t]]
      for (let k = t - 30; k <= t; k++) {
        out.push(
          rejectionAt(f, k, true, 'either'),
          rejectionAt(f, k, false, 'either'),
          insideBarAt(f, k),
        )
      }
      return out
    })
    expect(hits).toBe(SAMPLES.length)
  })

  it('tightBox and volumeBase', () => {
    let boxes = 0
    parity((c, f, t) => {
      const atr = atrAt(c, t)
      const out = [
        tightBox(c, atr, t, { bars: 10, heightAtr: 2.5, meanRangeAtr: 1 }),
        volumeBase(c, atr, vmaOf(f, 20), t, true, {
          minBars: 3,
          maxBars: 8,
          rangeAtr: 2.5,
          legBars: 3,
          legAtr: 1,
          legVolBars: 1,
        }),
        volumeBase(c, atr, vmaOf(f, 20), t, false, {
          minBars: 3,
          maxBars: 8,
          rangeAtr: 2.5,
          legBars: 3,
          legAtr: 1,
          legVolBars: 1,
        }),
      ]
      boxes += out.filter((b) => b !== null).length
      return out
    })
    expect(boxes).toBeGreaterThan(0)
  })

  it('stopEntryLive', () => {
    parity((c, _f, t) => {
      const s = t - 2
      const mid = (c[s].high + c[s].low) / 2
      return [
        stopEntryLive(c, s, t, true, c[s].high, c[s].low),
        stopEntryLive(c, s, t, false, c[s].low, c[s].high),
        stopEntryLive(c, s, t, true, mid + 1e9, mid - 1e9),
      ]
    })
  })

  it('findFreshZones: a zone is known once its departure bar closed; firstTouch only once it happened', () => {
    const o: FreshZoneOptions = {
      baseMaxBars: 3,
      baseBodyAtr: 0.5,
      departureBars: 3,
      departureAtr: 2,
      maxAgeBars: 300,
    }
    const fullZones = findFreshZones(FULL, atrSeries(FULL, 14), o)
    expect(fullZones.some((z) => z.side === 'demand')).toBe(true)
    expect(fullZones.some((z) => z.side === 'supply')).toBe(true)
    expect(fullZones.some((z) => z.firstTouch > 0)).toBe(true)
    for (const t of SAMPLES) {
      const cut = FULL.slice(0, t + 1)
      const expected: FreshZone[] = fullZones
        .filter((z) => z.departIndex <= t)
        .map((z) => ({ ...z, firstTouch: z.firstTouch <= t ? z.firstTouch : -1 }))
      expect(findFreshZones(cut, atrSeries(cut, 14), o), `bar ${t}`).toStrictEqual(expected)
    }
  })
})
