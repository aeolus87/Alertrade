/**
 * Forward arena leaderboard (PAPER ONLY): every bot in the pre-registered roster
 * (docs/research/specs/ARENA-01.json) against BTC buy-and-hold, BTC above its 200-day average and
 * its own coins held, on the same forward window, with the pre-registered verdict rules
 * (docs/research/FORWARD-ARENA.md). Reads the bots' committed state; it never trades or tunes.
 *
 * pnpm backtest arena [--spec <file>] [--json] [--no-doc] [--doc <file>] [--data-dir <dir>]
 */
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { equalWeightCurve, holdCurve, trendCurve, type CurveStats } from '../arena/benchmarks.js'
import {
  botStatsAt,
  DAY_MS,
  decide,
  utcMs,
  type ArenaEntry,
  type ArenaSpec,
  type BenchmarkSet,
  type BotWindowStats,
  type Verdict,
} from '../arena/evaluate.js'
import { readBotStatus } from '../paper/run.js'
import { botPaths, readJsonOrNull, readWindowFile, windowFile } from '../paper/store.js'
import type { BotConfig, BotState } from '../paper/types.js'
import { INTERVAL_MS, type Candle } from '../types.js'
import { resolveSpecsDir } from '../validate/specs.js'

const USAGE = `Usage: pnpm backtest arena [options]   (PAPER TRADING ONLY)
  --spec <file>      one arena spec (default: every docs/research/specs/ARENA-NN.json)
  --doc <file>       markdown copy, with --spec (default <repo>/docs/research/ARENA.md for
                     ARENA-01, <repo>/docs/research/<ID>.md for later arenas)
  --no-doc           do not write the markdown copy
  --json             print the report as JSON
  --data-dir <dir>   data root holding paper/<botId> (default <repo>/data)
  -h, --help         this help`

export interface ArenaRow {
  entry: ArenaEntry
  status: 'ok' | 'missing'
  exchange: string | null
  interval: string | null
  symbols: number
  processAlive: boolean
  /** Close of the last processed bar (ms), or null before the first forward bar. */
  asOf: number | null
  bot: BotWindowStats | null
  bench: BenchmarkSet | null
  verdict: Verdict | null
  note: string | null
}

export interface ArenaReport {
  generatedAt: string
  spec: ArenaSpec
  benchmarkSource: string
  rows: ArenaRow[]
}

export async function run(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      spec: { type: 'string' },
      doc: { type: 'string' },
      'no-doc': { type: 'boolean' },
      json: { type: 'boolean' },
      'data-dir': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
    allowPositionals: false,
  })
  if (values.help) {
    console.log(USAGE)
    return
  }
  if (values.doc !== undefined && values.spec === undefined)
    throw new Error('--doc needs --spec (without --spec every arena writes its own file)')
  const specsDir = resolveSpecsDir()
  const specFiles =
    values.spec !== undefined
      ? [values.spec]
      : (await readdir(specsDir))
          .filter((f) => /^ARENA-\d+\.json$/.test(f))
          .sort()
          .map((f) => path.join(specsDir, f))
  const reports: ArenaReport[] = []
  for (const specFile of specFiles) {
    const spec = JSON.parse(await readFile(specFile, 'utf8')) as ArenaSpec
    const report = await buildArenaReport(spec, { dataDir: values['data-dir'] })
    reports.push(report)
    const md = formatArena(report)
    if (!values.json) console.log(md)
    if (!values['no-doc']) {
      const doc = values.doc ?? path.join(path.dirname(specsDir), arenaDocName(spec.id))
      await writeFile(doc, md)
      if (!values.json) console.log(`Wrote ${doc}\n`)
    }
  }
  if (values.json) console.log(JSON.stringify(reports, null, 2))
}

/** ARENA-01 keeps docs/research/ARENA.md; later arenas get docs/research/<id>.md. */
export function arenaDocName(id: string): string {
  return id === 'ARENA-01' ? 'ARENA.md' : `${id}.md`
}

async function loadBot(
  botId: string,
  dataDir: string | undefined,
): Promise<{ config: BotConfig; state: BotState } | null> {
  const paths = botPaths(botId, dataDir)
  const config = await readJsonOrNull<BotConfig>(paths.config)
  const state = await readJsonOrNull<BotState>(paths.state)
  return config === null || state === null ? null : { config, state }
}

