/**
 * Data loading for a run on a point-in-time universe: every listing (segment) that is a member at
 * some time in [start, end), each as its own series keyed by its segment key (BTCUSDT, LUNAUSDT,
 * LUNAUSDT#2, …), clipped to the segment so indicators never mix two listings of a reused ticker.
 *
 *  - Warm-up: up to `warmupBars` bars of the same segment before `start` (default as loadRunData).
 *  - A segment's series runs to min(end, its last bar): positions are managed until the listing
 *    ends (the engine then holds them at the last close until the run's end, see the report).
 *  - checkData on every series; the run is refused if any fails, unless allowBadData. A listing
 *    that ends inside the window is noted (not a failure): that is a delisting or a long halt.
 *  - Members with no bar inside the window are reported in `skipped`.
 *  - dataHash over every series used, keyed `${segmentKey}:${interval}`.
 */
import type { Candle } from '@alertrade/core'
import { dataHash } from '../data/hash.js'
import { checkData } from '../data/quality.js'
import { loadCandles } from '../data/store.js'
import { formatBarTime, parseTime } from '../data/time.js'
import { INTERVAL_MS, type DataQualityReport, type Strategy } from '../types.js'
import type { UniverseDocument } from '../universe/build.js'
import { MembershipIndex } from '../universe/gate.js'
import {
  DataQualityError,
  defaultWarmupBars,
  type LoadedRunData,
  type SkippedSymbol,
} from './load.js'

export interface LoadUniverseRunDataOptions {
  /** The strategy that will run (usually already wrapped with `withUniverse`). */
  strategy: Strategy
  universe: UniverseDocument
  start: string | number
  end: string | number
  dataDir?: string
  allowBadData?: boolean
  warmupBars?: number
}

export interface LoadedUniverseRunData extends LoadedRunData {
  /** Member listings in the window (loaded or skipped). */
  universeKeys: string[]
  /** Loaded listings whose data ends inside the window (delisted or halted > 3 days). */
  endedInWindow: Array<{ key: string; lastBar: number }>
}

function lowerBound(candles: readonly Candle[], t: number): number {
  let lo = 0
  let hi = candles.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (candles[mid].openTime < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

export async function loadUniverseRunData(
  o: LoadUniverseRunDataOptions,
): Promise<LoadedUniverseRunData> {
  const { strategy, universe } = o
  const interval = strategy.interval
  if (interval !== universe.rule.interval) {
    throw new Error(
      `${strategy.id} runs on ${interval} bars; universe ${universe.id} is built from ${universe.rule.interval} data only`,
    )
  }
  if ((strategy.htfIntervals ?? []).length > 0) {
    throw new Error(
      `${strategy.id} declares higher-timeframe series (${strategy.htfIntervals?.join(', ')}); universe runs support base-interval-only strategies`,
    )
  }
  const start = parseTime(o.start, 'start')
  const end = parseTime(o.end, 'end')
  if (end <= start)
    throw new Error(`end (${String(o.end)}) must be after start (${String(o.start)})`)
  const ms = INTERVAL_MS[interval]
  const warmBars = Math.max(strategy.warmupBars, o.warmupBars ?? defaultWarmupBars(strategy))
  const keys = MembershipIndex.fromDocument(universe).keysInWindow(start, end)
  if (keys.length === 0)
    throw new Error(
      `Universe ${universe.id} has no member in [${String(o.start)}, ${String(o.end)})`,
    )
  const segments = new Map(universe.segments.map((s) => [s.key, s]))

  const data: Record<string, Candle[]> = {}
  const warmup: Record<string, number> = {}
  const skipped: SkippedSymbol[] = []
  const symbols: string[] = []
  const dataQuality: DataQualityReport[] = []
  const hashed: Record<string, Candle[]> = {}
  const endedInWindow: Array<{ key: string; lastBar: number }> = []

  for (const key of keys) {
    const seg = segments.get(key)
    if (!seg) throw new Error(`Universe ${universe.id}: member ${key} has no segment record`)
    const from = seg.first
    const to = Math.min(end, seg.last + ms)
    if (to <= from || to <= start) {
      skipped.push({
        symbol: key,
        reason: `listing ends ${formatBarTime(seg.last, interval)}, before the window`,
      })
      continue
    }
    const candles = await loadCandles({
      exchange: 'binance',
      symbol: seg.symbol,
      interval,
      start: from,
      end: to,
      dataDir: o.dataDir,
      allowResample: false,
    })
    if (
      candles.length === 0 ||
      candles[0].openTime !== seg.first ||
      candles[candles.length - 1].openTime > seg.last
    ) {
      throw new Error(
        `Universe ${universe.id}: stored ${seg.symbol} ${interval} bars no longer match listing ${key} ` +
          `(${seg.firstDate} → ${seg.lastDate}); rebuild the universe (pnpm backtest universe build)`,
      )
    }
    const firstIn = lowerBound(candles, start)
    if (firstIn >= candles.length) {
      skipped.push({
        symbol: key,
        reason: `no ${interval} bars in the window (listing ends ${seg.lastDate})`,
      })
      continue
    }
    const base = candles.slice(Math.max(0, firstIn - warmBars))
    symbols.push(key)
    data[key] = base
    warmup[key] = lowerBound(base, start)
    // A listing that starts inside the window is expected to start there.
    const report = checkData(
      base,
      { exchange: 'binance', symbol: key, interval },
      { expectedStart: Math.max(start, seg.first) },
    )
    const last = base[base.length - 1].openTime
    if (last + ms < end && seg.ended) {
      endedInWindow.push({ key, lastBar: last })
      report.problems.push(
        `listing ends ${formatBarTime(last, interval)}, before the window end ${formatBarTime(end, interval)} ` +
          '(delisted or halted > 3 days; an open position is held at the last close until the run ends)',
      )
    }
    if (seg.first < start && warmup[key] < strategy.warmupBars) {
      report.problems.push(
        `only ${warmup[key]} warm-up bars before the start (strategy needs ${strategy.warmupBars}); ` +
          `the listing cannot signal before its bar ${strategy.warmupBars}`,
      )
    }
    dataQuality.push(report)
    hashed[`${key}:${interval}`] = base
  }

  if (symbols.length === 0) {
    throw new Error(
      `${strategy.id}: no member of ${universe.id} has ${interval} data in [${String(o.start)}, ${String(o.end)}):\n` +
        skipped.map((s) => `  ${s.symbol}: ${s.reason}`).join('\n'),
    )
  }
  const badSeries = dataQuality.filter((r) => !r.ok)
  if (badSeries.length > 0 && !o.allowBadData) throw new DataQualityError(badSeries)

  return {
    strategy,
    exchange: 'binance',
    symbols,
    skipped,
    startText: typeof o.start === 'string' ? o.start : new Date(start).toISOString(),
    endText: typeof o.end === 'string' ? o.end : new Date(end).toISOString(),
    start,
    end,
    data,
    htfData: Object.fromEntries(symbols.map((s) => [s, {}])),
    warmup,
    dataQuality,
    badSeries,
    dataHash: dataHash(hashed),
    universeKeys: keys,
    endedInWindow,
  }
}
