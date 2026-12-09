/**
 * Incremental, multi-symbol order/fill simulator for one strategy.
 *
 * The same class drives batch backtests (via `runBacktest`) and the live paper bot: feed it one
 * CLOSED base bar per symbol at a time with `onBar`, call `markToMarket` once per timestamp, and
 * persist/resume it with `snapshot()` / `Simulator.restore()`. All state that affects future
 * decisions lives in a plain-JSON `SimulatorState`; the only non-persisted state is the
 * per-symbol memo cache, which is recomputable by contract.
 *
 * Time stamps (all ms since epoch, UTC):
 *  - events at a bar's open or inside a bar (fills, stop/target exits)  -> the bar's openTime
 *  - events at a bar's close (signals, time-stop exits, 'end' exits)    -> openTime + interval
 *  - BlockedSignal.time is always the time of the signal that was blocked
 *
 * Intrabar path assumptions (OHLC only, no tick data):
 *  - stop and target both inside one bar -> the stop is assumed to have hit first
 *  - on the fill bar of a stop/limit entry only the stop is checked, and it is assumed to have
 *    been touched AFTER the fill if the bar's range reaches it
 *  - MAE/MFE use bar extremes; on an exit bar only prices consistent with the assumed path count
 *
 * Sizing: qty = risk$ / |fill − stop|, then shrunk so the SUM of entry notional over all open
 * positions plus this fill stays <= maxNotionalPct% of the sizing base (portfolio-wide cap;
 * 100 = spot, never more than 100% exposure). No headroom left -> blocked 'zero-size'.
 *
 * Slot order: within one timestamp, whichever symbol is fed first wins contended slots and
 * notional headroom, so the feed order is part of the result. Drivers must feed each timestamp's
 * bars in `orderBySlot` order for this config (slot-order.ts; BarFeed and PaperBot do), and
 * `onBar` throws when two symbols of one timestamp arrive in the wrong order.
 *
 * Prices: a signal's stop, target and stop/limit price must be finite and > 0 (blocked
 * 'invalid-stop' otherwise), and trailing / moveStop never set a stop <= 0.
 */
import { atrSeries, DEFAULT_ATR_PERIOD, type Candle } from '@alertrade/core'
import {
  INTERVAL_MS,
  type BlockReason,
  type BlockedSignal,
  type EngineConfig,
  type EntryType,
  type EquityPoint,
  type ExitInstruction,
  type ExitReason,
  type Interval,
  type OpenPositionView,
  type Params,
  type SeriesView,
  type Side,
  type Signal,
  type Strategy,
  type StrategyContext,
  type Trade,
  type TrailingRule,
} from '../types.js'
import {
  compareSlots,
  describeSlotRule,
  resolveSlotRule,
  validateSlotFields,
  type SlotRule,
} from './slot-order.js'

const DAY_MS = 86_400_000
/** Prefix for memo keys the engine itself uses, so they can't collide with strategy keys. */
const ENGINE_MEMO_PREFIX = '\u0000engine:'
/** Notional headroom at or below this fraction of the cap counts as none ('zero-size'). */
const NOTIONAL_EPSILON = 1e-9

export type HtfProvider = (interval: Interval) => SeriesView

export interface SimulatorOptions {
  strategy: Strategy
  /** Overrides merged over `strategy.defaultParams`. */
  params?: Params
  config: EngineConfig
  /** Prefix for trade ids (default: strategy.id). */
  runId?: string
  /**
   * Bars with openTime < tradeStart are warm-up only: the strategy is not asked for signals, so
   * no trade can be opened from them. Omit to trade from the first bar after `warmupBars`.
   */
  tradeStart?: number
}

/** A resting entry order created at a bar close; fills from the next bar on. */
export interface SimPendingOrder {
  side: Side
  type: EntryType
  price: number | null
  stop: number
  target: number | null
  trailing: TrailingRule | null
  timeStopBars: number | null
  tag: string | null
  signalTime: number
  /** Bars the order is still live for (market orders always fill on the next bar). */
  barsLeft: number
}

export type SimStopSource = 'initial' | 'trail' | 'manage'

export interface SimPosition {
  side: Side
  entryType: EntryType
  tag: string | null
  signalTime: number
  entryTime: number
  entryPrice: number
  qty: number
  initialStop: number
  stop: number
  /** Who set the current stop; a stop exit is reported as 'trail' when the trailing rule set it. */
  stopSource: SimStopSource
  target: number | null
  trailing: TrailingRule | null
  timeStopBars: number | null
  riskPerUnit: number
  entryFee: number
  barsHeld: number
  /** Worst / best market price experienced while open (for MAE/MFE). */
  worstPrice: number
  bestPrice: number
  lastClose: number
  /** openTime of the last bar this position was held through or exited on. */
  lastBarTime: number
  /** Set by `manage()` returning 'close': exit at the next bar's open. */
  closeAtNextOpen: boolean
}

export interface SimSymbolState {
  symbol: string
  /** Number of bars fed for this symbol (1-based count; robust to rolling live windows). */
  barCount: number
  lastOpenTime: number | null
  /** `barCount` of the bar on which the last losing exit happened (cooldown anchor). */
  lossBar: number | null
  pending: SimPendingOrder | null
  position: SimPosition | null
}

