/**
 * Stage 5, cross-feed: rerun the strategy on the other exchanges' candles for the symbols both
 * feeds have, over the window both feeds cover, and compare with the primary feed restricted to
 * the same symbols and window (so portfolio rules see the same universe on both sides).
 *
 * A feed is 'not-testable' (never a failure) when it has no data for the strategy's interval (or
 * a finer one to resample from), no overlapping symbol, or a series that fails the data-quality
 * check: bad data is refused here exactly as in a normal run.
 */
import {
  DataQualityError,
  loadRunData,
  toRunBacktestOptions,
  type LoadedRunData,
} from '../runner/load.js'
import { runBacktest } from '../engine/run.js'
import { EXCHANGES } from '../data/sources.js'
import {
  INTERVAL_MS,
  type EngineConfig,
  type Exchange,
  type Params,
  type Strategy,
} from '../types.js'
import { withUniverse, type Membership } from '../universe/gate.js'
import type { CrossFeedRow } from './gates.js'

const QUOTES = ['USDT', 'USDC', 'BUSD', 'USD']

/** BTCUSDT (binance/mexc) ↔ BTCUSD (coinbase). */
export function mapSymbol(symbol: string, to: Exchange): string {
  const quote = QUOTES.find((q) => symbol.endsWith(q) && symbol.length > q.length)
  const base = quote ? symbol.slice(0, -quote.length) : symbol
  return to === 'coinbase' ? `${base}USD` : `${base}USDT`
}

function firstLine(err: unknown): string {
  if (err instanceof DataQualityError) {
    return `data quality: ${err.reports.map((r) => `${r.symbol} ${r.interval}: ${r.problems.slice(0, 2).join('; ')}`).join(' | ')}`
  }
  const message = err instanceof Error ? err.message : String(err)
  return message.split('\n').slice(0, 4).join(' ').replace(/\s+/g, ' ').trim()
}

/** First in-window bar and last bar (+1 interval) common to every symbol of a load. */
function coverage(loaded: LoadedRunData): { start: number; end: number } {
  const ms = INTERVAL_MS[loaded.strategy.interval]
  let start = loaded.start
  let end = loaded.end
  for (const symbol of loaded.symbols) {
    const candles = loaded.data[symbol]
    const first = candles[loaded.warmup[symbol]]
    if (first && first.openTime > start) start = first.openTime
    const last = candles[candles.length - 1]
    if (last && last.openTime + ms < end) end = last.openTime + ms
  }
  return { start, end }
}

export interface CrossFeedOptions {
  strategy: Strategy
  params: Params
  config: EngineConfig
  primary: Exchange
  symbols: readonly string[]
  start: number
  end: number
  dataDir?: string
  /**
   * Universe membership of the PRIMARY symbols. When set, both feeds' entries are gated by it
   * (the other feed's symbol is mapped back to the primary one), so both see the same universe.
   * `strategy` must then be the ungated strategy.
   */
  membership?: Membership
}

export interface CrossFeedResult {
  rows: CrossFeedRow[]
  dataHashes: Record<string, string>
}

export async function runCrossFeed(options: CrossFeedOptions): Promise<CrossFeedResult> {
  const { params, config, primary } = options
  const raw = options.strategy
  const gate = (keyOf?: (symbol: string) => string): Strategy =>
    options.membership ? withUniverse(raw, options.membership, { keyOf }) : raw
  const strategy = gate()
  const rows: CrossFeedRow[] = []
  const dataHashes: Record<string, string> = {}
  for (const exchange of EXCHANGES.filter((e) => e !== primary)) {
    const mapping = options.symbols.map((s) => ({ primary: s, feed: mapSymbol(s, exchange) }))
    const toPrimary = new Map(mapping.map((m) => [m.feed, m.primary]))
    const feedStrategy = gate((s) => toPrimary.get(s) ?? s)
    let feedLoaded: LoadedRunData
    try {
      feedLoaded = await loadRunData({
        strategy: feedStrategy,
        exchange,
        symbols: [...new Set(mapping.map((m) => m.feed))],
        start: options.start,
        end: options.end,
        dataDir: options.dataDir,
      })
    } catch (err) {
      rows.push({ exchange, status: 'not-testable', reason: firstLine(err), symbols: [] })
      continue
    }
    const overlap = mapping.filter((m) => feedLoaded.symbols.includes(m.feed))
    if (overlap.length === 0) {
      rows.push({ exchange, status: 'not-testable', reason: 'no overlapping symbol', symbols: [] })
      continue
    }
    let primaryLoaded: LoadedRunData
    let symbols: Array<{ primary: string; feed: string }>
    let narrowed: string | undefined
    try {
      primaryLoaded = await loadRunData({
        strategy,
        exchange: primary,
        symbols: overlap.map((m) => m.primary),
        start: options.start,
        end: options.end,
        dataDir: options.dataDir,
      })
      symbols = overlap.filter((m) => primaryLoaded.symbols.includes(m.primary))
      if (symbols.length === 0) {
        rows.push({
          exchange,
          status: 'not-testable',
          reason: `no overlapping symbol with ${primary} data`,
          symbols: [],
        })
        continue
      }
      // Restrict both sides to the window both feeds cover.
      const a = coverage(primaryLoaded)
      const b = coverage(feedLoaded)
      const start = Math.max(a.start, b.start)
      const end = Math.min(a.end, b.end)
      if (end <= start) {
        rows.push({ exchange, status: 'not-testable', reason: 'no overlapping window', symbols })
        continue
      }
      if (start !== options.start || end !== options.end || symbols.length !== overlap.length) {
        const reload = (ex: Exchange, syms: string[]) =>
          loadRunData({
            strategy: ex === primary ? strategy : feedStrategy,
            exchange: ex,
            symbols: syms,
            start,
            end,
            dataDir: options.dataDir,
          })
        primaryLoaded = await reload(
          primary,
          symbols.map((m) => m.primary),
        )
        feedLoaded = await reload(
          exchange,
          symbols.map((m) => m.feed),
        )
      }
      if (start !== options.start || end !== options.end) {
        narrowed = `window narrowed to the common coverage ${new Date(start).toISOString().slice(0, 10)} → ${new Date(end).toISOString().slice(0, 10)}`
      }
    } catch (err) {
      rows.push({ exchange, status: 'not-testable', reason: firstLine(err), symbols: overlap })
      continue
    }
    const p = runBacktest(toRunBacktestOptions(primaryLoaded, config, params))
    const f = runBacktest(toRunBacktestOptions(feedLoaded, config, params))
    dataHashes[`${primary}:cross-feed:${symbols.map((m) => m.primary).join(',')}`] =
      primaryLoaded.dataHash
    dataHashes[`${exchange}:cross-feed:${symbols.map((m) => m.feed).join(',')}`] =
      feedLoaded.dataHash
    rows.push({
      exchange,
      status: 'tested',
      reason: narrowed,
      symbols,
      primary: {
        trades: p.metrics.trades,
        expectancyR: p.metrics.expectancyR,
        dataHash: primaryLoaded.dataHash,
      },
      feed: {
        trades: f.metrics.trades,
        expectancyR: f.metrics.expectancyR,
        dataHash: feedLoaded.dataHash,
      },
    })
  }
  return { rows, dataHashes }
}
