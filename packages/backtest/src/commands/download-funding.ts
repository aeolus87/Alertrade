/**
 * pnpm backtest download-funding (--symbols BTCUSDT,ETHUSDT | --universe binance-top30-pit)
 *
 * Downloads Binance USDⓈ-M perpetual funding-rate history (monthly archive zips, SHA-256
 * checked) into data/funding/binance-um/<PERP>.json. With --universe, every spot symbol that was
 * ever a member is mapped to its perpetual (itself, else a 1000× contract); symbols with no
 * perpetual are listed, not fatal. Prints coverage only, no return statistics.
 */
import { parseArgs } from 'node:util'
import {
  createArchiveHttp,
  Limiter,
  mapPool,
  ARCHIVE_MAX_CONCURRENCY,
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
import { parseSegmentKey } from '../universe/segments.js'
import { readUniverse } from '../universe/store.js'

const USAGE = `Usage: pnpm backtest download-funding (--symbols A,B | --universe <id>) [--concurrency 4] [--data-dir <dir>]`

export async function run(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      symbols: { type: 'string' },
      universe: { type: 'string' },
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
  if (!Number.isInteger(concurrency) || concurrency < 1)
    throw new Error('--concurrency must be >= 1')
  const dataDir = values['data-dir']

  let spot: string[]
  if (values.universe) {
    const u = await readUniverse(values.universe, dataDir)
    const keys = new Set<string>()
    for (const q of u.doc.quarters) for (const m of q.members) keys.add(m.key)
    spot = [...new Set([...keys].map((k) => parseSegmentKey(k).symbol))].sort()
  } else {
    spot = values
      .symbols!.split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
  }

  const http = createArchiveHttp()
  const available = new Set(await listFundingSymbols(http))
  const plan: Array<{ spot: string; perp: string }> = []
  const noPerp: string[] = []
  for (const s of spot) {
    const perp = perpCandidates(s).find((c) => available.has(c))
    if (perp) plan.push({ spot: s, perp })
    else noPerp.push(s)
  }
  console.warn(
    `${spot.length} spot symbols → ${plan.length} perpetuals; ${noPerp.length} without one`,
  )

  const limiter = new Limiter(concurrency)
  let bytes = 0
  let fetched = 0
  const rows = await mapPool(plan, 2, async ({ spot: s, perp }) => {
    const { files, missingChecksum } = await listFundingFiles(http, perp)
    const prev = await readFunding(perp, dataDir)
    const todo = files.filter((f) => prev?.months[f.month] === undefined)
    const months = await Promise.all(todo.map((f) => fetchFundingMonth(http, f, limiter)))
    for (const f of todo) bytes += f.size
    fetched += todo.length
    const doc = mergeFunding(
      prev,
      perp,
      months.map((m) => ({ month: m.file.month, sha256: m.sha256, points: m.points })),
    )
    await writeFunding(doc, dataDir)
    const first = doc.points[0]
    const last = doc.points.at(-1)
    const monthList = Object.keys(doc.months).sort()
    const gaps: string[] = []
    for (let i = 1; i < monthList.length; i++) {
      const [y0, m0] = monthList[i - 1].split('-').map(Number)
      const expected = new Date(Date.UTC(y0, m0, 1)).toISOString().slice(0, 7)
      if (monthList[i] !== expected) gaps.push(`${expected}..${monthList[i]}`)
    }
    return {
      spot: s,
      perp,
      months: monthList.length,
      points: doc.points.length,
      first: first ? new Date(first.time).toISOString().slice(0, 10) : '-',
      last: last ? new Date(last.time).toISOString().slice(0, 10) : '-',
      gaps,
      missingChecksum,
      intervals: [...new Set(doc.points.map((p) => p.intervalHours))].sort((a, b) => a - b),
    }
  })

  for (const r of rows) {
    console.log(
      `${r.spot.padEnd(12)} ${r.perp.padEnd(14)} ${r.first} → ${r.last}  ${String(r.months).padStart(3)} months  ${String(r.points).padStart(5)} points  interval ${r.intervals.join('/')}h` +
        (r.gaps.length ? `  GAPS ${r.gaps.join(', ')}` : '') +
        (r.missingChecksum.length ? `  no checksum: ${r.missingChecksum.join(', ')}` : ''),
    )
  }
  if (noPerp.length) console.log(`no perpetual: ${noPerp.join(', ')}`)
  console.log(
    `downloaded ${fetched} month files (${(bytes / 1024).toFixed(0)} KB) in ${http.requests} requests`,
  )
}
