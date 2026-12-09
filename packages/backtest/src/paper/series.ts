/**
 * Rolling candle window of one symbol/interval for the live bot.
 *
 *  - `window` holds only bars the simulator may see: base bars already fed (plus warm-up history),
 *    HTF bars that had closed by the close of the last base bar fed. It is append-only, trimmed at
 *    the front to `cap` bars after every append, so its content at each bar is a deterministic
 *    function of the bars seen (independent of when state was committed or restored).
 *  - `buffer` holds fetched closed bars not yet moved into the window (ascending, after the window).
 *  - `trimmed` keeps bars cut from the front since the last commit, so the window file written
 *    before state.json still contains the previously committed range (crash safety).
 */
import { INTERVAL_MS, type Candle, type Interval } from '../types.js'

export class LiveSeries {
  readonly ms: number
  window: Candle[]
  buffer: Candle[] = []
  private trimmed: Candle[] = []
  private dirty = false
  /** openTime of the HTF bar last reported missing (to report each missing bar once). */
  missingReported: number | null = null

  constructor(
    readonly symbol: string,
    readonly interval: Interval,
    window: Candle[],
    private readonly cap: number,
  ) {
    this.ms = INTERVAL_MS[interval]
    this.window = window.length > cap ? window.slice(window.length - cap) : window
  }

  get last(): Candle | undefined {
    return this.window[this.window.length - 1]
  }

  /** openTime of the newest bar known (buffer, else window), or null when empty. */
  get latestKnown(): number | null {
    const b = this.buffer[this.buffer.length - 1]
    if (b !== undefined) return b.openTime
    const w = this.last
    return w === undefined ? null : w.openTime
  }

  get changed(): boolean {
    return this.dirty
  }

  /** Queue fetched closed bars (ascending, unique); bars not newer than what's known are ignored. */
  addFetched(candles: readonly Candle[]): number {
    let added = 0
    for (const c of candles) {
      const known = this.latestKnown
      if (known !== null && c.openTime <= known) continue
      this.buffer.push(c)
      added++
    }
    return added
  }

  /** Put warm-up history straight into the window (no feeding). Must be older than the buffer. */
  seedHistory(candles: readonly Candle[]): void {
    for (const c of candles) {
      const last = this.last
      if (last !== undefined && c.openTime <= last.openTime) continue
      this.append(c)
    }
  }

  /** Append one bar to the window and trim the front to the cap. */
  append(bar: Candle): void {
    this.window.push(bar)
    this.dirty = true
    const excess = this.window.length - this.cap
    if (excess > 0) {
      for (const c of this.window.splice(0, excess)) this.trimmed.push(c)
    }
  }

  /** Rows for the window file: previously committed front bars + the current window. */
  fileRows(): Candle[] {
    return this.trimmed.length === 0 ? this.window : [...this.trimmed, ...this.window]
  }

  range(): { first: number | null; last: number | null; bars: number } {
    const first = this.window[0]
    const last = this.last
    return {
      first: first === undefined ? null : first.openTime,
      last: last === undefined ? null : last.openTime,
      bars: this.window.length,
    }
  }

  /** Called once state.json recording `range()` is on disk. */
  markCommitted(): void {
    this.trimmed = []
    this.dirty = false
  }
}

/** Ascending, de-duplicated (later wins), closed by `now`. */
export function normalizeClosed(
  candles: readonly Candle[],
  interval: Interval,
  now: number,
): Candle[] {
  const ms = INTERVAL_MS[interval]
  const byTime = new Map<number, Candle>()
  for (const c of candles) if (c.openTime + ms <= now) byTime.set(c.openTime, c)
  return [...byTime.values()].sort((a, b) => a.openTime - b.openTime)
}
