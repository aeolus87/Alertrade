#!/usr/bin/env node
/* global console, process, setTimeout */
/**
 * PAPER TRADING ONLY. Daily arena check: once the daily bots have processed the latest closed
 * daily bar, rebuild every arena table (docs/research/ARENA*.md), append one line per bot to
 * <data>/paper-logs/arena-daily.log, and show a macOS notification with the day's summary.
 *
 * Runs at most once per daily bar (stamp in <data>/paper-logs/arena-notify.last), so a login
 * agent can call it at login and at 08:10 without double notifications.
 *
 * node packages/backtest/scripts/arena-notify.mjs [--force] [--no-notify] [--wait-min 15]
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const DAY = 86_400_000
const args = process.argv.slice(2)
const force = args.includes('--force')
const notify = !args.includes('--no-notify')
const waitIdx = args.indexOf('--wait-min')
const waitMin = waitIdx >= 0 ? Number(args[waitIdx + 1]) : 15

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = (file) => import(pathToFileURL(path.join(pkg, 'dist', file)).href)
const { buildArenaReport, formatArena, arenaDocName } = await dist('commands/arena.js')
const { listBots } = await dist('paper/run.js')
const { resolveDataDir } = await dist('data/store.js')
const { resolveSpecsDir } = await dist('validate/specs.js')

const dataDir = resolveDataDir()
const logs = path.join(dataDir, 'paper-logs')
mkdirSync(logs, { recursive: true })
const stampFile = path.join(logs, 'arena-notify.last')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const day = (t) => new Date(t).toISOString().slice(0, 10)

// The latest daily bar that has closed: it opened yesterday (UTC) and closed at today's 00:00.
const latestBar = Math.floor(Date.now() / DAY) * DAY - DAY
let last = ''
try {
  last = readFileSync(stampFile, 'utf8').trim()
} catch {
  /* first run */
}
if (!force && last === day(latestBar)) {
  console.log(`Already reported the ${day(latestBar)} bar.`)
  process.exit(0)
}

// Wait for every running daily bot to process that bar (they poll ~15 s after each close, and
// replay missed bars after a restart).
const deadline = Date.now() + waitMin * 60_000
let pending = []
for (;;) {
  const bots = await listBots()
  pending = bots
    .filter((b) => b.interval === '1d')
    .filter(
      (b) => !b.processAlive || b.lastProcessedTime === null || b.lastProcessedTime < latestBar,
    )
    .map((b) => b.botId)
  if (pending.length === 0 || Date.now() > deadline) break
  await sleep(15_000)
}

const specsDir = resolveSpecsDir()
const specFiles = readdirSync(specsDir)
  .filter((f) => /^ARENA-\d+\.json$/.test(f))
  .sort()
const rows = []
for (const f of specFiles) {
  const spec = JSON.parse(readFileSync(path.join(specsDir, f), 'utf8'))
  const report = await buildArenaReport(spec)
  writeFileSync(path.join(path.dirname(specsDir), arenaDocName(spec.id)), formatArena(report))
  for (const r of report.rows) rows.push({ arena: spec.id, ...r })
}

const pct = (v) => (v === null || v === undefined ? 'n/a' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`)
const live = rows.filter((r) => r.bot !== null)
const btc = live.find((r) => r.interval === '1d' && r.bench?.btcHold)?.bench.btcHold.returnPct
const dayNo = Math.max(0, ...live.map((r) => r.bot.days))
const trades = live.reduce((s, r) => s + r.bot.trades, 0)
const best = live.slice().sort((a, b) => b.bot.returnPct - a.bot.returnPct)[0]
const worst = live.slice().sort((a, b) => a.bot.returnPct - b.bot.returnPct)[0]
const down = rows.filter((r) => r.status === 'ok' && !r.processAlive).length
const failed = rows.filter((r) => r.verdict?.state === 'FAIL').map((r) => r.entry.botId)

const stamp = new Date().toISOString()
for (const r of rows) {
  appendFileSync(
    path.join(logs, 'arena-daily.log'),
    [
      stamp,
      day(latestBar),
      r.arena,
      r.entry.botId,
      `trades=${r.bot?.trades ?? 0}`,
      `wins=${r.bot?.wins ?? 0}`,
      `return=${pct(r.bot?.returnPct ?? 0)}`,
      `maxDD=${(r.bot?.maxDrawdownPct ?? 0).toFixed(1)}%`,
      `btcHold=${pct(r.bench?.btcHold?.returnPct)}`,
      `status=${r.verdict?.state ?? 'waiting'}`,
    ].join(' ') + '\n',
  )
}

const allEqual = best && best.bot.returnPct === worst.bot.returnPct
const lines = [
  `Day ${dayNo}/180 · ${trades} trade(s) · BTC hold ${pct(btc)}`,
  !best
    ? 'No closed bar yet'
    : allEqual
      ? `All ${live.length} bots ${pct(best.bot.returnPct)}`
      : `Best ${best.entry.strategyId} ${pct(best.bot.returnPct)} · worst ${worst.entry.strategyId} ${pct(worst.bot.returnPct)}`,
]
if (down > 0) lines.push(`${down} bot(s) down: run pnpm paper:resume`)
if (pending.length > down) lines.push(`${pending.length - down} bot(s) still catching up`)
if (failed.length > 0) lines.push(`FAIL: ${failed.join(', ')}`)
const message = lines.join('\n')
console.log(`PAPER ONLY · ${day(latestBar)} bar\n${message}`)

if (notify) {
  const esc = (s) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  try {
    execFileSync('osascript', [
      '-e',
      `display notification "${esc(lines.slice(1).join(' · '))}" with title "Alertrade arena (paper)" subtitle "${esc(lines[0])}"`,
    ])
  } catch (err) {
    console.error(`notification failed: ${err.message}`)
  }
}
writeFileSync(stampFile, `${day(latestBar)}\n`)