/** Complete, plain-JSON simulator state. `JSON.parse(JSON.stringify(state))` round-trips exactly. */
export interface SimulatorState {
  version: 1
  strategyId: string
  runId: string
  params: Params
  config: EngineConfig
  tradeStart: number | null
  /** initialEquity + sum of closed-trade netPnl. */
  realized: number
  tradeSeq: number
  /** UTC day number (floor(ms / 86_400_000)) of the latest losing exit, and the losses on it. */
  lossDay: number | null
  lossesOnLossDay: number
  finished: boolean
  /**
   * One entry per symbol fed so far: in first-seen order under the legacy 'symbol' slot order, in
   * code-unit order under 'random' (so equity and notional sums don't depend on which symbol a
   * driver fed first, e.g. the paper bot never feeds its warm-up bars).
   */
  symbols: SimSymbolState[]
  trades: Trade[]
  blocked: BlockedSignal[]
  equity: EquityPoint[]
}

export interface SimPositionInfo extends OpenPositionView {
  symbol: string
  riskPerUnit: number
  lastClose: number
  /** Mark-to-market P&L at lastClose, after the entry fee (exit costs not included). */
  unrealizedPnl: number
  stopSource: SimStopSource
  closeAtNextOpen: boolean
}

export interface SimPendingOrderInfo {
  symbol: string
  side: Side
  type: EntryType
  price?: number
  stop: number
  target?: number
  signalTime: number
  barsLeft: number
  tag?: string
}

interface MemoStore {
  candles: readonly Candle[]
  length: number
  lastOpenTime: number
  values: Map<string, unknown>
}

export class Simulator {
  readonly strategy: Strategy
  readonly params: Readonly<Params>
  readonly config: EngineConfig
  readonly runId: string
  /** How contention within one timestamp is resolved (from config.risk; slot-order.ts). */
  readonly slotRule: SlotRule

  private readonly s: SimulatorState
  private readonly bySymbol = new Map<string, SimSymbolState>()
  private readonly memos = new Map<string, MemoStore>()
  /**
   * Latest base candles seen per symbol, for `StrategyContext.peer`. Derived data like the memos:
   * not part of the snapshot. The paper bot primes it with `observe` after a restore.
   */
  private readonly peerCandles = new Map<string, readonly Candle[]>()
  private readonly htfAllowed: ReadonlySet<Interval>
  private readonly intervalMs: number
  private openCount = 0
  private pendingCount = 0
  /** openTime and symbol of the last bar fed (feed-order guard; not state, never persisted). */
  private stepTime: number | null = null
  private stepSymbol = ''

  constructor(options: SimulatorOptions) {
    const { strategy } = options
    validateStrategy(strategy)
    validateConfig(options.config)
    if (options.tradeStart !== undefined && !Number.isFinite(options.tradeStart)) {
      throw new Error(
        `Simulator: tradeStart must be a finite timestamp (got ${options.tradeStart})`,
      )
    }
    this.strategy = strategy
    this.params = Object.freeze({ ...strategy.defaultParams, ...(options.params ?? {}) })
    this.config = structuredClone(options.config)
    this.runId = options.runId ?? strategy.id
    this.slotRule = resolveSlotRule(this.config.risk)
    this.intervalMs = INTERVAL_MS[strategy.interval]
    this.htfAllowed = new Set(strategy.htfIntervals ?? [])
    this.s = {
      version: 1,
      strategyId: strategy.id,
      runId: this.runId,
      params: { ...this.params },
      config: this.config,
      tradeStart: options.tradeStart ?? null,
      realized: this.config.risk.initialEquity,
      tradeSeq: 0,
      lossDay: null,
      lossesOnLossDay: 0,
      finished: false,
      symbols: [],
      trades: [],
      blocked: [],
      equity: [],
    }
  }

  // -------------------------------------------------------------------------
  // Read access
  // -------------------------------------------------------------------------

  get trades(): Trade[] {
    return this.s.trades.slice()
  }

  get blocked(): BlockedSignal[] {
    return this.s.blocked.slice()
  }

  /** Equity curve: one point per `markToMarket` timestamp. */
  get equity(): EquityPoint[] {
    return this.s.equity.slice()
  }

  get finished(): boolean {
    return this.s.finished
  }

  /** initialEquity + closed-trade netPnl. This is the sizing base when compounding. */
  get realizedEquity(): number {
    return this.s.realized
  }

  /** Realized equity plus open positions marked at their last close, net of entry fees. */
  get currentEquity(): number {
    let equity = this.s.realized
    for (const st of this.s.symbols) {
      const p = st.position
      if (p !== null) equity += unrealized(p)
    }
    return equity
  }

  get openPositions(): SimPositionInfo[] {
    const out: SimPositionInfo[] = []
    for (const st of this.s.symbols) {
      const p = st.position
      if (p === null) continue
      out.push({
        ...positionView(p),
        symbol: st.symbol,
        riskPerUnit: p.riskPerUnit,
        lastClose: p.lastClose,
        unrealizedPnl: unrealized(p),
        stopSource: p.stopSource,
        closeAtNextOpen: p.closeAtNextOpen,
      })
    }
    return out
  }

