/**
 * Deterministic multi-symbol bar feed: merges every symbol's base candles by openTime and feeds
 * each timestamp to a Simulator in the config's slot order (slot-order.ts: pseudo-random per
 * step, or code-unit symbol order for legacy configs), with point-in-time HTF views.
 *
 * HTF rule: for a base bar with openTime T, the visible HTF bar is the last one whose
 * `openTime + INTERVAL_MS[htf] <= T + INTERVAL_MS[base]`, i.e. it had closed by the base bar's
 * close. One forward-moving pointer per (symbol, HTF interval), advanced lazily when read.
 */
import {
  INTERVAL_MS,
  type Candle,
  type Interval,
  type SeriesView,
  type Strategy,
} from '../types.js'
import type { HtfProvider, Simulator } from './simulator.js'
import { orderBySlot } from './slot-order.js'

export interface BarFeedOptions {
  strategy: Strategy
  /** Base-interval candles per symbol, ascending by openTime. */
  data: Readonly<Record<string, readonly Candle[]>>
  /** Candles for every interval in `strategy.htfIntervals`, per symbol. */
  htfData?: Readonly<Record<string, Readonly<Partial<Record<Interval, readonly Candle[]>>>>>
  /** Bars with openTime >= end are not fed. */
  end?: number
}

interface HtfCursor {
  candles: readonly Candle[]
  ms: number
  index: number
}

export class BarFeed {
  /** Symbols, code-unit sorted (each step is fed in slot order, see `step`). */
  readonly symbols: readonly string[]
  readonly interval: Interval

  private readonly series: Array<readonly Candle[]>
  private readonly next: number[]
  private readonly limit: number[]
  private readonly closeLimit: number[]
  private readonly providers: HtfProvider[]
  private readonly baseMs: number

  constructor(options: BarFeedOptions) {
    const { strategy, data, htfData, end } = options
    if (end !== undefined && !Number.isFinite(end)) throw new Error(`BarFeed: invalid end ${end}`)
    const symbols = Object.keys(data).sort()
    if (symbols.length === 0) throw new Error('BarFeed: no symbols in data')
    this.symbols = symbols
    this.interval = strategy.interval
    this.baseMs = INTERVAL_MS[strategy.interval]
    if (this.baseMs === undefined)
      throw new Error(`BarFeed: unknown interval '${strategy.interval}'`)
    this.series = []
    this.next = []
    this.limit = []
    this.closeLimit = []
    this.providers = []

    for (let k = 0; k < symbols.length; k++) {
      const symbol = symbols[k]
      const candles = data[symbol]
      assertAscending(candles, `${symbol} ${strategy.interval}`)
      this.series.push(candles)
      this.next.push(0)
      this.limit.push(end === undefined ? candles.length : lowerBound(candles, end))
      this.closeLimit.push(Number.NEGATIVE_INFINITY)

      const cursors = new Map<Interval, HtfCursor>()
      for (const interval of strategy.htfIntervals ?? []) {
        const htf = htfData?.[symbol]?.[interval]
        if (htf === undefined || htf.length === 0) {
          throw new Error(
            `BarFeed: strategy ${strategy.id} declares htf interval '${interval}' but no ${interval} candles were supplied for ${symbol} (htfData.${symbol}.${interval})`,
          )
        }
        assertAscending(htf, `${symbol} ${interval}`)
        cursors.set(interval, { candles: htf, ms: INTERVAL_MS[interval], index: -1 })
      }
      const closeLimit = this.closeLimit
      this.providers.push((interval: Interval): SeriesView => {
        const cursor = cursors.get(interval)
        if (cursor === undefined) {
          throw new Error(`BarFeed: no ${interval} candles were supplied for ${symbol}`)
        }
        const until = closeLimit[k]
        const htf = cursor.candles
        let i = cursor.index
        while (i + 1 < htf.length && htf[i + 1].openTime + cursor.ms <= until) i++
        cursor.index = i
        return { candles: htf, index: i }
      })
    }
  }

  get done(): boolean {
    for (let k = 0; k < this.series.length; k++) if (this.next[k] < this.limit[k]) return false
    return true
  }

  /** openTime of the next timestamp to be fed, or null when done. */
  peekTime(): number | null {
    let t = Number.POSITIVE_INFINITY
    for (let k = 0; k < this.series.length; k++) {
      if (this.next[k] < this.limit[k]) {
        const openTime = this.series[k][this.next[k]].openTime
        if (openTime < t) t = openTime
      }
    }
    return t === Number.POSITIVE_INFINITY ? null : t
  }

  /**
   * Feed every symbol's bar at the next timestamp into `sim`, in the slot order of `sim`'s risk
   * config (`orderBySlot`: who is fed first wins contended slots and notional); returns that
   * openTime.
   */
  step(sim: Simulator): number {
    const t = this.peekTime()
    if (t === null) throw new Error('BarFeed.step: no bars left')
    const closeTime = t + this.baseMs
    const due: number[] = []
    for (let k = 0; k < this.series.length; k++) {
      const i = this.next[k]
      if (i < this.limit[k] && this.series[k][i].openTime === t) due.push(k)
    }
    for (const k of orderBySlot(due, (j) => this.symbols[j], t, sim.slotRule)) {
      const i = this.next[k]
      this.next[k] = i + 1
      this.closeLimit[k] = closeTime
      sim.onBar(this.symbols[k], { candles: this.series[k], index: i }, this.providers[k])
    }
    return t
  }
}

/** First index whose openTime >= t (candles ascending). */
export function lowerBound(candles: readonly Candle[], t: number): number {
  let lo = 0
  let hi = candles.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (candles[mid].openTime < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

function assertAscending(candles: readonly Candle[], label: string): void {
  for (let i = 1; i < candles.length; i++) {
    if (!(candles[i].openTime > candles[i - 1].openTime)) {
      throw new Error(
        `BarFeed: ${label} candles must be strictly ascending by openTime (index ${i}: ${candles[i].openTime} after ${candles[i - 1].openTime})`,
      )
    }
  }
}
