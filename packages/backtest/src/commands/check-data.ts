/**
 * pnpm backtest check-data [--exchange binance] [--symbols BTCUSDT,ETHUSDT] [--intervals 1h,1d] [--verbose]
 *
 * One line per stored series: bars, first/last bar, missing bars, largest gap, OK/FAIL.
 * Every series is checked and printed; the exit code is 1 if any series fails.
 */
import { parseArgs } from 'node:util'
import { INTERVAL_MS } from '../types.js'
import { parseExchanges, parseIntervals, parseSymbols } from '../data/cli-args.js'
import { checkData } from '../data/quality.js'
import { listSeries, readStoredRows, resolveDataDir } from '../data/store.js'
import { formatBarTime, formatDuration } from '../data/time.js'

const USAGE =
  'Usage: pnpm backtest check-data [--exchange binance,coinbase,mexc] [--symbols BTCUSDT,...] [--intervals 1h,1d] [--verbose]'

export async function run(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      exchange: { type: 'string' },
      symbols: { type: 'string' },
      intervals: { type: 'string' },
      verbose: { type: 'boolean', short: 'v' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
    allowPositionals: false,
  })
  if (values.help) {
    console.log(USAGE)
    return
  }
  const exchanges = parseExchanges(values.exchange)
  const symbols = parseSymbols(values.symbols)
  const intervals = parseIntervals(values.intervals)

  const dataDir = resolveDataDir()
  const series = (await listSeries()).filter(
    ({ key }) =>
      (exchanges.length === 0 || exchanges.includes(key.exchange)) &&
      (symbols.length === 0 || symbols.includes(key.symbol)) &&
      (intervals.length === 0 || intervals.includes(key.interval)),
  )
  if (series.length === 0) {
    console.log(`No stored series match in ${dataDir}/candles. Run pnpm backtest download first.`)
    process.exitCode = 1
    return
  }

  const rows: Array<{ cells: string[]; ok: boolean; details: string[] }> = []
  for (const { key, manifest } of series) {
    const report = checkData(await readStoredRows(key), key)
    const fmt = (t: number) => formatBarTime(t, key.interval)
    const problems = [...report.problems]
    let ok = report.ok
    if (!manifest) {
      ok = false
      problems.unshift('year files without manifest.json (interrupted first download?)')
    } else if (
      manifest.bars !== report.bars ||
      manifest.first !== report.firstOpenTime ||
      manifest.last !== report.lastOpenTime
    ) {
      ok = false
      problems.unshift(
        `manifest disagrees with the year files (manifest: ${manifest.bars} bars ${fmt(manifest.first)} → ${fmt(manifest.last)}; ` +
          `files: ${report.bars} bars ${fmt(report.firstOpenTime)} → ${fmt(report.lastOpenTime)})`,
      )
    }
    const ms = INTERVAL_MS[key.interval]
    const expected = report.bars
      ? Math.floor((report.lastOpenTime - report.firstOpenTime) / ms) + 1
      : 0
    const pct = expected ? ((report.missingBars / expected) * 100).toFixed(2) : '0.00'
    const largest = report.gaps.reduce((max, g) => Math.max(max, g[2]), 0)
    rows.push({
      cells: [
        key.exchange,
        key.symbol,
        key.interval,
        `${report.bars} bars`,
        report.bars ? `${fmt(report.firstOpenTime)} → ${fmt(report.lastOpenTime)}` : '-',
        `missing ${report.missingBars} (${pct}%)`,
        `gaps ${report.gaps.length}`,
        `largest gap ${largest ? formatDuration(largest * ms) : '-'}`,
        ok ? 'OK' : `FAIL: ${problems[0] ?? 'unknown'}`,
      ],
      ok,
      details: problems,
    })
  }

  const widths = rows[0].cells.map((_, i) => Math.max(...rows.map((r) => r.cells[i].length)))
  for (const row of rows) {
    const line = row.cells
      .map((cell, i) => (i === row.cells.length - 1 ? cell : cell.padEnd(widths[i])))
      .join('  ')
    console.log(line)
    if (values.verbose) for (const problem of row.details) console.log(`    - ${problem}`)
  }
  const failed = rows.filter((r) => !r.ok).length
  console.log(
    `${rows.length} series checked, ${failed} failed${values.verbose ? '' : ' (use --verbose to list every gap)'}`,
  )
  if (failed > 0) process.exitCode = 1
}
