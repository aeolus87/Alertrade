#!/usr/bin/env node
/**
 * Entry point: `pnpm backtest <command> [args]` from the repo root.
 * Each command lives in ./commands/<name>.ts and exports `run(args)`.
 */
type Command = { run(args: string[]): Promise<void> }

const commands: Record<string, () => Promise<Command>> = {
  download: () => import('./commands/download.js'),
  'download-perp': () => import('./commands/download-perp.js'),
  'check-data': () => import('./commands/check-data.js'),
  run: () => import('./commands/run.js'),
  validate: () => import('./commands/validate.js'),
  universe: () => import('./commands/universe.js'),
  bot: () => import('./commands/bot.js'),
  leaderboard: () => import('./commands/leaderboard.js'),
  portfolio: () => import('./commands/portfolio.js'),
  carry: () => import('./commands/carry.js'),
  arena: () => import('./commands/arena.js'),
}

async function main(): Promise<void> {
  const [name, ...args] = process.argv.slice(2)
  if (!name || !(name in commands)) {
    console.log(`Usage: pnpm backtest <${Object.keys(commands).join('|')}> [args]`)
    process.exitCode = name ? 1 : 0
    return
  }
  const mod = await commands[name]()
  await mod.run(args)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err)
  process.exitCode = 1
})