async function readSeries(
  botId: string,
  symbol: string,
  interval: BotConfig['interval'],
  dataDir: string | undefined,
): Promise<Candle[] | null> {
  return readWindowFile(windowFile(botPaths(botId, dataDir), symbol, interval))
}

/** BTCUSDT 1d candles: the spec's benchmark bot first, else any roster bot on 1d holding BTC. */
async function benchmarkCandles(
  spec: ArenaSpec,
  dataDir: string | undefined,
): Promise<{ candles: Candle[] | null; source: string }> {
  const order = [spec.benchmarkBot, ...spec.roster.map((r) => r.botId)]
  for (const botId of [...new Set(order)]) {
    const bot = await loadBot(botId, dataDir)
    if (bot === null || bot.config.interval !== '1d' || !bot.config.symbols.includes('BTCUSDT'))
      continue
    const candles = await readSeries(botId, 'BTCUSDT', '1d', dataDir)
    if (candles !== null && candles.length > 0) {
      const tag = botId === spec.benchmarkBot ? '' : ' (FALLBACK: benchmark bot unavailable)'
      return { candles, source: `${bot.config.exchange} BTCUSDT 1d stored by ${botId}${tag}` }
    }
  }
  return { candles: null, source: 'unavailable (no 1d bot holding BTCUSDT)' }
}

export async function buildArenaReport(
  spec: ArenaSpec,
  opts: { dataDir?: string; now?: Date } = {},
): Promise<ArenaReport> {
  const { rules } = spec
  const start = utcMs(rules.start)
  const costs = rules.benchmarkCosts
  const { candles: btc, source } = await benchmarkCandles(spec, opts.dataDir)
  const rows: ArenaRow[] = []

  for (const entry of spec.roster) {
    const bot = await loadBot(entry.botId, opts.dataDir)
    if (bot === null) {
      rows.push({
        entry,
        status: 'missing',
        exchange: null,
        interval: null,
        symbols: 0,
        processAlive: false,
        asOf: null,
        bot: null,
        bench: null,
        verdict: null,
        note: null,
      })
      continue
    }
    const { config, state } = bot
    const ms = INTERVAL_MS[config.interval]
    const status = await readBotStatus(entry.botId, { dataDir: opts.dataDir })
    const series: Candle[][] = []
    for (const symbol of config.symbols) {
      const c = await readSeries(entry.botId, symbol, config.interval, opts.dataDir)
      if (c !== null) series.push(c)
    }
    const initial = state.sim.config.risk.initialEquity
    // The bot's own window: from the arena start, or later if the bot started trading later.
    const from = Math.max(start, config.tradeStart)
    const at = (end: number): { bot: BotWindowStats; bench: BenchmarkSet } => ({
      bot: botStatsAt(state.sim.trades, state.sim.equity, initial, from, end),
      bench: {
        btcHold: btc === null ? null : holdCurve(btc, from, end, DAY_MS, costs),
        btcTrend: btc === null ? null : trendCurve(btc, from, end, rules.trendSmaDays, costs),
        ownCoins: equalWeightCurve(series, from, end, ms, costs),
      },
    })
    const asOf = state.lastProcessedTime === null ? null : state.lastProcessedTime + ms
    const notes: string[] = []
    if (config.tradeStart !== start)
      notes.push(`trades from ${new Date(config.tradeStart).toISOString().slice(0, 16)}Z`)
    if (config.strategyId !== entry.strategyId)
      notes.push(`strategy ${config.strategyId} != roster ${entry.strategyId}`)
    const live = asOf !== null && asOf > from
    const current = live ? at(asOf) : null
    rows.push({
      entry,
      status: 'ok',
      exchange: config.exchange,
      interval: config.interval,
      symbols: config.symbols.length,
      processAlive: status?.processAlive ?? false,
      asOf,
      bot: current?.bot ?? null,
      bench: current?.bench ?? null,
      verdict: live ? decide(asOf, rules, at) : null,
      note: notes.length > 0 ? notes.join('; ') : null,
    })
  }

  rows.sort((a, b) => {
    const ra = a.bot?.returnPct ?? -Infinity
    const rb = b.bot?.returnPct ?? -Infinity
    if (rb !== ra) return rb - ra
    return (a.bot?.maxDrawdownPct ?? Infinity) - (b.bot?.maxDrawdownPct ?? Infinity)
  })
  return {
    generatedAt: (opts.now ?? new Date()).toISOString(),
    spec,
    benchmarkSource: source,
    rows,
  }
}

