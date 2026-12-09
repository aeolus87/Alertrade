/**
 * Entry gating by universe membership, without touching the engine: `withUniverse` wraps a
 * strategy so `onBar` returns null unless the symbol is a member at the signal bar's close
 * (openTime + interval, which is also when the resulting order can first fill). `manage` and
 * everything else pass through unchanged, so open positions are always managed and exited, and
 * id / name / params (hence paramHash and the REGISTER trial count) stay the strategy's own.
 */
import { INTERVAL_MS, type Strategy, type StrategyContext } from '../types.js'
import type { UniverseDocument } from './build.js'

/** key → [start, end) membership intervals, sorted and merged. Plain data (worker-safe). */
export type MembershipIntervals = Record<string, Array<[number, number]>>

export function membershipIntervals(doc: Pick<UniverseDocument, 'quarters'>): MembershipIntervals {
  const out: MembershipIntervals = {}
  const quarters = doc.quarters.slice().sort((a, b) => a.startMs - b.startMs)
  for (const q of quarters) {
    for (const m of q.members) {
      const list = (out[m.key] ??= [])
      const last = list[list.length - 1]
      if (last && last[1] === q.startMs) last[1] = q.endMs
      else list.push([q.startMs, q.endMs])
    }
  }
  return out
}

export interface Membership {
  isMember(key: string, time: number): boolean
}

export class MembershipIndex implements Membership {
  constructor(readonly intervals: MembershipIntervals) {}

  static fromDocument(doc: Pick<UniverseDocument, 'quarters'>): MembershipIndex {
    return new MembershipIndex(membershipIntervals(doc))
  }

  isMember(key: string, time: number): boolean {
    const list = this.intervals[key]
    if (list === undefined) return false
    for (const [a, b] of list) {
      if (time < a) return false
      if (time < b) return true
    }
    return false
  }

  /** Keys that are members at some time in [start, end). */
  keysInWindow(start: number, end: number): string[] {
    return Object.keys(this.intervals)
      .filter((k) => this.intervals[k].some(([a, b]) => a < end && b > start))
      .sort()
  }
}

export interface UniverseGateOptions {
  /** Map the run's symbol to the universe key (cross-feed: BTCUSD on Coinbase → BTCUSDT). */
  keyOf?: (symbol: string) => string
}

/**
 * `strategy` with new entries allowed only while `ctx.symbol` is a universe member. Both `onBar`
 * and `manage` also see `ctx.members()` narrowed to the members at the bar's close, so a ranking
 * compares only against coins that were in the universe at that time (point-in-time).
 */
export function withUniverse(
  strategy: Strategy,
  membership: Membership,
  options: UniverseGateOptions = {},
): Strategy {
  const keyOf = options.keyOf ?? ((s: string) => s)
  const gated = (ctx: StrategyContext): StrategyContext => {
    const close = ctx.candles[ctx.index].openTime + INTERVAL_MS[ctx.interval]
    const members = (): readonly string[] =>
      ctx.members().filter((s) => membership.isMember(keyOf(s), close))
    // Inherit every other property (getters run against the engine's closures, not `this`).
    return Object.create(ctx, { members: { value: members } }) as StrategyContext
  }
  const wrapped: Strategy = {
    ...strategy,
    onBar(ctx) {
      const close = ctx.candles[ctx.index].openTime + INTERVAL_MS[ctx.interval]
      if (!membership.isMember(keyOf(ctx.symbol), close)) return null
      return strategy.onBar(gated(ctx))
    },
  }
  const manage = strategy.manage
  if (manage !== undefined) wrapped.manage = (ctx) => manage.call(strategy, gated(ctx))
  return wrapped
}
