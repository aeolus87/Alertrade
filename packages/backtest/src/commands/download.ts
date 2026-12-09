/**
 * pnpm backtest download --exchange binance --symbols BTCUSDT,ETHUSDT --intervals 1h,4h,1d --start 2017-01-01 [--end 2026-12-01]
 * pnpm backtest download --basket majors --intervals 1h --start 2019-01-01
 * pnpm backtest download --basket ten-year --intervals 1d,1w          (coinbase BTCUSD ETHUSD from 2016-12-01)
 * pnpm backtest download --exchange binance --archive --universe-candidates --intervals 1d --start 2017-08-01
 *   Binance archive (data.binance.vision) monthly zips, delisted pairs included, every universe
 *   candidate (*USDT minus the exclusions in universe/rules.ts); checksums verified, resumable,
 *   ≤ 8 requests in flight; the tail after the last archived month comes from the REST API.
 *
 * Incremental: re-running resumes after the last stored bar. A start before the listing begins
 * at the first available bar. Only closed bars are stored.
 */
import { parseArgs } from 'node:util'
import { parseIntervals, parseSymbols } from '../data/cli-args.js'
import { archiveSummaryPath, downloadArchive } from '../data/archive-download.js'
import { ARCHIVE_MAX_CONCURRENCY } from '../data/binance-archive.js'
import { downloadSeries, type DownloadEvent } from '../data/download.js'
import { BASKETS } from '../data/presets.js'
import { createSource, parseExchange } from '../data/sources.js'
import { resolveDataDir, seriesLabel } from '../data/store.js'
import { formatBarTime, parseTime } from '../data/time.js'

const USAGE = `Usage: pnpm backtest download (--symbols BTCUSDT,ETHUSDT | --basket ${Object.keys(BASKETS).join('|')})
         --intervals 1h,4h,1d --start 2017-01-01 [--end 2026-12-01] [--exchange binance|coinbase|mexc]
       pnpm backtest download --exchange binance --archive (--universe-candidates | --symbols A,B | --basket majors)
         --intervals 1d --start 2017-08-01 [--end <date>] [--concurrency ${ARCHIVE_MAX_CONCURRENCY}] [--no-tail]`

const PROGRESS_EVERY_PAGES = 25
const PROGRESS_EVERY_MS = 5_000

