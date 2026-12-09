#!/usr/bin/env node
/**
 * PAPER TRADING ONLY. Restart every paper bot in <data>/paper whose process is not running,
 * detached (survives closing the terminal), logs appended to <data>/paper-logs/<botId>.log.
 *
 * Each bot resumes from its stored state and replays the closed bars it missed while the computer
 * was off, flagged as catch-up. Fills are bar-based, so the replay gives the same trades as if the
 * bot had been running (see src/paper/bot.ts and the downtime test in bot.test.ts).
 *
 * pnpm paper:resume            (from the repo root; builds first)
 *
 * A lock left behind by a shutdown can name a pid that a new process reuses after the reboot, so a
 * lock only counts as live when that pid's command line is this bot's `bot start --id <botId>`.
 */
/* global console, process */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, openSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = (file) => import(pathToFileURL(path.join(pkg, 'dist', file)).href)
const cli = path.join(pkg, 'dist', 'cli.js')

const { listBots } = await dist('paper/run.js')
const { botPaths, readLock } = await dist('paper/store.js')
const { resolveDataDir } = await dist('data/store.js')

function commandOf(pid) {
  try {
    return execFileSync('ps', ['-ww', '-p', String(pid), '-o', 'command='], {
      encoding: 'utf8',
    }).trim()
  } catch {
    return ''
  }
}

const dataDir = resolveDataDir()
const logs = path.join(dataDir, 'paper-logs')
mkdirSync(logs, { recursive: true })

let started = 0
let running = 0
for (const bot of await listBots()) {
  const lockFile = botPaths(bot.botId).lock
  const lock = readLock(lockFile)
  if (lock !== null) {
    if (commandOf(lock.pid).includes(`bot start --id ${bot.botId}`)) {
      console.log(`${bot.botId}: already running (pid ${lock.pid})`)
      running += 1
      continue
    }
    unlinkSync(lockFile) // its process is gone (shutdown, crash); the pid may have been reused
  }
  const out = openSync(path.join(logs, `${bot.botId}.log`), 'a')
  const child = spawn(
    'nice',
    ['-n', '10', process.execPath, cli, 'bot', 'start', '--id', bot.botId],
    {
      cwd: path.resolve(pkg, '..', '..'),
      detached: true,
      stdio: ['ignore', out, out],
    },
  )
  child.unref()
  console.log(`${bot.botId}: started (pid ${child.pid}); it will catch up missed bars`)
  started += 1
}
console.log(`PAPER ONLY. ${started} started, ${running} already running. Data: ${dataDir}`)
