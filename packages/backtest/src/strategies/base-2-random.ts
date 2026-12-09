/**
 * BASE-2 — Random entry (placebo). docs/research/STRATEGY-CATALOG.md, Wave 0; BACKTEST-PLAN §3
 * stage 3 and §4.
 *
 * On each flat bar, enter with probability `probability`; the side is a second coin flip unless
 * `longOnly`. Stop `atrStop × ATR(atrPeriod)` from the signal close, target `rr` times that
 * distance, time stop `timeStopBars`. Market entry at the next open.
 *
 * The coin flips are a hash of (seed, symbol, bar openTime): stateless and deterministic, so a
 * snapshot/restore or a live replay makes exactly the same decisions. Never Math.random.
 */
import type { Interval } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import { atrOf, baseFrame, finite } from './lib/frame.js'
import { hashUniform } from './lib/hash.js'
import { bool, int, num } from './lib/params.js'

export interface RandomEntryOptions {
  /** Base interval (default '1d'). The validation module builds one per strategy interval. */
  interval?: Interval
  /** Strategy id (default 'BASE-2'). */
  id?: string
}

export function createRandomEntry(options: RandomEntryOptions = {}): DocumentedStrategy {
  const id = options.id ?? 'BASE-2'
  const interval = options.interval ?? '1d'
  return {
    id,
    name: `Random entry placebo (${interval})`,
    family: 'baseline',
    source: 'STRATEGY-CATALOG.md#wave-0--baselines-and-engine-checks-build-first',
    interval,
    warmupBars: 20,
    sides: ['long', 'short'],
    defaultParams: {
      seed: 1,
      probability: 0.05,
      atrPeriod: 14,
      atrStop: 2,
      rr: 2,
      timeStopBars: 20,
      longOnly: false,
    },
    description:
      'Placebo: enters at random (a hash of seed, symbol and bar time decides), with an ATR stop, ' +
      'a fixed-R target and a time stop. Any real strategy must beat the distribution of these runs.',
    paramDocs: {
      seed: { description: 'Seed mixed into the per-bar hash; vary it for placebo distributions.' },
      probability: { description: 'Chance of an entry on each flat bar (0–1).', interpretation: true },
      atrPeriod: { description: 'ATR period for the stop distance.', interpretation: true },
      atrStop: { description: 'Stop distance in ATRs from the signal close.', interpretation: true },
      rr: { description: 'Target distance as a multiple of the stop distance.', interpretation: true },
      timeStopBars: { description: 'Exit at the close of this bar count if still open.', interpretation: true },
      longOnly: { description: 'true = long entries only; false = side is a second coin flip.' },
    },
    notes: [
      'Placebo for validation: match probability / atrStop / rr / timeStopBars to the strategy under test.',
    ],
    onBar(ctx) {
      const p = ctx.params
      const seed = num(p, 'seed', id)
      const probability = num(p, 'probability', id)
      const atrStop = num(p, 'atrStop', id)
      const rr = num(p, 'rr', id)
      const timeStopBars = int(p, 'timeStopBars', id)
      const longOnly = bool(p, 'longOnly', id)
      const i = ctx.index
      const bar = ctx.candles[i]
      if (hashUniform(seed, ctx.symbol, bar.openTime, 'entry') >= probability) return null
      const atr = atrOf(baseFrame(ctx), int(p, 'atrPeriod', id))[i]
      if (!finite(atr) || atr <= 0) return null
      const long = longOnly || hashUniform(seed, ctx.symbol, bar.openTime, 'side') < 0.5
      const d = long ? 1 : -1
      const dist = atrStop * atr
      return {
        side: long ? 'long' : 'short',
        entry: 'market',
        stop: bar.close - d * dist,
        target: bar.close + d * rr * dist,
        timeStopBars,
        tag: 'random',
      }
    },
  }
}

export const base2RandomEntry = createRandomEntry()
