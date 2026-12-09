/**
 * PaperBot: drives the backtest `Simulator` with live closed bars. PAPER MONEY ONLY.
 *
 * Same code path as `runBacktest`: the bot feeds one CLOSED base bar per symbol at a time, every
 * symbol's bar at a timestamp in the engine's slot order (`orderBySlot`, the function BarFeed
 * uses), then calls `markToMarket(close)` once per timestamp. Fills therefore follow the backtest's bar-based model (next bar's open; stop/target
 * from bar ranges; fees and slippage from the engine config), never ticks or the live order book.
 *
 * Point-in-time rules (identical to BarFeed):
 *  - a base bar is fed only once its close time has passed on the bot's clock;
 *  - the HTF view at a base bar contains only HTF bars closed by that base bar's close.
 *
 * Warm-up bars (history fetched when a series is first seen) are placed in the rolling window but
 * never fed to the simulator, so they can't trade; `tradeStart` (stored in config.json) is the
 * first bar allowed to signal. A backtest with `start = tradeStart` over the same bars therefore
 * produces identical trades, blocked signals and equity points.
 *
 * Slot order (engine.risk.slotOrder / slotSeed) is stored in config.json. A bot created before the
 * field existed traded under the legacy symbol-order rule; on resume it is pinned to 'symbol'
 * explicitly (config.json and the simulator config, logged as a config-changed event), so its
 * record continues under the rule it was made with. New bots get 'random' from the defaults.
 */
import { createSource } from '../data/sources.js'
import { canonicalSymbol, type CandleSource } from '../data/source.js'
import { bucketStart } from '../data/time.js'
import { computeMetrics } from '../engine/metrics.js'
import {
  Simulator,
  type HtfProvider,
  type SimPendingOrderInfo,
  type SimPositionInfo,
  type SimulatorState,
} from '../engine/simulator.js'
import { LEGACY_SLOT_ORDER, orderBySlot, resolveSlotRule } from '../engine/slot-order.js'
import { getStrategy } from '../strategies/index.js'
import {
  INTERVAL_MS,
  type BlockedSignal,
  type Candle,
  type EngineConfig,
  type Interval,
  type RiskConfig,
  type SeriesView,
  type Strategy,
  type Trade,
} from '../types.js'
import {
  defaultHistoryBars,
  defaultWindowBars,
  paperEngineConfig,
  PAPER_TUNING,
  type PaperTuning,
} from './defaults.js'
import { LiveSeries, normalizeClosed } from './series.js'
import { PAPER_SMOKE_ID, paperSmokeStrategy } from './smoke-strategy.js'
import {
  appendEvents,
  botPaths,
  readJsonOrNull,
  readWindowFile,
  truncateEvents,
  windowFile,
  writeJsonAtomic,
  writeWindowFile,
  type BotPaths,
} from './store.js'
import {
  PAPER_FILL_MODEL,
  type BotConfig,
  type BotCounters,
  type BotEvent,
  type BotEventType,
  type BotState,
  type BotStatus,
  type EngineConfigOverrides,
  type StartBotOptions,
} from './types.js'

// ---------------------------------------------------------------------------
// Runtime
// ---------------------------------------------------------------------------

export interface ResolvedRuntime {
  dataDir: string | undefined
  now: () => number
  sleep: (ms: number, signal?: AbortSignal) => Promise<void>
  log: (line: string) => void
  resolveStrategy: (id: string) => Strategy
  source: CandleSource | undefined
  tuning: PaperTuning
}

/** setTimeout sleep that resolves early (never rejects) when `signal` aborts. */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve()
      return
    }
    const done = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, Math.max(0, ms))
    signal?.addEventListener('abort', done, { once: true })
  })
}

/** Registry lookup, plus the built-in PAPER-SMOKE plumbing-test strategy. */
export function resolveBotStrategy(id: string): Strategy {
  return id === PAPER_SMOKE_ID ? paperSmokeStrategy : getStrategy(id)
}

export function resolveRuntime(opts: StartBotOptions): ResolvedRuntime {
  const tuning: PaperTuning = { ...PAPER_TUNING }
  for (const key of Object.keys(PAPER_TUNING) as Array<keyof PaperTuning>) {
    const value = opts[key]
    if (value === undefined) continue
    if (!Number.isFinite(value) || value < 0) {
      throw new Error(`Invalid ${key}: ${String(value)} (expected a number >= 0)`)
    }
    tuning[key] = value
  }
  if (tuning.catchUpPersistEvery < 1) tuning.catchUpPersistEvery = 1
  return {
    dataDir: opts.dataDir,
    now: opts.now ?? Date.now,
    sleep: opts.sleep ?? abortableSleep,
    log: opts.log ?? (() => undefined),
    resolveStrategy: opts.resolveStrategy ?? resolveBotStrategy,
    source: opts.source,
    tuning,
  }
}

// ---------------------------------------------------------------------------
// Config comparison
// ---------------------------------------------------------------------------

export interface ConfigChange {
  field: string
  from: unknown
  to: unknown
}

export class BotConfigMismatchError extends Error {
  constructor(
    readonly botId: string,
    readonly changes: ConfigChange[],
    hint: string,
  ) {
    super(
      `Bot '${botId}' exists with a different config:\n` +
        changes
          .map((c) => `  ${c.field}: ${JSON.stringify(c.from)} -> ${JSON.stringify(c.to)}`)
          .join('\n') +
        `\n${hint}`,
    )
    this.name = 'BotConfigMismatchError'
  }
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function sameValue(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b)
}

