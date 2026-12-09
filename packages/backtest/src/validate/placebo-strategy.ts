/**
 * The placebo strategy: BASE-2 random entry (`createRandomEntry`, stateless and hash-seeded),
 * wrapped so its side mix and target can match the strategy under test.
 *
 * BASE-2 decides WHEN to enter (probability per flat bar), the stop distance (atrStop × ATR from
 * the signal close), the target (rr × that distance) and the time stop. It runs long-only here;
 * the wrapper then picks the side with its own hash of (seed, symbol, bar time) — long with
 * probability `longShare` — mirroring stop and target around the signal close for shorts, and
 * drops the target when the strategy itself trades without one.
 */
import { createRandomEntry } from '../strategies/base-2-random.js'
import { hashUniform } from '../strategies/lib/hash.js'
import type { Interval, Params, Side, Signal, Strategy } from '../types.js'

export interface PlaceboShape {
  atrPeriod: number
  atrStop: number
  /** Target in R; null = no target (exit by stop or time stop only). */
  rr: number | null
  timeStopBars: number
  /** 0..1: probability that an entry is long. */
  longShare: number
}

export const PLACEBO_ID = 'PLACEBO'

/** BASE-2 needs some rr even when the wrapper removes the target. */
const RR_WHEN_NO_TARGET = 1

export function placeboParams(shape: PlaceboShape, seed: number, probability: number): Params {
  return {
    seed,
    probability,
    atrPeriod: shape.atrPeriod,
    atrStop: shape.atrStop,
    rr: shape.rr ?? RR_WHEN_NO_TARGET,
    timeStopBars: shape.timeStopBars,
    longOnly: true,
  }
}

export function placeboStrategy(interval: Interval, shape: PlaceboShape): Strategy {
  const base = createRandomEntry({ interval, id: PLACEBO_ID })
  const sides: Side[] =
    shape.longShare >= 1 ? ['long'] : shape.longShare <= 0 ? ['short'] : ['long', 'short']
  return {
    id: PLACEBO_ID,
    name: `${base.name}, matched`,
    family: base.family,
    source: base.source,
    interval,
    warmupBars: base.warmupBars,
    defaultParams: base.defaultParams,
    sides,
    onBar(ctx) {
      const signal = base.onBar(ctx)
      if (signal === null) return null
      const close = ctx.candles[ctx.index].close
      const dist = close - signal.stop
      const long =
        shape.longShare >= 1
          ? true
          : shape.longShare <= 0
            ? false
            : hashUniform(
                ctx.params.seed as number,
                ctx.symbol,
                ctx.candles[ctx.index].openTime,
                'placebo-side',
              ) < shape.longShare
      const d = long ? 1 : -1
      const out: Signal = {
        side: long ? 'long' : 'short',
        entry: 'market',
        stop: close - d * dist,
        timeStopBars: signal.timeStopBars,
        tag: 'placebo',
      }
      if (shape.rr !== null) out.target = close + d * shape.rr * dist
      return out
    },
  }
}