  get pendingOrders(): SimPendingOrderInfo[] {
    const out: SimPendingOrderInfo[] = []
    for (const st of this.s.symbols) {
      const o = st.pending
      if (o === null) continue
      const info: SimPendingOrderInfo = {
        symbol: st.symbol,
        side: o.side,
        type: o.type,
        stop: o.stop,
        signalTime: o.signalTime,
        barsLeft: o.barsLeft,
      }
      if (o.price !== null) info.price = o.price
      if (o.target !== null) info.target = o.target
      if (o.tag !== null) info.tag = o.tag
      out.push(info)
    }
    return out
  }

  // -------------------------------------------------------------------------
  // Driving
  // -------------------------------------------------------------------------

  /**
   * Feed the next CLOSED base bar for `symbol`; `series.index` is that bar. Bars must arrive in
   * strictly increasing openTime per symbol, and the bars of one timestamp in slot order.
   */
  onBar(symbol: string, series: SeriesView, htf?: HtfProvider): void {
    if (this.s.finished) throw new Error(`Simulator: onBar(${symbol}) called after finish()`)
    const index = series.index
    const bar = series.candles[index]
    if (index < 0 || bar === undefined) {
      throw new Error(`Simulator: series for ${symbol} has no bar at index ${index}`)
    }
    if (
      this.stepTime === bar.openTime &&
      symbol !== this.stepSymbol &&
      compareSlots(this.slotRule, bar.openTime, this.stepSymbol, symbol) > 0
    ) {
      throw new Error(
        `Simulator: ${symbol} was fed after ${this.stepSymbol} at ${bar.openTime}, against the ${describeSlotRule(this.slotRule)} slot order (feed each timestamp with orderBySlot)`,
      )
    }
    const st = this.symbolState(symbol)
    if (st.lastOpenTime !== null && bar.openTime <= st.lastOpenTime) {
      throw new Error(
        `Simulator: bar ${bar.openTime} for ${symbol} is not after the previous bar ${st.lastOpenTime}`,
      )
    }
    this.stepTime = bar.openTime
    this.stepSymbol = symbol
    st.barCount += 1
    st.lastOpenTime = bar.openTime
    this.syncMemo(symbol, series.candles)
    this.peerCandles.set(symbol, series.candles)
    const costs = this.config.costs

    // 0. A close requested by manage() at the previous close executes at this open.
    const toClose = st.position
    if (toClose !== null && toClose.closeAtNextOpen) {
      touch(toClose, bar.open, bar.open)
      toClose.lastBarTime = bar.openTime
      this.closePosition(
        st,
        exitSlip(bar.open, toClose.side, costs.slippageBps),
        'signal',
        bar.openTime,
        costs.takerFeePct,
      )
    }

    // 1-2. Pending entry: fill (and size) or expire.
    let fillType: EntryType | null = null
    if (st.pending !== null) fillType = this.processPending(st, bar)

    // 3. Protective exits inside the bar.
    if (st.position !== null) this.processExits(st, bar, fillType)

    // 4. Close-of-bar management.
    if (st.position !== null) this.processClose(st, series, bar, htf)

    // 5. New signal while flat with no resting order.
    if (
      st.position === null &&
      st.pending === null &&
      index >= this.strategy.warmupBars &&
      (this.s.tradeStart === null || bar.openTime >= this.s.tradeStart)
    ) {
      const signal = this.strategy.onBar(this.context(st, series, htf))
      if (signal) this.acceptSignal(st, signal, bar.close, bar.openTime + this.intervalMs)
    }
  }

  /**
   * Register `symbol`'s current base candles for `StrategyContext.peer` without feeding a bar.
   * `onBar` does this too; call it to prime peers before the first step (paper bot resume). It
   * never exposes more than `peer`'s rule allows: bars strictly before the current bar.
   */
  observe(symbol: string, candles: readonly Candle[]): void {
    this.peerCandles.set(symbol, candles)
  }

  /** Record the equity at `time` (open positions marked at their last close). One point per time. */
  markToMarket(time: number): EquityPoint {
    if (!Number.isFinite(time)) throw new Error(`Simulator.markToMarket: invalid time ${time}`)
    const curve = this.s.equity
    const last = curve[curve.length - 1]
    if (last !== undefined && time < last.time) {
      throw new Error(`Simulator.markToMarket: time ${time} is before the last point ${last.time}`)
    }
    const point: EquityPoint = { time, equity: this.currentEquity }
    if (last !== undefined && last.time === time) curve[curve.length - 1] = point
    else curve.push(point)
    return point
  }

  /**
   * End of data: cancel resting orders (recorded as 'order-expired') and close open positions at
   * their last close as market orders (taker fee + slippage), reason 'end'. The last equity point
   * is re-marked so the curve ends at realized equity. Idempotent.
   */
  finish(): void {
    if (this.s.finished) return
    const costs = this.config.costs
    const ordered = this.s.symbols.slice().sort((a, b) => compareCodeUnits(a.symbol, b.symbol))
    for (const st of ordered) {
      const o = st.pending
      if (o !== null) {
        st.pending = null
        this.pendingCount -= 1
        this.block(o.signalTime, st.symbol, o.side, 'order-expired', o.tag)
      }
      const p = st.position
      if (p !== null) {
        this.closePosition(
          st,
          exitSlip(p.lastClose, p.side, costs.slippageBps),
          'end',
          p.lastBarTime + this.intervalMs,
          costs.takerFeePct,
        )
      }
    }
    const curve = this.s.equity
    const last = curve[curve.length - 1]
    if (last !== undefined)
      curve[curve.length - 1] = { time: last.time, equity: this.currentEquity }
    this.s.finished = true
  }