const pct = (v: number): string => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`
const bench = (c: CurveStats | null | undefined): string => (c ? pct(c.returnPct) : 'n/a')

function dayLabel(row: ArenaRow, totalDays: number): string {
  if (row.bot === null) return '0'
  return row.bot.days <= totalDays ? `${row.bot.days}/${totalDays}` : String(row.bot.days)
}

function statusLabel(row: ArenaRow): string {
  if (row.status === 'missing') return 'missing'
  const v = row.verdict
  const proc = row.processAlive ? '' : ' (process down)'
  if (v === null) return `waiting for first bar${proc}`
  return `${v.state}${proc}`
}

export function formatArena(report: ArenaReport): string {
  const { spec, rows } = report
  const r = spec.rules
  const totalDays = Math.round((utcMs(r.verdict) - utcMs(r.start)) / DAY_MS)
  const lines: string[] = []
  lines.push(`# Forward arena (${spec.id})`)
  lines.push('')
  lines.push(
    `Generated ${report.generatedAt} · **PAPER ONLY** · forward window from ${r.start} · interim ${r.interim} (report only) · verdict ${r.verdict} · extension ${r.extension} if under ${r.minTrades} trades`,
  )
  lines.push('')
  lines.push(
    `Pre-registered in [FORWARD-ARENA.md](FORWARD-ARENA.md) and [specs/${spec.id}.json](specs/${spec.id}.json). Ranked by return so far, marked to market. Benchmarks run over each bot's own window with the same entry costs (${r.benchmarkCosts.feePct}% fee + ${r.benchmarkCosts.slippageBps} bps). BTC prices: ${report.benchmarkSource}.`,
  )
  lines.push('')
  lines.push(
    '| # | Bot | Strategy | Role | Feed | Day | Trades (W/L) | Return | Max DD | Avg R | BTC hold | BTC trend | Own coins held | Status |',
  )
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|')
  rows.forEach((row, i) => {
    const b = row.bot
    lines.push(
      [
        '',
        String(i + 1),
        row.entry.botId,
        row.entry.strategyId,
        row.entry.role,
        row.status === 'ok' ? `${row.exchange} ${row.interval} ×${row.symbols}` : '—',
        dayLabel(row, totalDays),
        b ? `${b.trades} (${b.wins}/${b.trades - b.wins})` : '0',
        b ? pct(b.returnPct) : '+0.00%',
        b ? `${b.maxDrawdownPct.toFixed(1)}%` : '0.0%',
        b && b.trades > 0 ? `${b.expectancyR >= 0 ? '+' : ''}${b.expectancyR.toFixed(2)}R` : '—',
        bench(row.bench?.btcHold),
        bench(row.bench?.btcTrend),
        bench(row.bench?.ownCoins),
        statusLabel(row),
        '',
      ]
        .join(' | ')
        .trim(),
    )
  })
  lines.push('')
  lines.push('## Checks if judged on the latest closed bar')
  lines.push('')
  lines.push(
    `A bot passes on ${r.verdict} only if all hold on [${r.start}, ${r.verdict}): at least ${r.minTrades} closed trades; return > 0; return above BTC hold, BTC trend (BTC only while above its ${r.trendSmaDays}-day average) and its own coins held; max drawdown below ${r.killDrawdownPct}% and no worse than BTC hold. A drawdown of ${r.killDrawdownPct}% or more fails a bot at any time. Until the verdict date nothing here is a result.`,
  )
  lines.push('')
  for (const row of rows) {
    const v = row.verdict
    let text: string
    if (row.status === 'missing') text = 'bot not found'
    else if (v === null) text = 'no closed forward bar yet'
    else if (v.state === 'PASS') text = `PASS on ${new Date(v.judgedAt).toISOString().slice(0, 10)}`
    else if (v.reasons.length === 0) text = 'all checks would pass'
    else text = v.reasons.join('; ')
    const note = row.note ? ` (${row.note})` : ''
    lines.push(`- **${row.entry.botId}** (${row.entry.role}): ${text}${note}`)
  }
  lines.push('')
  lines.push('## Roster')
  lines.push('')
  for (const e of spec.roster)
    lines.push(`- **${e.botId}** — ${e.strategyId}, ${e.role}: ${e.note}`)
  lines.push('')
  return lines.join('\n')
}