function mergeEngine(
  base: EngineConfig,
  overrides: EngineConfigOverrides | undefined,
): EngineConfig {
  return {
    costs: { ...base.costs, ...defined(overrides?.costs) },
    risk: { ...base.risk, ...defined(overrides?.risk) },
  }
}

function defined<T extends object>(value: T | undefined): Partial<T> {
  const out: Partial<T> = {}
  if (value === undefined) return out
  for (const [k, v] of Object.entries(value))
    if (v !== undefined) (out as Record<string, unknown>)[k] = v
  return out
}

/**
 * Make a legacy risk config's slot rule explicit: no `slotOrder` means it was written before the
 * field existed, i.e. under the symbol-order rule. Returns the fields it set (empty if none).
 */
function pinLegacySlotOrder(risk: RiskConfig): ConfigChange[] {
  if (risk.slotOrder !== undefined) return []
  const changes: ConfigChange[] = [
    { field: 'engine.risk.slotOrder', from: null, to: LEGACY_SLOT_ORDER },
  ]
  risk.slotOrder = LEGACY_SLOT_ORDER
  if (risk.slotSeed === undefined) {
    risk.slotSeed = resolveSlotRule(risk).seed
    changes.push({ field: 'engine.risk.slotSeed', from: null, to: risk.slotSeed })
  }
  return changes
}

export function normalizeSymbols(symbols: readonly string[]): string[] {
  return [...new Set(symbols.map(canonicalSymbol))].sort()
}

function positiveInt(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 1)
    throw new Error(`${label} must be an integer >= 1 (got ${value})`)
  return value
}

/** Differences between an existing bot's config and the spec fields given in `opts`. */
function diffSpec(config: BotConfig, opts: StartBotOptions, strategy: Strategy): ConfigChange[] {
  const changes: ConfigChange[] = []
  const push = (field: string, from: unknown, to: unknown): void => {
    if (!sameValue(from, to)) changes.push({ field, from, to })
  }
  if (opts.params !== undefined) push('params', config.params, { ...config.params, ...opts.params })
  if (opts.symbols !== undefined) push('symbols', config.symbols, normalizeSymbols(opts.symbols))
  if (opts.config !== undefined)
    push('engine', config.engine, mergeEngine(config.engine, opts.config))
  if (opts.windowBars !== undefined) push('windowBars', config.windowBars, opts.windowBars)
  if (opts.historyBars !== undefined) push('historyBars', config.historyBars, opts.historyBars)
  push('strategy.htfIntervals', config.htfIntervals, strategy.htfIntervals ?? [])
  push('strategy.warmupBars', config.warmupBars, strategy.warmupBars)
  return changes
}

// ---------------------------------------------------------------------------
// The bot
// ---------------------------------------------------------------------------

export interface CycleReport {
  /** Base timestamps processed and base bars fed (all symbols). */
  timestamps: number
  bars: number
  catchUpBars: number
}

interface Capture {
  pos: SimPositionInfo | null
  pending: SimPendingOrderInfo | null
  trades: number
  blocked: number
}

interface RunInfo {
  running: boolean
  mode: 'loop' | 'once' | null
  pid: number | null
  startedAt: string | null
}

type BotStateCore = Omit<BotState, 'sim'>

const seriesKey = (symbol: string, interval: Interval): string => `${symbol}|${interval}`

function freshState(botId: string, now: number): BotStateCore {
  return {
    version: 1,
    botId,
    updatedAt: new Date(now).toISOString(),
    lastProcessedTime: null,
    lastBar: {},
    series: [],
    eventSeq: 0,
    eventsBytes: 0,
    counters: { cycles: 0, barsProcessed: 0, catchUpBars: 0, dataGaps: 0, errors: 0 },
    lastError: null,
  }
}

export class PaperBot {
  readonly ms: number
  private readonly series = new Map<string, LiveSeries>()
  private readonly providers = new Map<string, HtfProvider>()
  private pendingEvents: BotEvent[] = []
  private runInfo: RunInfo = { running: false, mode: null, pid: null, startedAt: null }
  private sourceCache: CandleSource | undefined

  private constructor(
    readonly paths: BotPaths,
    readonly config: BotConfig,
    readonly strategy: Strategy,
    private sim: Simulator,
    private state: BotStateCore,
    private readonly rt: ResolvedRuntime,
  ) {
    this.ms = INTERVAL_MS[config.interval]
    this.sourceCache = rt.source
  }

  get botId(): string {
    return this.config.botId
  }

  get counters(): Readonly<BotCounters> {
    return this.state.counters
  }

  get lastProcessedTime(): number | null {
    return this.state.lastProcessedTime
  }

  /** A deep copy of the simulator state (as persisted in state.json). */
  snapshot(): SimulatorState {
    return this.sim.snapshot()
  }

  /** Load the bot from disk, or create it (fetching warm-up history) when config.json is absent. */
  static async open(
    opts: StartBotOptions,
    rt: ResolvedRuntime,
  ): Promise<{ bot: PaperBot; created: boolean }> {
    const paths = botPaths(opts.botId, rt.dataDir)
    const existing = await readJsonOrNull<BotConfig>(paths.config)
    if (existing === null) return { bot: await PaperBot.create(opts, rt, paths), created: true }
    return { bot: await PaperBot.resume(existing, opts, rt, paths), created: false }
  }

