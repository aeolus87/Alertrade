/**
 * pnpm backtest download-perp (--symbols BTCUSDT,ETHUSDT | --universe binance-top30-pit)
 *                             [--data funding,klines]
 *
 * Downloads Binance USDⓈ-M perpetual data from the public monthly archive (SHA-256 checked):
 *  - funding: funding-rate history → data/funding/binance-um/<PERP>.json
 *  - klines:  daily perp candles   → data/perp/binance-um/1d/<PERP>.json
 * With --universe, every spot symbol that was ever a member is mapped to its perpetual (itself,
 * else a 1000× contract); symbols with no perpetual are listed, not fatal. Prints coverage only,
 * no return statistics.
 */
import { parseArgs } from 'node:util'
import {
  ARCHIVE_MAX_CONCURRENCY,
  createArchiveHttp,
  Limiter,
  mapPool,
} from '../data/binance-archive.js'
import {
  fetchFundingMonth,
  listFundingFiles,
  listFundingSymbols,
  mergeFunding,
  perpCandidates,
  readFunding,
  writeFunding,
} from '../data/funding.js'
import type { HttpClient } from '../data/http.js'
import {
  fetchPerpKlineMonth,
  listPerpKlineFiles,
  listPerpKlineSymbols,
  mergePerpKlines,
  readPerpKlines,
  writePerpKlines,
} from '../data/perp-klines.js'
import { parseSegmentKey } from '../universe/segments.js'
import { readUniverse } from '../universe/store.js'

const USAGE = `Usage: pnpm backtest download-perp (--symbols A,B | --universe <id>) [--data funding,klines]
                                  [--concurrency 4] [--data-dir <dir>]`

interface Coverage {
  months: string[]
  first: number | null
  last: number | null
  count: number
  note: string
}

interface Dataset {
  name: 'funding' | 'klines'
  listSymbols(http: HttpClient): Promise<string[]>
  /** Download months not stored yet, merge, write; returns coverage and bytes fetched. */
  sync(
    http: HttpClient,
    perp: string,
    limiter: Limiter,
    dataDir: string | undefined,
  ): Promise<{ coverage: Coverage; fetched: number; bytes: number; missingChecksum: string[] }>
}

const funding: Dataset = {
  name: 'funding',
  listSymbols: (http) => listFundingSymbols(http),
  async sync(http, perp, limiter, dataDir) {
    const { files, missingChecksum } = await listFundingFiles(http, perp)
    const prev = await readFunding(perp, dataDir)
    const todo = files.filter((f) => prev?.months[f.month] === undefined)
    const months = await Promise.all(todo.map((f) => fetchFundingMonth(http, f, limiter)))
    const doc = mergeFunding(
      prev,
      perp,
      months.map((m) => ({ month: m.file.month, sha256: m.sha256, points: m.points })),
    )
    await writeFunding(doc, dataDir)
    const intervals = [...new Set(doc.points.map((p) => p.intervalHours))].sort((a, b) => a - b)
    return {
      coverage: {
        months: Object.keys(doc.months).sort(),
        first: doc.points[0]?.time ?? null,
        last: doc.points.at(-1)?.time ?? null,
        count: doc.points.length,
        note: `interval ${intervals.join('/')}h`,
      },
      fetched: todo.length,
      bytes: todo.reduce((s, f) => s + f.size, 0),
      missingChecksum,
    }
  },
}

const klines: Dataset = {
  name: 'klines',
  listSymbols: (http) => listPerpKlineSymbols(http),
  async sync(http, perp, limiter, dataDir) {
    const { files, missingChecksum } = await listPerpKlineFiles(http, perp)
    const prev = await readPerpKlines(perp, dataDir)
    const todo = files.filter((f) => prev?.months[f.month] === undefined)
    const months = await Promise.all(todo.map((f) => fetchPerpKlineMonth(http, f, limiter)))
    const doc = mergePerpKlines(
      prev,
      perp,
      months.map((m) => ({ month: m.file.month, sha256: m.sha256, candles: m.candles })),
    )
    await writePerpKlines(doc, dataDir)
    const partial = months.reduce((s, m) => s + m.partialBars.length, 0)
    const D = 86_400_000
    let missingDays = 0
    for (let i = 1; i < doc.candles.length; i++) {
      missingDays += Math.max(0, (doc.candles[i].openTime - doc.candles[i - 1].openTime) / D - 1)
    }
    return {
      coverage: {
        months: Object.keys(doc.months).sort(),
        first: doc.candles[0]?.openTime ?? null,
        last: doc.candles.at(-1)?.openTime ?? null,
        count: doc.candles.length,
        note: `missing days ${missingDays}${partial ? `, partial bars ${partial}` : ''}`,
      },
      fetched: todo.length,
      bytes: todo.reduce((s, f) => s + f.size, 0),
      missingChecksum,
    }
  },
}

