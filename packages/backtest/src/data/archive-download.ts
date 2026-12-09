/**
 * Bulk download from the Binance archive: list symbols (optionally every universe candidate),
 * fetch each symbol's monthly zips into the store (binance-archive.ts), then fill the tail after
 * the last archived month from the REST API for pairs that were still trading, and write a summary
 * to {dataDir}/archive/binance-spot-<interval>.json (counts, delisted pairs, gaps, failures).
 */
import { mkdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { classifyCandidates, UNIVERSE_RULE, type ExclusionReason } from '../universe/rules.js'
import { INTERVAL_MS, type Interval } from '../types.js'
import {
  ARCHIVE_MAX_CONCURRENCY,
  createArchiveHttp,
  downloadArchiveSeries,
  Limiter,
  listArchiveSymbols,
  mapPool,
  monthRange,
  repairNegativeVolumes,
  type ArchiveSeriesResult,
  type VolumeRepairResult,
} from './binance-archive.js'
import { downloadSeries } from './download.js'
import { HttpClient } from './http.js'
import { createBinanceSource } from './binance.js'
import type { CandleSource } from './source.js'
import { readManifest, readStoredRows, resolveDataDir, type SeriesKey } from './store.js'
import { formatDate } from './time.js'

export interface ArchiveDownloadOptions {
  interval: Interval
  start: number
  end?: number
  /** Explicit symbols; with `universeCandidates` they are added to the candidate list. */
  symbols?: readonly string[]
  universeCandidates?: boolean
  concurrency?: number
  /** Fill bars after the last archived month from the REST API (default true). */
  tail?: boolean
  dataDir?: string
  http?: HttpClient
  restSource?: CandleSource
  listUrl?: string
  baseUrl?: string
  now?: () => number
  log?: (line: string) => void
}

export interface SymbolSummary {
  symbol: string
  status: 'ok' | 'failed' | 'no-files' | 'no-bars'
  error?: string
  listed: number
  downloaded: number
  skipped: number
  added: number
  overlap: number
  /** Dates where the stored bar was kept although the archive's volume differs. */
  volumeMismatches: string[]
  duplicateRows: string[]
  phantomBars: string[]
  microsecondFiles: number
  partialBars: string[]
  missingChecksum: string[]
  firstMonth: string | null
  lastMonth: string | null
  bars: number
  firstBar: string | null
  lastBar: string | null
  /** Gaps longer than the universe's segment gap: [first missing, last missing, missing bars]. */
  longGaps: Array<[string, string, number]>
  tail?: { added: number; error?: string }
  /** Bars whose negative (wrapped) archive volume was replaced by the REST bar (repairNegativeVolumes). */
  volumeRepaired?: string[]
  /** Negative-volume bars that could not be repaired, with the reason. */
  volumeUnrepaired?: string[]
  /** Last bar more than the segment gap before the last closed bar. */
  delisted: boolean
}

export interface ArchiveDownloadSummary {
  generatedAt: string
  interval: Interval
  start: string
  end: string | null
  listing: {
    archiveSymbols: number
    usdtSymbols: number
    excluded: Partial<Record<ExclusionReason, string[]>>
    candidates: number
  } | null
  symbols: SymbolSummary[]
  totals: {
    symbols: number
    withData: number
    failed: number
    filesDownloaded: number
    filesSkipped: number
    barsAdded: number
    overlapBarsVerified: number
    /** Overlapping bars whose stored volume was kept (archive volume differs, prices identical). */
    volumeMismatchesKept: number
    duplicateRowsDropped: number
    /** Negative (wrapped) archive volumes replaced by the REST bar, and those left. */
    negativeVolumesRepaired: number
    negativeVolumesLeft: number
    delisted: number
    withLongGaps: number
    microsecondFiles: number
  }
  latestArchivedMonth: string | null
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export async function downloadArchive(o: ArchiveDownloadOptions): Promise<ArchiveDownloadSummary> {
  const log = o.log ?? (() => {})
  const now = o.now ?? Date.now
  const concurrency = Math.min(o.concurrency ?? ARCHIVE_MAX_CONCURRENCY, ARCHIVE_MAX_CONCURRENCY)
  const http = o.http ?? createArchiveHttp()
  const limiter = new Limiter(concurrency)
  const dataDir = o.dataDir
  const ms = INTERVAL_MS[o.interval]

  let listing: ArchiveDownloadSummary['listing'] = null
  let symbols = [...new Set(o.symbols ?? [])]
  if (o.universeCandidates) {
    const all = await listArchiveSymbols(http, { listUrl: o.listUrl })
    const decisions = classifyCandidates(all)
    const excluded: Partial<Record<ExclusionReason, string[]>> = {}
    for (const d of decisions) {
      if (d.excluded === null || d.excluded === 'not-usdt') continue
      ;(excluded[d.excluded] ??= []).push(d.symbol)
    }
    const candidates = decisions.filter((d) => d.excluded === null).map((d) => d.symbol)
    listing = {
      archiveSymbols: all.length,
      usdtSymbols: decisions.filter((d) => d.excluded !== 'not-usdt').length,
      excluded,
      candidates: candidates.length,
    }
    log(
      `archive lists ${all.length} spot symbols, ${listing.usdtSymbols} against USDT; excluded ` +
        Object.entries(excluded)
          .map(([r, s]) => `${s.length} ${r}`)
          .join(', ') +
        `; ${candidates.length} candidates`,
    )
    symbols = [...new Set([...candidates, ...symbols])]
  }
  symbols.sort()
  if (symbols.length === 0) throw new Error('downloadArchive: no symbols')

  // --- archive -----------------------------------------------------------------------
  const results = new Map<string, ArchiveSeriesResult | Error>()
  let done = 0
  let files = 0
  let skippedFiles = 0
  let failed = 0
  const t0 = Date.now()
  let lastPrint = t0
  const progress = (force = false) => {
    const t = Date.now()
    if (!force && t - lastPrint < 5000) return
    lastPrint = t
    const rate = files / Math.max(1, (t - t0) / 1000)
    log(
      `[archive] ${done}/${symbols.length} symbols · ${files} files downloaded · ${skippedFiles} already stored · ` +
        `${failed} failed · ${rate.toFixed(1)} files/s`,
    )
  }
  // Symbols run 2× the request cap so the limiter always has queued work; requests stay ≤ cap.
  await mapPool(symbols, concurrency * 2, async (symbol) => {
    try {
      const r = await downloadArchiveSeries({
        symbol,
        interval: o.interval,
        start: o.start,
        end: o.end,
        http,
        limiter,
        dataDir,
        listUrl: o.listUrl,
        baseUrl: o.baseUrl,
      })
      results.set(symbol, r)
      files += r.downloaded
      skippedFiles += r.skipped
    } catch (err) {
      failed++
      results.set(symbol, err instanceof Error ? err : new Error(String(err)))
      log(`[archive] ${symbol}: FAILED: ${errorText(err)}`)
    }
    done++
    progress()
  })
  progress(true)

  let latestArchivedMonth: string | null = null
  for (const r of results.values()) {
    if (
      !(r instanceof Error) &&
      r.lastMonth &&
      (!latestArchivedMonth || r.lastMonth > latestArchivedMonth)
    )
      latestArchivedMonth = r.lastMonth
  }

  // --- tail (REST) ----------------------------------------------------------------------
  const tails = new Map<string, { added: number; error?: string }>()
  if (o.tail !== false && latestArchivedMonth !== null) {
    const latestStart = monthRange(latestArchivedMonth).start
    const source = o.restSource ?? createBinanceSource({ now })
    const trading: string[] = []
    for (const symbol of symbols) {
      const m = await readManifest({ exchange: 'binance', symbol, interval: o.interval }, dataDir)
      if (m && m.last >= latestStart) trading.push(symbol)
    }
    log(
      `[tail] ${trading.length} pair(s) traded in ${latestArchivedMonth}; filling the bars after it from the REST API`,
    )
    let k = 0
    for (const symbol of trading) {
      k++
      try {
        const r = await downloadSeries({
          exchange: 'binance',
          symbol,
          interval: o.interval,
          start: o.start,
          end: o.end,
          source,
          dataDir,
          now,
        })
        tails.set(symbol, { added: r.added })
      } catch (err) {
        tails.set(symbol, { added: 0, error: errorText(err) })
        log(`[tail] ${symbol}: FAILED: ${errorText(err)}`)
      }
      if (k % 50 === 0) log(`[tail] ${k}/${trading.length}`)
    }
  }

  // --- negative (wrapped) archive volumes ---------------------------------------------------
  const repairs = new Map<string, VolumeRepairResult>()
  {
    const source = o.restSource ?? createBinanceSource({ now })
    for (const symbol of symbols) {
      if (!(await readManifest({ exchange: 'binance', symbol, interval: o.interval }, dataDir)))
        continue
      try {
        const r = await repairNegativeVolumes({ symbol, interval: o.interval, source, dataDir })
        if (r.repaired.length || r.failed.length) {
          repairs.set(symbol, r)
          log(
            `[volume] ${symbol}: ${r.repaired.length} negative archive volume(s) replaced by the REST bar` +
              (r.failed.length
                ? `; ${r.failed.length} left: ${r.failed.map((f) => `${formatDate(f.openTime)} ${f.reason}`).join(', ')}`
                : ''),
          )
        }
      } catch (err) {
        repairs.set(symbol, { repaired: [], failed: [{ openTime: 0, reason: errorText(err) }] })
        log(`[volume] ${symbol}: FAILED: ${errorText(err)}`)
      }
    }
  }

  // --- summary ----------------------------------------------------------------------------
  const lastClosed = Math.floor(now() / ms) * ms - ms
  const summaries: SymbolSummary[] = []
  for (const symbol of symbols) {
    const r = results.get(symbol)
    const key: SeriesKey = { exchange: 'binance', symbol, interval: o.interval }
    const manifest = await readManifest(key, dataDir)
    const longGaps: Array<[string, string, number]> = []
    if (manifest) {
      const rows = await readStoredRows(key, undefined, dataDir)
      for (let i = 1; i < rows.length; i++) {
        const missing = Math.round((rows[i].openTime - rows[i - 1].openTime) / ms) - 1
        if (missing * ms > UNIVERSE_RULE.segmentGapMs) {
          longGaps.push([
            formatDate(rows[i - 1].openTime + ms),
            formatDate(rows[i].openTime - ms),
            missing,
          ])
        }
      }
    }
    const base: SymbolSummary = {
      symbol,
      status: 'ok',
      listed: 0,
      downloaded: 0,
      skipped: 0,
      added: 0,
      overlap: 0,
      volumeMismatches: [],
      duplicateRows: [],
      phantomBars: [],
      microsecondFiles: 0,
      partialBars: [],
      missingChecksum: [],
      firstMonth: null,
      lastMonth: null,
      bars: manifest?.bars ?? 0,
      firstBar: manifest ? formatDate(manifest.first) : null,
      lastBar: manifest ? formatDate(manifest.last) : null,
      longGaps,
      delisted: manifest ? manifest.last < lastClosed - UNIVERSE_RULE.segmentGapMs : false,
      ...(tails.has(symbol) ? { tail: tails.get(symbol) } : {}),
      ...(repairs.has(symbol)
        ? {
            volumeRepaired: (repairs.get(symbol) as VolumeRepairResult).repaired.map(formatDate),
            volumeUnrepaired: (repairs.get(symbol) as VolumeRepairResult).failed.map(
              (f) => `${f.openTime ? formatDate(f.openTime) : '?'}: ${f.reason}`,
            ),
          }
        : {}),
    }
    if (r instanceof Error || r === undefined) {
      summaries.push({ ...base, status: 'failed', error: r ? r.message : 'not run' })
      continue
    }
    summaries.push({
      ...base,
      status: r.listed === 0 ? 'no-files' : manifest ? 'ok' : 'no-bars',
      listed: r.listed,
      downloaded: r.downloaded,
      skipped: r.skipped,
      added: r.added,
      overlap: r.overlap,
      volumeMismatches: r.volumeMismatches.map(formatDate),
      duplicateRows: r.duplicateRows.map(formatDate),
      phantomBars: r.phantomBars.map(formatDate),
      microsecondFiles: r.microsecondFiles,
      partialBars: r.partialBars.map(formatDate),
      missingChecksum: r.missingChecksum,
      firstMonth: r.firstMonth,
      lastMonth: r.lastMonth,
    })
  }
  const summary: ArchiveDownloadSummary = {
    generatedAt: new Date(now()).toISOString(),
    interval: o.interval,
    start: formatDate(o.start),
    end: o.end === undefined ? null : formatDate(o.end),
    listing,
    symbols: summaries,
    totals: {
      symbols: summaries.length,
      withData: summaries.filter((s) => s.bars > 0).length,
      failed: summaries.filter((s) => s.status === 'failed').length,
      filesDownloaded: summaries.reduce((a, s) => a + s.downloaded, 0),
      filesSkipped: summaries.reduce((a, s) => a + s.skipped, 0),
      barsAdded: summaries.reduce((a, s) => a + s.added + (s.tail?.added ?? 0), 0),
      overlapBarsVerified: summaries.reduce((a, s) => a + s.overlap, 0),
      volumeMismatchesKept: summaries.reduce((a, s) => a + s.volumeMismatches.length, 0),
      duplicateRowsDropped: summaries.reduce((a, s) => a + s.duplicateRows.length, 0),
      negativeVolumesRepaired: summaries.reduce((a, s) => a + (s.volumeRepaired?.length ?? 0), 0),
      negativeVolumesLeft: summaries.reduce((a, s) => a + (s.volumeUnrepaired?.length ?? 0), 0),
      delisted: summaries.filter((s) => s.delisted).length,
      withLongGaps: summaries.filter((s) => s.longGaps.length > 0).length,
      microsecondFiles: summaries.reduce((a, s) => a + s.microsecondFiles, 0),
    },
    latestArchivedMonth,
  }
  await writeSummary(summary, dataDir)
  return summary
}

export function archiveSummaryPath(interval: Interval, dataDir?: string): string {
  return path.join(resolveDataDir(dataDir), 'archive', `binance-spot-${interval}.json`)
}

async function writeSummary(summary: ArchiveDownloadSummary, dataDir?: string): Promise<void> {
  const file = archiveSummaryPath(summary.interval, dataDir)
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, `${JSON.stringify(summary, null, 2)}\n`)
  await rename(tmp, file)
}
