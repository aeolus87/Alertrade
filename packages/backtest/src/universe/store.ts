/**
 * Universe files: {dataDir}/universes/<id>.json, built from the stored 1d candles of every
 * candidate. The candidate list comes from the archive download summary
 * ({dataDir}/archive/binance-spot-1d.json, which lists every *USDT pair the archive has, delisted
 * ones included), re-classified with the current exclusion rules; a candidate the archive lists
 * but the store lacks is a hole in the universe, so the build refuses unless told otherwise.
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { archiveSummaryPath, type ArchiveDownloadSummary } from '../data/archive-download.js'
import { DataHasher } from '../data/hash.js'
import {
  listSeries,
  normalizeCandles,
  readManifest,
  readStoredRows,
  resolveDataDir,
} from '../data/store.js'
import { DAY_MS } from '../data/time.js'
import {
  assembleUniverse,
  rebalanceTimes,
  segmentStats,
  type SegmentStats,
  type UniverseDocument,
} from './build.js'
import { classifyCandidates, UNIVERSE_ID, UNIVERSE_RULE, type ExclusionReason } from './rules.js'

export const KNOWN_UNIVERSES: readonly string[] = [UNIVERSE_ID]

export function isKnownUniverse(id: string): boolean {
  return KNOWN_UNIVERSES.includes(id)
}

export function universePath(id: string, dataDir?: string): string {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`Invalid universe id '${id}'`)
  return path.join(resolveDataDir(dataDir), 'universes', `${id}.json`)
}

export interface LoadedUniverse {
  doc: UniverseDocument
  file: string
  /** sha256 of the file bytes. */
  fileSha256: string
}

export async function readUniverse(id: string, dataDir?: string): Promise<LoadedUniverse> {
  if (!isKnownUniverse(id)) {
    throw new Error(`Unknown universe '${id}' (known: ${KNOWN_UNIVERSES.join(', ')})`)
  }
  const file = universePath(id, dataDir)
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error(
        `No universe file ${file}. Build it with: pnpm backtest universe build --id ${id} ` +
          `(after: pnpm backtest download --exchange binance --archive --universe-candidates --intervals 1d --start 2017-08-01)`,
      )
    }
    throw err
  }
  const doc = JSON.parse(text) as UniverseDocument
  if (
    doc?.schemaVersion !== 1 ||
    doc.kind !== 'universe' ||
    doc.id !== id ||
    !Array.isArray(doc.quarters)
  ) {
    throw new Error(`${file} is not a version-1 universe file for '${id}'`)
  }
  return { doc, file, fileSha256: createHash('sha256').update(text).digest('hex') }
}

export async function writeUniverse(doc: UniverseDocument, dataDir?: string): Promise<string> {
  const file = universePath(doc.id, dataDir)
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, `${JSON.stringify(doc, null, 2)}\n`)
  await rename(tmp, file)
  return file
}

export interface CandidateList {
  candidates: string[]
  excluded: Partial<Record<ExclusionReason, string[]>>
  /** Candidates the archive listed with files that have no stored series (download failures). */
  missing: string[]
  /** Path of the archive summary used, or null when the store's own symbols were used. */
  listing: string | null
}

/** Candidates from the archive summary (re-classified with today's rules), or from the store. */
export async function candidateList(dataDir?: string): Promise<CandidateList> {
  const summaryFile = archiveSummaryPath('1d', dataDir)
  let all: string[]
  let failed = new Set<string>()
  let listing: string | null = null
  if (existsSync(summaryFile)) {
    const summary = JSON.parse(await readFile(summaryFile, 'utf8')) as ArchiveDownloadSummary
    listing = summaryFile
    all = [
      ...summary.symbols.map((s) => s.symbol),
      ...Object.values(summary.listing?.excluded ?? {}).flat(),
    ]
    failed = new Set(summary.symbols.filter((s) => s.status === 'failed').map((s) => s.symbol))
  } else {
    all = (await listSeries(dataDir))
      .filter((s) => s.key.exchange === 'binance' && s.key.interval === '1d')
      .map((s) => s.key.symbol)
  }
  const decisions = classifyCandidates(all)
  const excluded: Partial<Record<ExclusionReason, string[]>> = {}
  const candidates: string[] = []
  for (const d of decisions) {
    if (d.excluded === null) candidates.push(d.symbol)
    else if (d.excluded !== 'not-usdt') (excluded[d.excluded] ??= []).push(d.symbol)
  }
  const missing: string[] = []
  for (const symbol of candidates) {
    if (
      failed.has(symbol) &&
      !(await readManifest({ exchange: 'binance', symbol, interval: '1d' }, dataDir))
    ) {
      missing.push(symbol)
    }
  }
  return { candidates, excluded, missing, listing }
}

export interface BuildFromStoreOptions {
  dataDir?: string
  /** Build even when candidates are missing from the store (they are listed in the file). */
  allowMissing?: boolean
  builtAt?: string
  log?: (line: string) => void
}

/** Stream every candidate's stored 1d series through the membership computation. */
export async function buildUniverseFromStore(
  options: BuildFromStoreOptions = {},
): Promise<UniverseDocument> {
  const { dataDir } = options
  const log = options.log ?? (() => {})
  const list = await candidateList(dataDir)
  if (list.missing.length > 0 && !options.allowMissing) {
    throw new Error(
      `${list.missing.length} candidate(s) failed to download and have no stored data: ${list.missing.join(', ')}. ` +
        'Re-run the archive download (it resumes), or pass --allow-missing to build anyway (listed in the file).',
    )
  }
  const stored: Array<{ symbol: string; first: number; last: number }> = []
  for (const symbol of list.candidates) {
    const m = await readManifest({ exchange: 'binance', symbol, interval: '1d' }, dataDir)
    if (m) stored.push({ symbol, first: m.first, last: m.last })
  }
  if (stored.length === 0) throw new Error('No candidate has stored binance 1d candles')
  // DataHasher needs ascending keys (`${symbol}:1d`, the data module's dataHash order).
  const hashKey = (symbol: string) => `${symbol}:1d`
  stored.sort((a, b) =>
    hashKey(a.symbol) < hashKey(b.symbol) ? -1 : hashKey(a.symbol) > hashKey(b.symbol) ? 1 : 0,
  )
  const firstBar = Math.min(...stored.map((s) => s.first))
  const dataEnd = Math.max(...stored.map((s) => s.last + DAY_MS))
  const rebalances = rebalanceTimes(firstBar, dataEnd)
  log(
    `${UNIVERSE_ID}: ${list.candidates.length} candidates, ${stored.length} with stored 1d data; ` +
      `${rebalances.length} rebalances ${new Date(rebalances[0]).toISOString().slice(0, 10)} → ` +
      `${new Date(rebalances[rebalances.length - 1]).toISOString().slice(0, 10)}`,
  )
  const hasher = new DataHasher()
  const stats: SegmentStats[] = []
  for (const { symbol } of stored) {
    const candles = normalizeCandles(
      await readStoredRows({ exchange: 'binance', symbol, interval: '1d' }, undefined, dataDir),
    )
    hasher.add(hashKey(symbol), candles)
    stats.push(...segmentStats(symbol, candles, rebalances, UNIVERSE_RULE))
  }
  return assembleUniverse({
    stats,
    rebalances,
    dataEnd,
    symbols: stored.length,
    dataHash: hasher.digest(),
    excludedSymbols: list.excluded,
    candidateListing:
      list.listing === null ? null : path.relative(resolveDataDir(dataDir), list.listing),
    missing: list.missing,
    builtAt: options.builtAt,
  })
}