function monthGaps(months: readonly string[]): string[] {
  const gaps: string[] = []
  for (let i = 1; i < months.length; i++) {
    const [y, m] = months[i - 1].split('-').map(Number)
    const expected = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7)
    if (months[i] !== expected) gaps.push(`${expected}..${months[i]}`)
  }
  return gaps
}

const day = (t: number | null) => (t === null ? '-' : new Date(t).toISOString().slice(0, 10))

export async function run(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      symbols: { type: 'string' },
      universe: { type: 'string' },
      data: { type: 'string' },
      concurrency: { type: 'string' },
      'data-dir': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help || (!values.symbols && !values.universe)) {
    console.log(USAGE)
    return
  }
  const concurrency = Math.min(
    ARCHIVE_MAX_CONCURRENCY,
    values.concurrency === undefined ? 4 : Number(values.concurrency),
  )
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error('--concurrency must be >= 1')
  }
  const wanted = (values.data ?? 'funding,klines').split(',').map((s) => s.trim())
  const datasets = [funding, klines].filter((d) => wanted.includes(d.name))
  if (datasets.length !== wanted.length) throw new Error('--data takes funding and/or klines')
  const dataDir = values['data-dir']

  let spot: string[]
  if (values.universe) {
    const u = await readUniverse(values.universe, dataDir)
    const keys = new Set<string>()
    for (const q of u.doc.quarters) for (const m of q.members) keys.add(m.key)
    spot = [...new Set([...keys].map((k) => parseSegmentKey(k).symbol))].sort()
  } else {
    spot = (values.symbols ?? '')
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
  }

  const http = createArchiveHttp()
  const limiter = new Limiter(concurrency)
  for (const ds of datasets) {
    const available = new Set(await ds.listSymbols(http))
    const plan: Array<{ spot: string; perp: string }> = []
    const noPerp: string[] = []
    for (const s of spot) {
      const perp = perpCandidates(s).find((c) => available.has(c))
      if (perp) plan.push({ spot: s, perp })
      else noPerp.push(s)
    }
    console.warn(
      `${ds.name}: ${spot.length} spot symbols → ${plan.length} perpetuals; ${noPerp.length} without one`,
    )
    let fetched = 0
    let bytes = 0
    const rows = await mapPool(plan, 2, async ({ spot: s, perp }) => {
      const r = await ds.sync(http, perp, limiter, dataDir)
      fetched += r.fetched
      bytes += r.bytes
      return { spot: s, perp, ...r }
    })
    for (const r of rows) {
      const gaps = monthGaps(r.coverage.months)
      console.log(
        `${ds.name.padEnd(7)} ${r.spot.padEnd(12)} ${r.perp.padEnd(14)} ${day(r.coverage.first)} → ${day(r.coverage.last)}  ` +
          `${String(r.coverage.months.length).padStart(3)} months  ${String(r.coverage.count).padStart(5)} rows  ${r.coverage.note}` +
          (gaps.length ? `  GAPS ${gaps.join(', ')}` : '') +
          (r.missingChecksum.length ? `  no checksum: ${r.missingChecksum.join(', ')}` : ''),
      )
    }
    if (noPerp.length) console.log(`${ds.name}: no perpetual: ${noPerp.join(', ')}`)
    console.log(`${ds.name}: downloaded ${fetched} month files (${(bytes / 1024).toFixed(0)} KB)`)
  }
  console.log(`${http.requests} requests in total`)
}
