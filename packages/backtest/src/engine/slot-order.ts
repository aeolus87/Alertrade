/**
 * Slot order: the order in which the symbols' bars of ONE time step are fed to the Simulator.
 *
 * That order is the allocation rule for scarce capacity. Everything a symbol does inside its
 * `Simulator.onBar` call is visible to every symbol fed after it in the same step:
 *  - the entry fill at the bar's open is sized against the notional headroom left by positions
 *    that are open at that moment ('zero-size' when none is left);
 *  - intrabar stop/target exits, time-stop exits and manage() closes free a slot and headroom;
 *  - the new signal at the bar's close is checked against open positions + resting orders
 *    ('max-concurrent') and the daily loss breaker ('daily-loss-limit').
 * So whoever is fed first wins the last slot or the last headroom.
 *
 *  - 'symbol': code-unit symbol order, the engine's rule before 2026-12-08. The alphabetically first
 *    symbol always wins, which makes a symbol's name part of the strategy. Kept so results and
 *    paper-bot snapshots from before the change reproduce exactly.
 *  - 'random': symbols sorted by `slotKey(seed, openTime, symbol)`, ties by code-unit order. A new
 *    permutation every step; every symbol is equally likely to go first.
 *
 * The key is a pure function of the seed, the bar's own openTime and the symbol: no state, nothing
 * from the future, nothing from other symbols (the relative order of two symbols does not depend
 * on which others trade that step). BarFeed (batch backtests) and PaperBot (live) both order a
 * step with `orderBySlot`, and the Simulator rejects a step fed in any other order, so a backtest
 * and the paper bot always resolve contention identically.
 *
 * A risk config without `slotOrder` (written before the field existed) means 'symbol'.
 */
import { DEFAULT_RISK, type RiskConfig, type SlotOrder } from '../types.js'

/** Rule for configs written before RiskConfig.slotOrder existed. */
export const LEGACY_SLOT_ORDER: SlotOrder = 'symbol'

export interface SlotRule {
  order: SlotOrder
  seed: number
}

const MAX_SEED = 0xffffffff
const TWO_32 = 4_294_967_296

/** The rule a risk config asks for: missing slotOrder = 'symbol' (legacy), missing slotSeed = 1. */
export function resolveSlotRule(risk: Pick<RiskConfig, 'slotOrder' | 'slotSeed'>): SlotRule {
  return {
    order: risk.slotOrder ?? LEGACY_SLOT_ORDER,
    seed: risk.slotSeed ?? (DEFAULT_RISK.slotSeed as number),
  }
}

/** Throws on a slotOrder / slotSeed that is present but invalid (missing is fine). */
export function validateSlotFields(risk: Pick<RiskConfig, 'slotOrder' | 'slotSeed'>): void {
  const order: unknown = risk.slotOrder
  if (order !== undefined && order !== 'random' && order !== 'symbol') {
    throw new Error(
      `EngineConfig.risk.slotOrder must be 'random' or 'symbol' (got ${JSON.stringify(order)})`,
    )
  }
  const seed: unknown = risk.slotSeed
  if (
    seed !== undefined &&
    !(typeof seed === 'number' && Number.isInteger(seed) && seed >= 0 && seed <= MAX_SEED)
  ) {
    throw new Error(
      `EngineConfig.risk.slotSeed must be an integer in [0, ${MAX_SEED}] (got ${String(seed)})`,
    )
  }
}

/** murmur3 32-bit finalizer: full avalanche on a 32-bit word. */
function fmix32(x: number): number {
  let h = x >>> 0
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

/** FNV-1a over the UTF-16 code units of `s`. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/**
 * Pseudo-random sort key (unsigned 32-bit) of `symbol` in the step whose bars open at `openTime`.
 * Pure and platform-independent (32-bit integer arithmetic only).
 */
export function slotKey(seed: number, openTime: number, symbol: string): number {
  const hi = Math.floor(openTime / TWO_32)
  const lo = openTime - hi * TWO_32
  let h = fmix32((seed >>> 0) ^ 0x9e3779b9)
  h = fmix32(h ^ (lo >>> 0))
  h = fmix32(h ^ (hi >>> 0))
  return fmix32(h ^ fnv1a(symbol))
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** < 0 when `a` goes before `b` in the step at `openTime` under `rule` (never 0 for a ≠ b). */
export function compareSlots(rule: SlotRule, openTime: number, a: string, b: string): number {
  if (rule.order === 'symbol') return compareCodeUnits(a, b)
  const ka = slotKey(rule.seed, openTime, a)
  const kb = slotKey(rule.seed, openTime, b)
  return ka !== kb ? ka - kb : compareCodeUnits(a, b)
}

/** `items` (one per symbol, all with a bar at `openTime`) in the order the step must be fed. */
export function orderBySlot<T>(
  items: readonly T[],
  symbolOf: (item: T) => string,
  openTime: number,
  rule: SlotRule,
): T[] {
  if (rule.order === 'symbol') {
    return items.slice().sort((a, b) => compareCodeUnits(symbolOf(a), symbolOf(b)))
  }
  const keyed = items.map((item) => {
    const symbol = symbolOf(item)
    return { item, symbol, key: slotKey(rule.seed, openTime, symbol) }
  })
  keyed.sort((a, b) => (a.key !== b.key ? a.key - b.key : compareCodeUnits(a.symbol, b.symbol)))
  return keyed.map((k) => k.item)
}

/** Human-readable rule, e.g. "random (seed 1)" or "symbol order (legacy)". */
export function describeSlotRule(rule: SlotRule): string {
  return rule.order === 'random' ? `random (seed ${rule.seed})` : 'symbol order (legacy)'
}