export async function run(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      exchange: { type: 'string' },
      symbols: { type: 'string' },
      basket: { type: 'string' },
      intervals: { type: 'string' },
      start: { type: 'string' },
      end: { type: 'string' },
      archive: { type: 'boolean' },
      'universe-candidates': { type: 'boolean' },
      concurrency: { type: 'string' },
      'no-tail': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
    allowPositionals: false,
  })
  if (values.help) {
    console.log(USAGE)
    return
  }

  const basket = values.basket === undefined ? undefined : BASKETS[values.basket]
  if (values.basket !== undefined && !basket) {
    throw new Error(
      `Unknown basket '${values.basket}' (expected ${Object.keys(BASKETS).join(', ')})`,
    )
  }
  const exchange = values.exchange
    ? parseExchange(values.exchange)
    : (basket?.exchanges[0] ?? 'binance')
  if (basket && !basket.exchanges.includes(exchange)) {
    throw new Error(
      `Basket '${values.basket}' is for ${basket.exchanges.join('/')}, not ${exchange}`,
    )
  }
  const symbols = [...new Set([...(basket?.symbols ?? []), ...parseSymbols(values.symbols)])]
  if (values['universe-candidates'] && !values.archive)
    throw new Error('--universe-candidates needs --archive')
  if (values.archive) {
    await runArchive(exchange, symbols, values)
    return
  }
  if (symbols.length === 0) throw new Error(`No symbols given.\n${USAGE}`)
  const intervals = parseIntervals(values.intervals)
  if (intervals.length === 0) throw new Error(`No intervals given.\n${USAGE}`)
  const start = values.start ?? basket?.start
  if (!start) throw new Error(`--start is required.\n${USAGE}`)
  const startMs = parseTime(start, '--start')
  const endMs = values.end === undefined ? undefined : parseTime(values.end, '--end')
  if (endMs !== undefined && endMs <= startMs) throw new Error('--end must be after --start')

  console.log(
    `Downloading ${exchange} ${symbols.length} symbol(s) × ${intervals.join(',')} from ${start}` +
      `${values.end ? ` to ${values.end}` : ''} into ${resolveDataDir()}`,
  )
  // One source for the whole run so throttling is shared across series.
  const source = createSource(exchange)
  const total = symbols.length * intervals.length
  let index = 0
  let failed = 0
  for (const symbol of symbols) {
    for (const interval of intervals) {
      index++
      const tag = `[${index}/${total}] ${exchange} ${symbol} ${interval}`
      const t0 = Date.now()
      let pages = 0
      let lastPrint = t0
      const onEvent = (event: DownloadEvent) => {
        const label = seriesLabel(event.key)
        const fmt = (t: number) => formatBarTime(t, event.key.interval)
        if (event.type === 'derive') {
          console.log(
            `${tag}: no native ${event.key.interval} candles on ${exchange}; building from ${event.from}`,
          )
        } else if (event.type === 'range') {
          console.log(`  ${label}: ${event.mode} ${fmt(event.start)} → ${fmt(event.end)}`)
        } else {
          pages++
          const { page } = event
          if (page.outOfWindow > 0) {
            console.log(
              `  ${label}: dropped ${page.outOfWindow} row(s) outside the requested window ` +
                `${fmt(page.windowStart)} → ${fmt(page.windowEnd)}`,
            )
          }
          const nowMs = Date.now()
          if (pages % PROGRESS_EVERY_PAGES === 0 || nowMs - lastPrint >= PROGRESS_EVERY_MS) {
            lastPrint = nowMs
            const reached = page.candles.length
              ? fmt(page.candles[page.candles.length - 1].openTime)
              : fmt(page.windowEnd)
            console.log(
              `  ${label}: … ${reached} (${event.fetched} bars, ${event.requests} requests)`,
            )
          }
        }
      }
      try {
        const result = await downloadSeries({
          exchange,
          symbol,
          interval,
          start: startMs,
          end: endMs,
          source,
          onEvent,
        })
        const secs = ((Date.now() - t0) / 1000).toFixed(1)
        const m = result.manifest
        if (!m) {
          console.log(
            `${tag}: no closed bars available from ${start} (${result.requests} requests, ${secs}s)`,
          )
          continue
        }
        const fmt = (t: number) => formatBarTime(t, interval)
        const derived = result.derivedFrom
          ? `, resampled from ${result.derivedFrom}` +
            (result.droppedBuckets
              ? ` (${result.droppedBuckets} incomplete bucket(s) dropped)`
              : '')
          : ''
        const status = result.added > 0 ? `+${result.added} bars` : 'up to date'
        console.log(
          `${tag}: ${status} → ${m.bars} stored (${fmt(m.first)} → ${fmt(m.last)})${derived}` +
            ` · ${result.requests} requests · ${secs}s`,
        )
      } catch (err) {
        failed++
        console.error(`${tag}: FAILED: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }
  if (failed > 0) {
    console.error(`${failed} of ${total} series failed`)
    process.exitCode = 1
  } else {
    console.log(
      `Done: ${total} series. Verify with: pnpm backtest check-data --exchange ${exchange}`,
    )
  }
}

async function runArchive(
  exchange: string,
  symbols: string[],
  values: {
    intervals?: string
    start?: string
    end?: string
    concurrency?: string
    'universe-candidates'?: boolean
    'no-tail'?: boolean
  },
): Promise<void> {
  if (exchange !== 'binance') throw new Error('--archive is only available for --exchange binance')
  if (!values['universe-candidates'] && symbols.length === 0)
    throw new Error(`--archive needs --universe-candidates, --symbols or --basket.\n${USAGE}`)
  const intervals = parseIntervals(values.intervals)
  if (intervals.length === 0) throw new Error(`No intervals given.\n${USAGE}`)
  if (!values.start) throw new Error(`--start is required.\n${USAGE}`)
  const startMs = parseTime(values.start, '--start')
  const endMs = values.end === undefined ? undefined : parseTime(values.end, '--end')
  if (endMs !== undefined && endMs <= startMs) throw new Error('--end must be after --start')
  const concurrency =
    values.concurrency === undefined ? ARCHIVE_MAX_CONCURRENCY : Number(values.concurrency)
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > ARCHIVE_MAX_CONCURRENCY)
    throw new Error(`--concurrency must be an integer in [1, ${ARCHIVE_MAX_CONCURRENCY}]`)
  let failed = 0
  for (const interval of intervals) {
    console.log(
      `Binance archive ${interval} from ${values.start}${values.end ? ` to ${values.end}` : ''} into ${resolveDataDir()} ` +
        `(${values['universe-candidates'] ? 'universe candidates' : `${symbols.length} symbol(s)`}, ≤ ${concurrency} requests in flight)`,
    )
    const summary = await downloadArchive({
      interval,
      start: startMs,
      end: endMs,
      symbols,
      universeCandidates: values['universe-candidates'] ?? false,
      concurrency,
      tail: !values['no-tail'],
      log: (line) => console.log(line),
    })
    const t = summary.totals
    const delisted = summary.symbols.filter((s) => s.delisted)
    const gapped = summary.symbols.filter((s) => s.longGaps.length > 0)
    if (summary.listing) {
      const l = summary.listing
      console.log(
        `listing: ${l.archiveSymbols} archive symbols, ${l.usdtSymbols} *USDT, ${l.candidates} candidates; excluded: ` +
          Object.entries(l.excluded)
            .map(([reason, list]) => `${reason} ${list.length} (${list.join(' ')})`)
            .join('; '),
      )
    }
    console.log(
      `${interval}: ${t.symbols} symbols, ${t.withData} with data, ${t.failed} failed · ${t.filesDownloaded} files downloaded, ` +
        `${t.filesSkipped} already stored (${t.microsecondFiles} with µs timestamps) · ${t.barsAdded} bars added · ` +
        `${t.overlapBarsVerified} overlapping bars identical to the store · latest archived month ${summary.latestArchivedMonth ?? '–'}`,
    )
    const volume = summary.symbols.filter((s) => s.volumeMismatches.length > 0)
    if (volume.length > 0) {
      console.log(
        `kept the stored bar where the archive's volume differs (prices identical; ${t.volumeMismatchesKept} bars): ` +
          volume.map((s) => `${s.symbol}[${s.volumeMismatches.join(',')}]`).join(' '),
      )
    }
    const dupes = summary.symbols.filter((s) => s.duplicateRows.length > 0)
    if (dupes.length > 0) {
      console.log(
        `dropped verbatim duplicate archive rows: ${dupes.map((s) => `${s.symbol}[${s.duplicateRows.join(',')}]`).join(' ')}`,
      )
    }
    const repaired = summary.symbols.filter((s) => (s.volumeRepaired?.length ?? 0) > 0)
    if (repaired.length > 0) {
      console.log(
        `negative (wrapped) archive volumes replaced by the REST bar (prices identical): ${repaired.map((s) => `${s.symbol}[${s.volumeRepaired?.join(',')}]`).join(' ')}`,
      )
    }
    const unrepaired = summary.symbols.filter((s) => (s.volumeUnrepaired?.length ?? 0) > 0)
    if (unrepaired.length > 0) {
      console.log(
        `NEGATIVE VOLUMES LEFT (the data check will reject these series): ${unrepaired.map((s) => `${s.symbol}[${s.volumeUnrepaired?.join('; ')}]`).join(' ')}`,
      )
    }
    console.log(
      `delisted (${delisted.length}): ${delisted.map((s) => `${s.symbol}(${s.lastBar})`).join(' ')}`,
    )
    console.log(
      `gaps > 3 days (${gapped.length}): ${gapped.map((s) => `${s.symbol}[${s.longGaps.map((g) => `${g[0]}→${g[1]}`).join(',')}]`).join(' ')}`,
    )
    for (const s of summary.symbols.filter((x) => x.status === 'failed'))
      console.error(`FAILED ${s.symbol}: ${s.error}`)
    console.log(`summary: ${archiveSummaryPath(interval)}`)
    failed += t.failed
  }
  if (failed > 0) process.exitCode = 1
}