  /** Re-read the committed state from disk (drops anything not yet committed). */
  static async reload(bot: PaperBot): Promise<PaperBot> {
    const config = await readJsonOrNull<BotConfig>(bot.paths.config)
    if (config === null)
      throw new Error(`Bot '${bot.botId}': config.json disappeared from ${bot.paths.dir}`)
    const fresh = await PaperBot.resume(
      config,
      { botId: bot.botId, strategy: bot.strategy },
      bot.rt,
      bot.paths,
    )
    fresh.runInfo = { ...bot.runInfo }
    return fresh
  }

  private static async create(
    opts: StartBotOptions,
    rt: ResolvedRuntime,
    paths: BotPaths,
  ): Promise<PaperBot> {
    if (opts.strategy && opts.strategyId && opts.strategy.id !== opts.strategyId) {
      throw new Error(
        `strategyId '${opts.strategyId}' does not match strategy object '${opts.strategy.id}'`,
      )
    }
    if (!opts.strategy && !opts.strategyId) {
      throw new Error(`Bot '${opts.botId}' does not exist yet: a strategy is required to create it`)
    }
    const strategy = opts.strategy ?? rt.resolveStrategy(opts.strategyId as string)
    const symbols = normalizeSymbols(opts.symbols ?? [])
    if (symbols.length === 0)
      throw new Error(`Bot '${opts.botId}' does not exist yet: symbols are required to create it`)
    const engine = paperEngineConfig(opts.config)
    const params = { ...strategy.defaultParams, ...(opts.params ?? {}) }
    const windowBars = positiveInt(
      opts.windowBars ?? defaultWindowBars(strategy.warmupBars),
      'windowBars',
    )
    if (windowBars <= strategy.warmupBars) {
      throw new Error(
        `windowBars (${windowBars}) must exceed the strategy's warmupBars (${strategy.warmupBars})`,
      )
    }
    const historyBars = positiveInt(
      opts.historyBars ?? defaultHistoryBars(strategy.warmupBars, windowBars),
      'historyBars',
    )
    const backdate = opts.backdateBars ?? 0
    if (!Number.isInteger(backdate) || backdate < 0)
      throw new Error(`backdateBars must be an integer >= 0 (got ${backdate})`)

    const now = rt.now()
    const ms = INTERVAL_MS[strategy.interval]
    // The bar forming now is the first one allowed to signal: every bar it could trade on opens
    // after its close, so no fill is ever stale.
    const tradeStart = bucketStart(now, strategy.interval) - backdate * ms
    const config: BotConfig = {
      version: 1,
      botId: opts.botId,
      paperOnly: true,
      strategyId: strategy.id,
      strategyName: strategy.name,
      interval: strategy.interval,
      htfIntervals: [...(strategy.htfIntervals ?? [])],
      warmupBars: strategy.warmupBars,
      params,
      symbols,
      exchange: opts.exchange ?? 'mexc',
      engine,
      windowBars,
      historyBars,
      createdAt: new Date(now).toISOString(),
      tradeStart,
      fillModel: PAPER_FILL_MODEL,
    }
    // Validates the strategy and engine config before anything is written.
    const sim = new Simulator({ strategy, params, config: engine, runId: opts.botId, tradeStart })
    const bot = new PaperBot(paths, config, strategy, sim, freshState(opts.botId, now), rt)
    const seeded = await bot.seedMissingSeries(now)
    await writeJsonAtomic(paths.config, config)
    bot.emit('warmup', `Warm-up: ${describeSeeded(seeded)}; trading from ${fmtTime(tradeStart)}`, {
      data: { series: seeded, tradeStart, backdateBars: backdate },
    })
    await bot.commit()
    return bot
  }