  // -------------------------------------------------------------------------
  // Persistence
  // -------------------------------------------------------------------------

  /** Deep copy of the full state as plain JSON-safe data. */
  snapshot(): SimulatorState {
    return structuredClone(this.s)
  }

  /**
   * Rebuild a simulator from `snapshot()` output (also after a JSON round trip). Peer candles
   * (`StrategyContext.peer`) are not in the snapshot: call `observe` for every symbol before the
   * next step, as the paper bot does.
   */
  static restore(state: SimulatorState, strategy: Strategy): Simulator {
    if (state === null || typeof state !== 'object' || state.version !== 1) {
      throw new Error('Simulator.restore: unsupported or missing snapshot version (expected 1)')
    }
    if (state.strategyId !== strategy.id) {
      throw new Error(
        `Simulator.restore: snapshot is for strategy '${state.strategyId}', got '${strategy.id}'`,
      )
    }
    const sim = new Simulator({
      strategy,
      params: state.params,
      config: state.config,
      runId: state.runId,
      tradeStart: state.tradeStart ?? undefined,
    })
    const copy = structuredClone(state)
    const s = sim.s
    s.realized = copy.realized
    s.tradeSeq = copy.tradeSeq
    s.lossDay = copy.lossDay
    s.lossesOnLossDay = copy.lossesOnLossDay
    s.finished = copy.finished
    s.symbols = copy.symbols
    s.trades = copy.trades
    s.blocked = copy.blocked
    s.equity = copy.equity
    for (const st of s.symbols) {
      sim.bySymbol.set(st.symbol, st)
      if (st.position !== null) sim.openCount += 1
      if (st.pending !== null) sim.pendingCount += 1
    }
    return sim
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  /** Sum of entry notional (qty × entryPrice) over open positions. */
  private openNotional(): number {
    let total = 0
    for (const st of this.s.symbols) {
      const p = st.position
      if (p !== null) total += p.qty * p.entryPrice
    }
    return total
  }

  private symbolState(symbol: string): SimSymbolState {
    let st = this.bySymbol.get(symbol)
    if (st === undefined) {
      st = { symbol, barCount: 0, lastOpenTime: null, lossBar: null, pending: null, position: null }
      this.bySymbol.set(symbol, st)
      const list = this.s.symbols
      if (this.slotRule.order === 'symbol') {
        list.push(st)
      } else {
        let i = list.length
        while (i > 0 && compareCodeUnits(list[i - 1].symbol, symbol) > 0) i--
        list.splice(i, 0, st)
      }
    }
    return st
  }

  /** Steps 1-2: fill the pending entry on this bar (then size it), or count it down / expire it. */
  private processPending(st: SimSymbolState, bar: Candle): EntryType | null {
    const o = st.pending as SimPendingOrder
    const fill = fillPrice(o, bar, this.config.costs.slippageBps)
    if (fill === null) {
      o.barsLeft -= 1
      if (o.barsLeft <= 0) {
        st.pending = null
        this.pendingCount -= 1
        this.block(o.signalTime, st.symbol, o.side, 'order-expired', o.tag)
      }
      return null
    }
    st.pending = null
    this.pendingCount -= 1
    // Cancel a fill that lands beyond its stop, or at/beyond its target (both recorded as
    // 'invalid-stop': the order's bracket no longer makes sense at the fill price). A stop or
    // target <= 0 can't pass acceptSignal; the check here also covers orders restored from a
    // snapshot written before that rule.
    const beyondStop = !(o.stop > 0) || (o.side === 'long' ? fill <= o.stop : fill >= o.stop)
    const beyondTarget =
      o.target !== null &&
      (!(o.target > 0) || (o.side === 'long' ? fill >= o.target : fill <= o.target))
    if (beyondStop || beyondTarget) {
      this.block(o.signalTime, st.symbol, o.side, 'invalid-stop', o.tag)
      return null
    }
    const risk = this.config.risk
    const base = risk.compounding ? this.s.realized : risk.initialEquity
    const riskPerUnit = Math.abs(fill - o.stop)
    let qty = (base * risk.riskPct) / 100 / riskPerUnit
    // Portfolio-wide notional cap: the entry notional (qty × entryPrice) of every open position
    // plus this fill may not exceed maxNotionalPct% of the sizing base. Shrink to the headroom.
    const cap = (base * risk.maxNotionalPct) / 100
    const headroom = cap - this.openNotional()
    if (!(headroom > cap * NOTIONAL_EPSILON)) qty = 0
    else if (qty * fill > headroom) qty = headroom / fill
    if (!(qty > 0) || !Number.isFinite(qty)) {
      this.block(o.signalTime, st.symbol, o.side, 'zero-size', o.tag)
      return null
    }
    const feePct =
      o.type === 'limit' ? this.config.costs.makerFeePct : this.config.costs.takerFeePct
    st.position = {
      side: o.side,
      entryType: o.type,
      tag: o.tag,
      signalTime: o.signalTime,
      entryTime: bar.openTime,
      entryPrice: fill,
      qty,
      initialStop: o.stop,
      stop: o.stop,
      stopSource: 'initial',
      target: o.target,
      trailing: o.trailing,
      timeStopBars: o.timeStopBars,
      riskPerUnit,
      entryFee: (qty * fill * feePct) / 100,
      barsHeld: 0,
      worstPrice: fill,
      bestPrice: fill,
      lastClose: fill,
      lastBarTime: bar.openTime,
      closeAtNextOpen: false,
    }
    this.openCount += 1
    return o.type
  }

  /** Step 3: stop / target exits inside the bar (gap rule, stop-first when both are in range). */
  private processExits(st: SimSymbolState, bar: Candle, fillType: EntryType | null): void {
    const p = st.position as SimPosition
    const costs = this.config.costs
    const long = p.side === 'long'
    const stopReason: ExitReason = p.stopSource === 'trail' ? 'trail' : 'stop'
    const low = bar.low
    const high = bar.high
    p.lastBarTime = bar.openTime

    if (fillType === 'stop' || fillType === 'limit') {
      // Filled inside the bar: the target can't be awarded on the fill bar; the stop is checked
      // pessimistically (assumed touched after the fill).
      if (long ? low <= p.stop : high >= p.stop) {
        touch(p, p.stop, p.entryPrice)
        this.closePosition(
          st,
          exitSlip(p.stop, p.side, costs.stopSlippageBps),
          stopReason,
          bar.openTime,
          costs.takerFeePct,
        )
        return
      }
      touch(p, long ? low : high, long ? high : low)
      return
    }

    const open = bar.open
    if (long ? open <= p.stop : open >= p.stop) {
      touch(p, open, open)
      this.closePosition(
        st,
        exitSlip(open, p.side, costs.stopSlippageBps),
        stopReason,
        bar.openTime,
        costs.takerFeePct,
      )
      return
    }
    const target = p.target
    if (target !== null && (long ? open >= target : open <= target)) {
      touch(p, open, open)
      this.closePosition(st, open, 'target', bar.openTime, costs.makerFeePct)
      return
    }
    if (long ? low <= p.stop : high >= p.stop) {
      touch(p, p.stop, open)
      this.closePosition(
        st,
        exitSlip(p.stop, p.side, costs.stopSlippageBps),
        stopReason,
        bar.openTime,
        costs.takerFeePct,
      )
      return
    }
    if (target !== null && (long ? high >= target : low <= target)) {
      touch(p, long ? low : high, target)
      this.closePosition(st, target, 'target', bar.openTime, costs.makerFeePct)
      return
    }
    touch(p, long ? low : high, long ? high : low)
  }

  /** Step 4: barsHeld, time stop, trailing (tighten only), then strategy.manage. */
  private processClose(
    st: SimSymbolState,
    series: SeriesView,
    bar: Candle,
    htf?: HtfProvider,
  ): void {
    const p = st.position as SimPosition
    const costs = this.config.costs
    p.barsHeld += 1
    p.lastClose = bar.close
    p.lastBarTime = bar.openTime

    if (p.timeStopBars !== null && p.barsHeld >= p.timeStopBars) {
      this.closePosition(
        st,
        exitSlip(bar.close, p.side, costs.slippageBps),
        'time',
        bar.openTime + this.intervalMs,
        costs.takerFeePct,
      )
      return
    }

    if (p.trailing !== null) {
      const candidate = this.trailCandidate(st.symbol, p.side, p.trailing, series, bar.close)
      if (candidate !== null && validStop(candidate) && tightens(p.side, candidate, p.stop)) {
        p.stop = candidate
        p.stopSource = 'trail'
      }
    }

    if (this.strategy.manage === undefined) return
    const instruction: ExitInstruction | null = this.strategy.manage(this.context(st, series, htf))
    if (!instruction) return
    if (instruction.action === 'close') {
      p.closeAtNextOpen = true
      return
    }
    if (instruction.action === 'moveStop') {
      if (!Number.isFinite(instruction.stop)) {
        throw new Error(
          `${this.strategy.id}: moveStop on ${st.symbol} needs a finite stop (got ${instruction.stop})`,
        )
      }
      // A stop <= 0 is never applied (on a long it could never trigger).
      if (validStop(instruction.stop) && tightens(p.side, instruction.stop, p.stop)) {
        p.stop = instruction.stop
        p.stopSource = 'manage'
      }
      return
    }
    throw new Error(`${this.strategy.id}: unknown exit instruction ${JSON.stringify(instruction)}`)
  }

  private trailCandidate(
    symbol: string,
    side: Side,
    rule: TrailingRule,
    series: SeriesView,
    close: number,
  ): number | null {
    if (rule.type === 'percent') {
      return side === 'long' ? close * (1 - rule.pct / 100) : close * (1 + rule.pct / 100)
    }
    const period = rule.period ?? DEFAULT_ATR_PERIOD
    const atr = this.memoValue(symbol, `${ENGINE_MEMO_PREFIX}atr:${period}`, () =>
      atrSeries(series.candles as Candle[], period),
    )[series.index]
    if (atr === undefined || !Number.isFinite(atr) || atr <= 0) return null
    return side === 'long' ? close - rule.multiple * atr : close + rule.multiple * atr
  }

  /** Step 5: validate, guard, then create the pending order. Every rejection is recorded. */
  private acceptSignal(st: SimSymbolState, sig: Signal, close: number, signalTime: number): void {
    const id = this.strategy.id
    if (sig.side !== 'long' && sig.side !== 'short') {
      throw new Error(`${id}: invalid signal side '${String(sig.side)}' on ${st.symbol}`)
    }
    if (sig.entry !== 'market' && sig.entry !== 'stop' && sig.entry !== 'limit') {
      throw new Error(`${id}: invalid entry type '${String(sig.entry)}' on ${st.symbol}`)
    }
    if (sig.entry !== 'market' && !isFiniteNumber(sig.price)) {
      throw new Error(`${id}: ${sig.entry} entry on ${st.symbol} requires a finite price`)
    }
    if (sig.expiryBars !== undefined && !isPositiveInt(sig.expiryBars)) {
      throw new Error(`${id}: expiryBars on ${st.symbol} must be an integer >= 1`)
    }
    if (sig.timeStopBars !== undefined && !isPositiveInt(sig.timeStopBars)) {
      throw new Error(`${id}: timeStopBars on ${st.symbol} must be an integer >= 1`)
    }
    if (sig.trailing !== undefined) validateTrailing(id, sig.trailing)

    const tag = sig.tag ?? null
    const reference = sig.entry === 'market' ? close : (sig.price as number)
    // Every price of the bracket must be a real price: finite and > 0. A stop <= 0 on a long can
    // never trigger (seen on a post-crash re-entry with a 3×ATR stop below zero), a stop/limit
    // entry at <= 0 is not an order, and a short target <= 0 can never be reached.
    const referenceOk = Number.isFinite(reference) && reference > 0
    const stopOk =
      validStop(sig.stop) && (sig.side === 'long' ? sig.stop < reference : sig.stop > reference)
    // A target must be finite, > 0 and on the winning side of the reference price. BlockReason has
    // no 'invalid-target' or 'invalid-price' (kept the shared type unchanged), so these are
    // recorded as 'invalid-stop' too.
    const targetOk =
      sig.target === undefined ||
      (validStop(sig.target) &&
        (sig.side === 'long' ? sig.target > reference : sig.target < reference))
    if (!referenceOk || !stopOk || !targetOk) {
      return this.block(signalTime, st.symbol, sig.side, 'invalid-stop', tag)
    }

    const risk = this.config.risk
    if (sig.side === 'short' && !risk.allowShorts) {
      return this.block(signalTime, st.symbol, sig.side, 'shorts-disabled', tag)
    }
    // Daily breaker: losing exits are counted on the UTC day of their exit time, and the check
    // uses the UTC day of the signal, which is the bar's CLOSE time. Known limitation, kept on
    // purpose: on 1d bars, stop/target/trail and next-open exits during bar D are stamped
    // D 00:00 while signals at that bar's close are stamped D+1 00:00, so those losses never
    // count. Only time-stop exits (stamped at the close, D+1 00:00) can trip it, so in practice
    // the breaker is ineffective for daily strategies. Intraday intervals are unaffected.
    if (
      risk.maxLossesPerDay > 0 &&
      this.s.lossDay === Math.floor(signalTime / DAY_MS) &&
      this.s.lossesOnLossDay >= risk.maxLossesPerDay
    ) {
      return this.block(signalTime, st.symbol, sig.side, 'daily-loss-limit', tag)
    }
    if (
      risk.cooldownBarsAfterLoss > 0 &&
      st.lossBar !== null &&
      st.barCount - st.lossBar < risk.cooldownBarsAfterLoss
    ) {
      return this.block(signalTime, st.symbol, sig.side, 'cooldown', tag)
    }
    if (this.openCount + this.pendingCount >= risk.maxConcurrentPositions) {
      return this.block(signalTime, st.symbol, sig.side, 'max-concurrent', tag)
    }

    st.pending = {
      side: sig.side,
      type: sig.entry,
      price: sig.entry === 'market' ? null : (sig.price as number),
      stop: sig.stop,
      target: sig.target ?? null,
      trailing: sig.trailing ? { ...sig.trailing } : null,
      timeStopBars: sig.timeStopBars ?? null,
      tag,
      signalTime,
      barsLeft: sig.entry === 'market' ? 1 : (sig.expiryBars ?? 1),
    }
    this.pendingCount += 1
  }

  private closePosition(
    st: SimSymbolState,
    exitPrice: number,
    reason: ExitReason,
    exitTime: number,
    feePct: number,
  ): void {
    const p = st.position as SimPosition
    const d = p.side === 'long' ? 1 : -1
    const grossPnl = (exitPrice - p.entryPrice) * p.qty * d
    const fees = p.entryFee + (p.qty * exitPrice * feePct) / 100
    const netPnl = grossPnl - fees
    this.s.tradeSeq += 1
    const trade: Trade = {
      id: `${this.runId}#${this.s.tradeSeq}`,
      strategyId: this.strategy.id,
      symbol: st.symbol,
      side: p.side,
      ...(p.tag !== null ? { tag: p.tag } : {}),
      signalTime: p.signalTime,
      entryTime: p.entryTime,
      entryPrice: p.entryPrice,
      qty: p.qty,
      initialStop: p.initialStop,
      ...(p.target !== null ? { target: p.target } : {}),
      exitTime,
      exitPrice,
      exitReason: reason,
      riskPerUnit: p.riskPerUnit,
      grossPnl,
      fees,
      netPnl,
      rMultiple: netPnl / (p.riskPerUnit * p.qty),
      barsHeld: p.barsHeld,
      maeR: Math.max(0, ((p.entryPrice - p.worstPrice) * d) / p.riskPerUnit),
      mfeR: Math.max(0, ((p.bestPrice - p.entryPrice) * d) / p.riskPerUnit),
    }
    this.s.trades.push(trade)
    this.s.realized += netPnl
    st.position = null
    this.openCount -= 1

    if (netPnl < 0) {
      st.lossBar = st.barCount
      const day = Math.floor(exitTime / DAY_MS)
      if (this.s.lossDay === null || day > this.s.lossDay) {
        this.s.lossDay = day
        this.s.lossesOnLossDay = 1
      } else if (day === this.s.lossDay) {
        this.s.lossesOnLossDay += 1
      }
      // day < lossDay: an exit stamped at an earlier bar open after a later close-time exit was
      // already counted. Every future check is for a day >= lossDay, so it can't matter.
    }
  }

  private block(
    time: number,
    symbol: string,
    side: Side,
    reason: BlockReason,
    tag: string | null | undefined,
  ): void {
    const b: BlockedSignal = { time, symbol, side, reason }
    if (tag !== null && tag !== undefined) b.tag = tag
    this.s.blocked.push(b)
  }

  private context(
    st: SimSymbolState,
    series: SeriesView,
    htf: HtfProvider | undefined,
  ): StrategyContext {
    const symbol = st.symbol
    const allowed = this.htfAllowed
    const strategyId = this.strategy.id
    const equityNow = (): number => this.currentEquity
    const memoValue = <T>(key: string, compute: () => T): T => this.memoValue(symbol, key, compute)
    const peers = this.peerCandles
    const barTime = series.candles[series.index].openTime
    let view: OpenPositionView | null | undefined
    return {
      symbol,
      interval: this.strategy.interval,
      candles: series.candles,
      index: series.index,
      params: this.params,
      get position(): OpenPositionView | null {
        if (view === undefined) view = st.position === null ? null : positionView(st.position)
        return view
      },
      get equity(): number {
        return equityNow()
      },
      htf(interval: Interval): SeriesView {
        if (!allowed.has(interval)) {
          throw new Error(
            `${strategyId}: htf('${interval}') is not declared in strategy.htfIntervals`,
          )
        }
        if (htf === undefined) {
          throw new Error(`${strategyId}: no higher-timeframe provider was supplied for ${symbol}`)
        }
        return htf(interval)
      },
      memo<T>(key: string, compute: () => T): T {
        return memoValue(key, compute)
      },
      peer(other: string): SeriesView | null {
        return peerView(peers.get(other), barTime)
      },
      members(): readonly string[] {
        return [...peers.keys()].sort()
      },
    }
  }

  /** Invalidate the symbol's memo when the series changes (live mode: it grows or is replaced). */
  private syncMemo(symbol: string, candles: readonly Candle[]): void {
    const length = candles.length
    const lastOpenTime = length > 0 ? candles[length - 1].openTime : Number.NaN
    const m = this.memos.get(symbol)
    if (m === undefined) {
      this.memos.set(symbol, { candles, length, lastOpenTime, values: new Map() })
      return
    }
    if (m.candles !== candles || m.length !== length || m.lastOpenTime !== lastOpenTime) {
      m.candles = candles
      m.length = length
      m.lastOpenTime = lastOpenTime
      m.values.clear()
    }
  }

  private memoValue<T>(symbol: string, key: string, compute: () => T): T {
    const m = this.memos.get(symbol)
    if (m === undefined)
      throw new Error(`Simulator: memo used for ${symbol} before any bar was fed`)
    if (m.values.has(key)) return m.values.get(key) as T
    const value = compute()
    m.values.set(key, value)
    return value
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Entry fill price on `bar`, or null if the order doesn't trigger. Slippage is adverse. */
function fillPrice(o: SimPendingOrder, bar: Candle, slippageBps: number): number | null {
  const long = o.side === 'long'
  if (o.type === 'market') return entrySlip(bar.open, o.side, slippageBps)
  const price = o.price as number
  if (o.type === 'stop') {
    if (long)
      return bar.high >= price ? entrySlip(Math.max(price, bar.open), 'long', slippageBps) : null
    return bar.low <= price ? entrySlip(Math.min(price, bar.open), 'short', slippageBps) : null
  }
  if (long) return bar.low <= price ? Math.min(price, bar.open) : null
  return bar.high >= price ? Math.max(price, bar.open) : null
}

function entrySlip(price: number, side: Side, bps: number): number {
  return side === 'long' ? price * (1 + bps / 10_000) : price * (1 - bps / 10_000)
}

function exitSlip(price: number, side: Side, bps: number): number {
  return side === 'long' ? price * (1 - bps / 10_000) : price * (1 + bps / 10_000)
}

function tightens(side: Side, candidate: number, current: number): boolean {
  return side === 'long' ? candidate > current : candidate < current
}

/** A usable stop (or target) price: a finite number > 0. */
function validStop(price: unknown): price is number {
  return typeof price === 'number' && Number.isFinite(price) && price > 0
}

function touch(p: SimPosition, adverse: number, favourable: number): void {
  if (p.side === 'long') {
    if (adverse < p.worstPrice) p.worstPrice = adverse
    if (favourable > p.bestPrice) p.bestPrice = favourable
  } else {
    if (adverse > p.worstPrice) p.worstPrice = adverse
    if (favourable < p.bestPrice) p.bestPrice = favourable
  }
}

function unrealized(p: SimPosition): number {
  const d = p.side === 'long' ? 1 : -1
  return (p.lastClose - p.entryPrice) * p.qty * d - p.entryFee
}

function positionView(p: SimPosition): OpenPositionView {
  const v: OpenPositionView = {
    side: p.side,
    entryTime: p.entryTime,
    entryPrice: p.entryPrice,
    qty: p.qty,
    initialStop: p.initialStop,
    stop: p.stop,
    barsHeld: p.barsHeld,
  }
  if (p.target !== null) v.target = p.target
  if (p.tag !== null) v.tag = p.tag
  return Object.freeze(v)
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function isPositiveInt(v: unknown): boolean {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1
}

function validateTrailing(strategyId: string, rule: TrailingRule): void {
  if (rule.type === 'atr') {
    if (!isFiniteNumber(rule.multiple) || rule.multiple <= 0) {
      throw new Error(`${strategyId}: ATR trailing multiple must be > 0`)
    }
    if (rule.period !== undefined && !isPositiveInt(rule.period)) {
      throw new Error(`${strategyId}: ATR trailing period must be an integer >= 1`)
    }
    return
  }
  if (rule.type === 'percent') {
    if (!isFiniteNumber(rule.pct) || rule.pct <= 0 || rule.pct >= 100) {
      throw new Error(`${strategyId}: percent trailing pct must be in (0, 100)`)
    }
    return
  }
  throw new Error(`${strategyId}: unknown trailing rule ${JSON.stringify(rule)}`)
}

function validateStrategy(strategy: Strategy): void {
  if (typeof strategy?.id !== 'string' || strategy.id.length === 0) {
    throw new Error('Simulator: strategy.id must be a non-empty string')
  }
  if (!(strategy.interval in INTERVAL_MS)) {
    throw new Error(`Simulator: ${strategy.id} has unknown interval '${String(strategy.interval)}'`)
  }
  for (const i of strategy.htfIntervals ?? []) {
    if (!(i in INTERVAL_MS))
      throw new Error(`Simulator: ${strategy.id} declares unknown htf interval '${String(i)}'`)
  }
  if (!Number.isInteger(strategy.warmupBars) || strategy.warmupBars < 0) {
    throw new Error(`Simulator: ${strategy.id} warmupBars must be an integer >= 0`)
  }
  if (typeof strategy.onBar !== 'function') {
    throw new Error(`Simulator: ${strategy.id} has no onBar function`)
  }
}

function validateConfig(config: EngineConfig): void {
  const { costs, risk } = config
  const nonNegative: Record<string, number> = {
    'costs.takerFeePct': costs.takerFeePct,
    'costs.makerFeePct': costs.makerFeePct,
    'costs.slippageBps': costs.slippageBps,
    'costs.stopSlippageBps': costs.stopSlippageBps,
    'risk.riskPct': risk.riskPct,
    'risk.maxConcurrentPositions': risk.maxConcurrentPositions,
    'risk.maxLossesPerDay': risk.maxLossesPerDay,
    'risk.cooldownBarsAfterLoss': risk.cooldownBarsAfterLoss,
    'risk.maxNotionalPct': risk.maxNotionalPct,
  }
  for (const [key, value] of Object.entries(nonNegative)) {
    if (!isFiniteNumber(value) || value < 0) {
      throw new Error(`EngineConfig.${key} must be a finite number >= 0 (got ${String(value)})`)
    }
  }
  validateSlotFields(risk)
  if (!isFiniteNumber(risk.initialEquity) || risk.initialEquity <= 0) {
    throw new Error(
      `EngineConfig.risk.initialEquity must be > 0 (got ${String(risk.initialEquity)})`,
    )
  }
  if (typeof risk.compounding !== 'boolean' || typeof risk.allowShorts !== 'boolean') {
    throw new Error('EngineConfig.risk.compounding and risk.allowShorts must be booleans')
  }
}

/**
 * `StrategyContext.peer`'s rule: the peer's last bar whose openTime is strictly before
 * `barTime`, or null when there is none (or no series).
 */
export function peerView(
  candles: readonly Candle[] | undefined,
  barTime: number,
): SeriesView | null {
  if (candles === undefined) return null
  let lo = 0
  let hi = candles.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (candles[mid].openTime < barTime) lo = mid + 1
    else hi = mid
  }
  return lo === 0 ? null : { candles, index: lo - 1 }
}