  private static async resume(
    stored: BotConfig,
    opts: StartBotOptions,
    rt: ResolvedRuntime,
    paths: BotPaths,
  ): Promise<PaperBot> {
    const botId = opts.botId
    if (stored.version !== 1 || stored.botId !== botId) {
      throw new Error(`Bot '${botId}': unsupported or mismatched config.json in ${paths.dir}`)
    }
    const hint = `Use --force-config to apply it, or a new bot id (bot reset archives this one).`
    const requestedId = opts.strategy?.id ?? opts.strategyId
    if (requestedId !== undefined && requestedId !== stored.strategyId) {
      throw new BotConfigMismatchError(
        botId,
        [{ field: 'strategyId', from: stored.strategyId, to: requestedId }],
        'A bot cannot switch strategies; use a new bot id (bot reset archives this one).',
      )
    }
    if (opts.exchange !== undefined && opts.exchange !== stored.exchange) {
      throw new BotConfigMismatchError(
        botId,
        [{ field: 'exchange', from: stored.exchange, to: opts.exchange }],
        'A bot cannot switch exchanges; use a new bot id.',
      )
    }
    const strategy = opts.strategy ?? rt.resolveStrategy(stored.strategyId)
    if (strategy.interval !== stored.interval) {
      throw new Error(
        `Bot '${botId}': strategy ${strategy.id} now runs on ${strategy.interval}, the bot was created on ${stored.interval}. Reset the bot.`,
      )
    }
    const changes = diffSpec(stored, opts, strategy)
    if (changes.length > 0 && !opts.forceConfig)
      throw new BotConfigMismatchError(botId, changes, hint)

    const now = rt.now()
    const stateFile = await readJsonOrNull<BotState>(paths.state)
    const config: BotConfig = structuredClone(stored)
    let core: BotStateCore
    let simState: SimulatorState | null
    if (stateFile === null) {
      // Crash between config.json and the first state commit: start over from the config.
      core = freshState(botId, now)
      simState = null
    } else {
      if (stateFile.version !== 1 || stateFile.botId !== botId) {
        throw new Error(`Bot '${botId}': unsupported or mismatched state.json in ${paths.dir}`)
      }
      const { sim: s, ...rest } = stateFile
      core = rest
      simState = s
    }

    // Created before RiskConfig.slotOrder existed: pin the legacy rule explicitly.
    const pinned = pinLegacySlotOrder(config.engine.risk)
    if (simState !== null) {
      pinLegacySlotOrder(simState.config.risk)
      const a = resolveSlotRule(config.engine.risk)
      const b = resolveSlotRule(simState.config.risk)
      if (a.order !== b.order || a.seed !== b.seed) {
        throw new Error(
          `Bot '${botId}': config.json (slot order ${a.order}, seed ${a.seed}) and state.json (${b.order}, seed ${b.seed}) disagree`,
        )
      }
    }

    if (changes.length > 0) {
      const next = {
        params: opts.params !== undefined ? { ...config.params, ...opts.params } : config.params,
        symbols: opts.symbols !== undefined ? normalizeSymbols(opts.symbols) : config.symbols,
        engine: opts.config !== undefined ? mergeEngine(config.engine, opts.config) : config.engine,
      }
      if (simState !== null) {
        for (const st of simState.symbols) {
          if (!next.symbols.includes(st.symbol) && (st.position !== null || st.pending !== null)) {
            throw new Error(
              `Bot '${botId}': cannot remove ${st.symbol} while it has an open position or pending order`,
            )
          }
        }
        simState.realized += next.engine.risk.initialEquity - simState.config.risk.initialEquity
        simState.params = { ...next.params }
        simState.config = structuredClone(next.engine)
      }
      config.params = next.params
      config.symbols = next.symbols
      config.engine = next.engine
      if (opts.windowBars !== undefined)
        config.windowBars = positiveInt(opts.windowBars, 'windowBars')
      if (opts.historyBars !== undefined)
        config.historyBars = positiveInt(opts.historyBars, 'historyBars')
      config.htfIntervals = [...(strategy.htfIntervals ?? [])]
      config.warmupBars = strategy.warmupBars
      if (config.windowBars <= config.warmupBars) {
        throw new Error(
          `windowBars (${config.windowBars}) must exceed warmupBars (${config.warmupBars})`,
        )
      }
    }

    const sim =
      simState === null
        ? new Simulator({
            strategy,
            params: config.params,
            config: config.engine,
            runId: botId,
            tradeStart: config.tradeStart,
          })
        : Simulator.restore(simState, strategy)
    const bot = new PaperBot(paths, config, strategy, sim, core, rt)
    core.eventsBytes = await truncateEvents(paths.events, core.eventsBytes)
    await bot.loadWindows()

    if (pinned.length > 0) {
      bot.emit(
        'config-changed',
        `Slot order pinned to '${LEGACY_SLOT_ORDER}' (legacy): the bot was created before engine.risk.slotOrder existed, so it keeps the rule its record was made with (docs/research/ENGINE-REVISIONS.md)`,
        { data: { changes: pinned, reason: 'legacy-slot-order' } },
      )
    }
    if (changes.length > 0 || pinned.length > 0) await writeJsonAtomic(paths.config, config)
    if (changes.length > 0) {
      bot.emit(
        'config-changed',
        `Config changed (--force-config): ${changes.map((c) => c.field).join(', ')}`,
        {
          data: { changes },
        },
      )
    }
    const seeded = await bot.seedMissingSeries(now)
    if (seeded.length > 0) {
      bot.emit('warmup', `Warm-up: ${describeSeeded(seeded)}`, { data: { series: seeded } })
    }
    if (changes.length > 0 || pinned.length > 0 || seeded.length > 0 || stateFile === null)
      await bot.commit()
    return bot
  }

  // -------------------------------------------------------------------------
  // Series
  // -------------------------------------------------------------------------

  private get source(): CandleSource {
    if (this.sourceCache === undefined) this.sourceCache = createSource(this.config.exchange)
    return this.sourceCache
  }

  private intervals(): Interval[] {
    return [this.config.interval, ...this.config.htfIntervals]
  }

  private base(symbol: string): LiveSeries {
    const s = this.series.get(seriesKey(symbol, this.config.interval))
    if (s === undefined)
      throw new Error(`Bot '${this.botId}': no ${this.config.interval} series for ${symbol}`)
    return s
  }

  private orderedSeries(): LiveSeries[] {
    const out: LiveSeries[] = []
    for (const symbol of this.config.symbols) {
      for (const interval of this.intervals()) {
        const s = this.series.get(seriesKey(symbol, interval))
        if (s !== undefined) out.push(s)
      }
    }
    return out
  }

  private addSeries(s: LiveSeries): void {
    this.series.set(seriesKey(s.symbol, s.interval), s)
    // Prime StrategyContext.peer, so a market filter sees every symbol from the first step after
    // a start or resume, as it does in a batch run (onBar keeps it current from then on).
    if (s.interval === this.config.interval) this.sim.observe(s.symbol, s.window)
    if (s.interval === this.config.interval && !this.providers.has(s.symbol)) {
      const symbol = s.symbol
      this.providers.set(symbol, (interval: Interval): SeriesView => {
        const h = this.series.get(seriesKey(symbol, interval))
        if (h === undefined || interval === this.config.interval) {
          throw new Error(`Bot '${this.botId}': no ${interval} series for ${symbol}`)
        }
        return { candles: h.window, index: h.window.length - 1 }
      })
    }
  }

  /** Load committed windows (sliced to the committed range recorded in state.json). */
  private async loadWindows(): Promise<void> {
    const wanted = new Set(this.config.symbols)
    for (const range of this.state.series) {
      if (!wanted.has(range.symbol) || !this.intervals().includes(range.interval)) continue
      const file = windowFile(this.paths, range.symbol, range.interval)
      const rows = (await readWindowFile(file)) ?? []
      const window =
        range.first === null || range.last === null
          ? []
          : rows.filter(
              (c) => c.openTime >= (range.first as number) && c.openTime <= (range.last as number),
            )
      if (window.length !== range.bars) {
        throw new Error(
          `Bot '${this.botId}': window file ${file} holds ${window.length} bars in the committed range, state.json expects ${range.bars}`,
        )
      }
      this.addSeries(new LiveSeries(range.symbol, range.interval, window, this.config.windowBars))
    }
  }

  /** Fetch warm-up history for every symbol/interval that has no window yet. */
  private async seedMissingSeries(
    now: number,
  ): Promise<Array<{ symbol: string; interval: Interval; bars: number }>> {
    const seeded: Array<{ symbol: string; interval: Interval; bars: number }> = []
    // Everything before `ref` is history; bars from `ref` on are fed by the cycle.
    const ref =
      this.state.lastProcessedTime !== null
        ? this.state.lastProcessedTime + this.ms
        : this.config.tradeStart
    for (const symbol of this.config.symbols) {
      for (const interval of this.intervals()) {
        if (this.series.has(seriesKey(symbol, interval))) continue
        const ms = INTERVAL_MS[interval]
        const s = new LiveSeries(symbol, interval, [], this.config.windowBars)
        const start = bucketStart(ref, interval) - this.config.historyBars * ms
        if (interval === this.config.interval) {
          const bars = await this.fetchClosed(symbol, interval, start, ref, now)
          s.seedHistory(bars.slice(-this.config.historyBars))
        } else {
          const bars = await this.fetchClosed(symbol, interval, start, now, now)
          s.seedHistory(bars.filter((c) => c.openTime + ms <= ref).slice(-this.config.historyBars))
          s.addFetched(bars.filter((c) => c.openTime + ms > ref))
        }
        this.addSeries(s)
        seeded.push({ symbol, interval, bars: s.window.length })
      }
    }
    return seeded
  }

  /** Closed bars with start <= openTime < end, ascending and unique; never a bar still forming at `now`. */
  private async fetchClosed(
    symbol: string,
    interval: Interval,
    start: number,
    end: number,
    now: number,
  ): Promise<Candle[]> {
    if (end <= start) return []
    const out: Candle[] = []
    for await (const page of this.source.pages({ symbol, interval, start, end })) {
      for (const c of page.candles) if (c.openTime >= start && c.openTime < end) out.push(c)
    }
    return normalizeClosed(out, interval, now)
  }

  /** Fetch bars after the newest known one into the series buffer. */
  private async fetchNew(s: LiveSeries, now: number): Promise<void> {
    const known = s.latestKnown
    const isBase = s.interval === this.config.interval
    const fedUntil = this.state.lastProcessedTime ?? this.config.tradeStart - this.ms
    const start =
      known !== null
        ? known + s.ms
        : bucketStart(fedUntil + this.ms, s.interval) - this.config.historyBars * s.ms
    if (start + s.ms > now) return
    const bars = await this.fetchClosed(s.symbol, s.interval, start, now, now)
    if (known === null && isBase) {
      // A symbol that had no bars yet: bars already behind the feed are history, not live bars.
      s.seedHistory(bars.filter((c) => c.openTime <= fedUntil))
      s.addFetched(bars.filter((c) => c.openTime > fedUntil))
    } else {
      s.addFetched(bars)
    }
  }

  // -------------------------------------------------------------------------
  // Cycle
  // -------------------------------------------------------------------------

  /** One poll: fetch new closed bars for every series, then feed them in global time order. */
  async cycle(signal?: AbortSignal): Promise<CycleReport> {
    const started = this.rt.now()
    this.state.counters.cycles += 1
    const all = this.orderedSeries()
    for (const s of all) await this.fetchNew(s, started)
    // A series missing its newest closed bar (the next one has closed too) is lagging: re-fetch.
    const lagging = (s: LiveSeries): boolean =>
      s.latestKnown !== null && s.latestKnown + 2 * s.ms <= started
    for (let attempt = 0; attempt < this.rt.tuning.lagRetries && !signal?.aborted; attempt++) {
      const late = all.filter(lagging)
      if (late.length === 0) break
      await this.rt.sleep(this.rt.tuning.lagRetryMs, signal)
      const now = this.rt.now()
      for (const s of late) await this.fetchNew(s, now)
    }
    return this.processBuffered(this.rt.now(), signal)
  }

  private async processBuffered(now: number, signal?: AbortSignal): Promise<CycleReport> {
    const ms = this.ms
    const symbols = this.config.symbols
    const lastT = this.state.lastProcessedTime
    if (lastT !== null) {
      for (const symbol of symbols) {
        const s = this.base(symbol)
        const late: Candle[] = []
        while (s.buffer.length > 0 && s.buffer[0].openTime <= lastT)
          late.push(s.buffer.shift() as Candle)
        if (late.length > 0) {
          this.state.counters.dataGaps += 1
          this.emit(
            'data-gap',
            `${symbol} ${this.config.interval}: ${late.length} bar(s) arrived after later bars were processed and were discarded (${fmtTime(late[0].openTime)}..${fmtTime(late[late.length - 1].openTime)})`,
            {
              symbol,
              data: {
                kind: 'late',
                interval: this.config.interval,
                bars: late.map((c) => c.openTime),
              },
            },
          )
        }
      }
    }

    const timeSet = new Set<number>()
    for (const symbol of symbols) for (const c of this.base(symbol).buffer) timeSet.add(c.openTime)
    const times = [...timeSet].sort((a, b) => a - b)
    const isCatchUp = (t: number): boolean => t + 2 * ms <= now
    const catchUpTimes = times.filter(isCatchUp)
    if (catchUpTimes.length > 0) {
      this.emit(
        'catch-up',
        `Catching up ${catchUpTimes.length} missed bar(s): ${fmtTime(catchUpTimes[0])}..${fmtTime(catchUpTimes[catchUpTimes.length - 1])}`,
        {
          catchUp: true,
          data: {
            timestamps: catchUpTimes.length,
            from: catchUpTimes[0],
            to: catchUpTimes[catchUpTimes.length - 1],
          },
        },
      )
    }

    const report: CycleReport = { timestamps: 0, bars: 0, catchUpBars: 0 }
    const slotRule = this.sim.slotRule
    let uncommitted = 0
    for (const t of times) {
      if (signal?.aborted) break
      const catchUp = isCatchUp(t)
      const due = symbols.filter((symbol) => {
        const s = this.base(symbol)
        return s.buffer.length > 0 && s.buffer[0].openTime === t
      })
      // Same order as BarFeed: who is fed first wins contended slots and notional.
      for (const symbol of orderBySlot(due, (x) => x, t, slotRule)) {
        const s = this.base(symbol)
        this.feed(symbol, s, s.buffer.shift() as Candle, catchUp)
        report.bars += 1
        this.state.counters.barsProcessed += 1
        if (catchUp) {
          report.catchUpBars += 1
          this.state.counters.catchUpBars += 1
        }
      }
      if (t >= this.config.tradeStart) this.sim.markToMarket(t + ms)
      this.state.lastProcessedTime = t
      report.timestamps += 1
      uncommitted += 1
      if (!catchUp || uncommitted >= this.rt.tuning.catchUpPersistEvery) {
        await this.commit()
        uncommitted = 0
      }
    }
    if (uncommitted > 0 || this.pendingEvents.length > 0) await this.commit()
    else await this.writeStatus()
    return report
  }

  private feed(symbol: string, s: LiveSeries, bar: Candle, catchUp: boolean): void {
    const last = s.last
    if (last !== undefined && bar.openTime !== last.openTime + s.ms)
      this.reportGap(s, last, bar, catchUp)
    const close = bar.openTime + this.ms
    for (const interval of this.config.htfIntervals) {
      this.advanceHtf(this.seriesOf(symbol, interval), close, bar.openTime, catchUp)
    }
    s.append(bar)
    const before = this.capture(symbol)
    this.sim.onBar(
      symbol,
      { candles: s.window, index: s.window.length - 1 },
      this.providers.get(symbol),
    )
    this.diff(symbol, bar, before, this.capture(symbol), catchUp)
    this.state.lastBar[symbol] = bar.openTime
  }

  private seriesOf(symbol: string, interval: Interval): LiveSeries {
    const s = this.series.get(seriesKey(symbol, interval))
    if (s === undefined) throw new Error(`Bot '${this.botId}': no ${interval} series for ${symbol}`)
    return s
  }

  /** Move HTF bars that closed by `close` into the window (BarFeed's visibility rule). */
  private advanceHtf(h: LiveSeries, close: number, barTime: number, catchUp: boolean): void {
    while (h.buffer.length > 0 && h.buffer[0].openTime + h.ms <= close) {
      const bar = h.buffer.shift() as Candle
      const last = h.last
      if (last !== undefined && bar.openTime !== last.openTime + h.ms)
        this.reportGap(h, last, bar, catchUp, barTime)
      h.append(bar)
    }
    const last = h.last
    // The HTF bar after `last` should have closed by now but hasn't arrived: the view is stale.
    if (
      last !== undefined &&
      last.openTime + 2 * h.ms <= close &&
      h.missingReported !== last.openTime + h.ms
    ) {
      h.missingReported = last.openTime + h.ms
      this.state.counters.dataGaps += 1
      this.emit(
        'data-gap',
        `${h.symbol} ${h.interval}: bar ${fmtTime(last.openTime + h.ms)} had closed but was not available; ${this.config.interval} bar ${fmtTime(barTime)} used the previous ${h.interval} bar`,
        {
          symbol: h.symbol,
          barTime,
          catchUp,
          data: { kind: 'htf-missing', interval: h.interval, missing: last.openTime + h.ms },
        },
      )
    }
  }

  private reportGap(
    s: LiveSeries,
    last: Candle,
    bar: Candle,
    catchUp: boolean,
    barTime = bar.openTime,
  ): void {
    const missing = Math.round((bar.openTime - last.openTime) / s.ms) - 1
    this.state.counters.dataGaps += 1
    this.emit(
      'data-gap',
      `${s.symbol} ${s.interval}: ${missing} bar(s) missing from the exchange (${fmtTime(last.openTime + s.ms)}..${fmtTime(bar.openTime - s.ms)}); continuing from ${fmtTime(bar.openTime)}`,
      {
        symbol: s.symbol,
        barTime,
        catchUp,
        data: {
          kind: 'missing',
          interval: s.interval,
          from: last.openTime + s.ms,
          to: bar.openTime - s.ms,
          missingBars: missing,
        },
      },
    )
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------

  emit(
    type: BotEventType,
    message: string,
    extra: {
      symbol?: string
      barTime?: number
      catchUp?: boolean
      data?: Record<string, unknown>
    } = {},
  ): BotEvent {
    this.state.eventSeq += 1
    const event: BotEvent = {
      seq: this.state.eventSeq,
      at: new Date(this.rt.now()).toISOString(),
      type,
      catchUp: extra.catchUp ?? false,
      message,
    }
    if (extra.symbol !== undefined) event.symbol = extra.symbol
    if (extra.barTime !== undefined) event.barTime = extra.barTime
    if (extra.data !== undefined) event.data = extra.data
    this.pendingEvents.push(event)
    this.rt.log(`${event.catchUp ? '[catch-up] ' : ''}${message}`)
    return event
  }

  recordError(err: unknown, context: string): void {
    const message = err instanceof Error ? err.message : String(err)
    this.state.counters.errors += 1
    this.state.lastError = {
      at: new Date(this.rt.now()).toISOString(),
      message: `${context}: ${message}`,
    }
    this.emit('error', `${context}: ${message}`, {
      data: { context, ...(err instanceof Error && err.stack ? { stack: err.stack } : {}) },
    })
  }

  private capture(symbol: string): Capture {
    return {
      pos: this.sim.openPositions.find((p) => p.symbol === symbol) ?? null,
      pending: this.sim.pendingOrders.find((o) => o.symbol === symbol) ?? null,
      trades: this.sim.trades.length,
      blocked: this.sim.blocked.length,
    }
  }

  private diff(
    symbol: string,
    bar: Candle,
    before: Capture,
    after: Capture,
    catchUp: boolean,
  ): void {
    const at = { symbol, barTime: bar.openTime, catchUp }
    const trades = after.trades > before.trades ? this.sim.trades.slice(before.trades) : []
    const blocked = after.blocked > before.blocked ? this.sim.blocked.slice(before.blocked) : []
    const filledNow = (t: { entryTime: number }): boolean => t.entryTime === bar.openTime
    for (const t of trades) if (!filledNow(t)) this.emitExit(t, at)
    const fillTrade = trades.find(filledNow)
    const fillPos = after.pos !== null && filledNow(after.pos) ? after.pos : null
    const fill = fillPos ?? fillTrade
    if (fill !== undefined) {
      const type = before.pending?.type ?? 'market'
      this.emit(
        'order-filled',
        `${symbol} ${fill.side} ${type} entry filled at ${fmtNum(fill.entryPrice)} (qty ${fmtNum(fill.qty)}, stop ${fmtNum(fill.initialStop)}${fill.target !== undefined ? `, target ${fmtNum(fill.target)}` : ''})`,
        {
          ...at,
          data: {
            side: fill.side,
            orderType: type,
            entryTime: fill.entryTime,
            entryPrice: fill.entryPrice,
            qty: fill.qty,
            stop: fill.initialStop,
            target: fill.target ?? null,
            signalTime: before.pending?.signalTime ?? null,
            tag: fill.tag ?? null,
          },
        },
      )
    }
    if (fillTrade !== undefined) this.emitExit(fillTrade, at)
    for (const b of blocked) this.emitBlocked(b, at)
    const o = after.pending
    if (o !== null && (before.pending === null || before.pending.signalTime !== o.signalTime)) {
      this.emit(
        'order-placed',
        `${symbol} ${o.side} ${o.type} order placed${o.price !== undefined ? ` at ${fmtNum(o.price)}` : ' (next open)'}, stop ${fmtNum(o.stop)}${o.target !== undefined ? `, target ${fmtNum(o.target)}` : ''}`,
        {
          ...at,
          data: {
            side: o.side,
            orderType: o.type,
            price: o.price ?? null,
            stop: o.stop,
            target: o.target ?? null,
            signalTime: o.signalTime,
            barsLeft: o.barsLeft,
            tag: o.tag ?? null,
          },
        },
      )
    }
    const p = after.pos
    if (p !== null) {
      const prev = before.pos !== null && before.pos.entryTime === p.entryTime ? before.pos : null
      const prevStop = prev !== null ? prev.stop : p.initialStop
      if (p.stop !== prevStop) {
        this.emit(
          'stop-moved',
          `${symbol} ${p.side} stop moved ${fmtNum(prevStop)} -> ${fmtNum(p.stop)} (${p.stopSource})`,
          {
            ...at,
            data: { from: prevStop, to: p.stop, source: p.stopSource },
          },
        )
      }
      if (p.closeAtNextOpen && !(prev?.closeAtNextOpen ?? false)) {
        this.emit(
          'exit-requested',
          `${symbol} ${p.side}: strategy requested an exit at the next open`,
          at,
        )
      }
    }
  }

  private emitExit(t: Trade, at: { symbol: string; barTime: number; catchUp: boolean }): void {
    this.emit(
      'position-exited',
      `${t.symbol} ${t.side} exited (${t.exitReason}) at ${fmtNum(t.exitPrice)}: ${t.rMultiple >= 0 ? '+' : ''}${t.rMultiple.toFixed(2)}R, ${t.netPnl >= 0 ? '+' : ''}${t.netPnl.toFixed(2)} net`,
      { ...at, data: { trade: t } },
    )
  }

  private emitBlocked(
    b: BlockedSignal,
    at: { symbol: string; barTime: number; catchUp: boolean },
  ): void {
    this.emit('signal-blocked', `${b.symbol} ${b.side} signal blocked: ${b.reason}`, {
      ...at,
      data: { side: b.side, reason: b.reason, time: b.time, tag: b.tag ?? null },
    })
  }

  // -------------------------------------------------------------------------
  // Persistence
  // -------------------------------------------------------------------------

  setRunInfo(info: Partial<RunInfo>): void {
    this.runInfo = { ...this.runInfo, ...info }
  }

  /** Append pending events, write changed windows, state.json, then status.json. */
  async commit(): Promise<void> {
    if (this.pendingEvents.length > 0) {
      this.state.eventsBytes += await appendEvents(this.paths.events, this.pendingEvents)
      this.pendingEvents = []
    }
    const all = [...this.series.values()]
    for (const s of all)
      if (s.changed)
        await writeWindowFile(windowFile(this.paths, s.symbol, s.interval), s.fileRows())
    this.state.series = all.map((s) => ({ symbol: s.symbol, interval: s.interval, ...s.range() }))
    this.state.updatedAt = new Date(this.rt.now()).toISOString()
    const file: BotState = { ...this.state, sim: this.sim.snapshot() }
    await writeJsonAtomic(this.paths.state, file)
    for (const s of all) s.markCommitted()
    await this.writeStatus()
  }

  async writeStatus(): Promise<void> {
    await writeJsonAtomic(this.paths.status, this.buildStatus())
  }

  buildStatus(): BotStatus {
    const config = this.config
    const trades = this.sim.trades
    const blocked = this.sim.blocked
    const initial = config.engine.risk.initialEquity
    const current = this.sim.currentEquity
    const realized = this.sim.realizedEquity
    const blockedByReason: Record<string, number> = {}
    for (const b of blocked) blockedByReason[b.reason] = (blockedByReason[b.reason] ?? 0) + 1
    const metrics = computeMetrics(trades, this.sim.equity, initial)
    const lastBars: BotStatus['lastBars'] = []
    for (const symbol of config.symbols) {
      const last = this.series.get(seriesKey(symbol, config.interval))?.last
      if (last !== undefined) lastBars.push({ symbol, openTime: last.openTime, close: last.close })
    }
    return {
      botId: config.botId,
      paperOnly: true,
      fillModel: config.fillModel,
      strategyId: config.strategyId,
      strategyName: config.strategyName,
      params: config.params,
      exchange: config.exchange,
      interval: config.interval,
      symbols: config.symbols,
      running: this.runInfo.running,
      mode: this.runInfo.mode,
      pid: this.runInfo.pid,
      heartbeatAt: new Date(this.rt.now()).toISOString(),
      startedAt: this.runInfo.startedAt,
      createdAt: config.createdAt,
      tradeStart: config.tradeStart,
      lastProcessedTime: this.state.lastProcessedTime,
      lastBars,
      equity: {
        initial,
        realized,
        current,
        unrealizedPnl: current - realized,
        returnPct: ((current - initial) / initial) * 100,
      },
      openPositions: this.sim.openPositions,
      pendingOrders: this.sim.pendingOrders,
      counts: {
        ...this.state.counters,
        trades: trades.length,
        wins: metrics.wins,
        losses: metrics.losses,
        blocked: blocked.length,
        blockedByReason,
        events: this.state.eventSeq,
      },
      metrics,
      lastError: this.state.lastError,
    }
  }
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function fmtTime(t: number): string {
  return `${new Date(t).toISOString().slice(0, 16).replace('T', ' ')}Z`
}

export function fmtNum(v: number): string {
  if (!Number.isFinite(v)) return String(v)
  const abs = Math.abs(v)
  if (abs >= 1000) return v.toFixed(2)
  if (abs >= 1) return Number(v.toPrecision(6)).toString()
  return Number(v.toPrecision(5)).toString()
}

function describeSeeded(
  seeded: ReadonlyArray<{ symbol: string; interval: Interval; bars: number }>,
): string {
  return (
    seeded.map((s) => `${s.symbol} ${s.interval} ${s.bars} bars`).join(', ') || 'nothing to seed'
  )
}
