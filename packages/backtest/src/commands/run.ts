/**
 * pnpm backtest run --strategy TEAM-01 [options]
 *
 * One backtest of one strategy over a basket (or symbol list) on one exchange. Loads data with
 * warm-up and HTF series (runner/load), refuses bad data unless --allow-bad-data, runs the engine,
 * writes results/<strategyId>/<YYYYMMDD-HHMMSS>-<hash8>/{result.json,trades.csv,equity.csv,report.md}
 * and prints a compact summary.
 */
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { parseExchange } from '../data/sources.js'
import { parseSymbols } from '../data/cli-args.js'
import { BASKETS } from '../data/presets.js'
import { runBacktest } from '../engine/run.js'
import { renderSummary, writeRunOutputs, type RunReportInput } from '../report/index.js'
import { loadRunData, loadUniverseRunData, toRunBacktestOptions } from '../runner/index.js'
import { MembershipIndex, withUniverse } from '../universe/gate.js'
import {
  KNOWN_UNIVERSES,
  isKnownUniverse,
  readUniverse,
  type LoadedUniverse,
} from '../universe/store.js'
import {
  getStrategy,
  isDocumented,
  listStrategies,
  parseParamOverrides,
} from '../strategies/index.js'
import { DEFAULT_COSTS, DEFAULT_RISK, type EngineConfig, type Strategy } from '../types.js'
import { paramHash } from '../validate/hashes.js'
import { resolveRegisterPath } from '../validate/register.js'
import { checkRunWindow, recordUnsealedRun } from '../validate/sealed.js'

const DEFAULT_START = '2019-01-01'
const DEFAULT_END = '2024-01-01'
const DEFAULT_BASKET = 'majors'

const USAGE = `Usage: pnpm backtest run --strategy <ID> [options]

  --strategy <ID>        strategy card id (see --list)
  --exchange <name>      binance | coinbase | mexc (default: the basket's first exchange, else binance)
  --basket <name>        ${Object.keys(BASKETS).join(' | ')} (default ${DEFAULT_BASKET}; ignored with --symbols)
  --symbols A,B          explicit symbol list instead of a basket
  --universe <id>        point-in-time universe instead of a basket (${KNOWN_UNIVERSES.join(' | ')}): every
                         listing that is a member in the window; entries gated by quarterly membership
  --start <date>         inclusive UTC start (default ${DEFAULT_START}, or the basket's start)
  --end <date>           exclusive UTC end (default ${DEFAULT_END})
  --param key=value      strategy parameter override (repeatable; see --strategy <ID> --help)
  --risk <pct>           % of initial equity risked per trade (default ${DEFAULT_RISK.riskPct})
  --fee <pct>            fee per side, taker and maker (default ${DEFAULT_COSTS.takerFeePct})
  --slippage <bps>       market/stop-entry slippage (default ${DEFAULT_COSTS.slippageBps})
  --stop-slippage <bps>  stop-exit slippage (default ${DEFAULT_COSTS.stopSlippageBps})
  --shorts | --no-shorts allow short fills (default: allowed; MEXC spot realism = --no-shorts)
  --max-losses-day <n>   losing trades per UTC day before entries pause (default ${DEFAULT_RISK.maxLossesPerDay}; 0 = off)
  --cooldown <bars>      bars to ignore a symbol after a loss (default ${DEFAULT_RISK.cooldownBarsAfterLoss})
  --max-positions <n>    max concurrent positions across symbols (default ${DEFAULT_RISK.maxConcurrentPositions})
  --allow-bad-data       run even if a series fails the data check (failures are reported)
  --unseal               allow a window past 2025-06-01 (sealed holdout; logged in REGISTER.md once per params)
  --out <dir>            results root (default <repo>/results)
  --list                 list registered strategies
  -h, --help             this help (with --strategy: that strategy's parameters)`

function num(
  name: string,
  value: string | undefined,
  fallback: number,
  check: (n: number) => boolean,
  rule: string,
): number {
  if (value === undefined) return fallback
  const n = Number(value)
  if (value.trim() === '' || !Number.isFinite(n) || !check(n)) {
    throw new Error(`--${name} must be ${rule} (got '${value}')`)
  }
  return n
}

function strategyList(): string {
  return listStrategies()
    .map(
      (s) =>
        `  ${s.id.padEnd(8)} ${s.interval.padEnd(4)} ${s.sides.join('/').padEnd(11)} ${s.name}`,
    )
    .join('\n')
}

function strategyHelp(strategy: Strategy): string {
  const lines = [
    `${strategy.id} — ${strategy.name}`,
    `interval ${strategy.interval}${strategy.htfIntervals?.length ? ` (+${strategy.htfIntervals.join(', ')})` : ''} · sides ${strategy.sides.join('/')} · source docs/research/${strategy.source ?? '—'}`,
  ]
  if (isDocumented(strategy)) {
    lines.push(
      '',
      strategy.description,
      '',
      'Parameters (--param key=value; † = default is our interpretation):',
    )
    for (const [key, value] of Object.entries(strategy.defaultParams)) {
      const doc = strategy.paramDocs[key]
      const extra = [
        doc?.values ? `one of ${doc.values.join(' | ')}` : '',
        doc?.sweep ? `sweep ${doc.sweep}` : '',
      ]
        .filter(Boolean)
        .join('; ')
      lines.push(
        `  ${key}${doc?.interpretation ? '†' : ''} = ${String(value)}  ${doc?.description ?? ''}${extra ? ` (${extra})` : ''}`,
      )
    }
    if (strategy.notes.length) lines.push('', 'Notes:', ...strategy.notes.map((n) => `  - ${n}`))
  } else {
    lines.push(
      '',
      'Parameters:',
      ...Object.entries(strategy.defaultParams).map(([k, v]) => `  ${k} = ${String(v)}`),
    )
  }
  return lines.join('\n')
}

const quote = (a: string) => (/^[\w./:=,@+-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`)

export async function run(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      strategy: { type: 'string' },
      exchange: { type: 'string' },
      basket: { type: 'string' },
      symbols: { type: 'string' },
      universe: { type: 'string' },
      start: { type: 'string' },
      end: { type: 'string' },
      param: { type: 'string', multiple: true },
      risk: { type: 'string' },
      fee: { type: 'string' },
      slippage: { type: 'string' },
      'stop-slippage': { type: 'string' },
      shorts: { type: 'boolean' },
      'no-shorts': { type: 'boolean' },
      'max-losses-day': { type: 'string' },
      cooldown: { type: 'string' },
      'max-positions': { type: 'string' },
      'allow-bad-data': { type: 'boolean' },
      unseal: { type: 'boolean' },
      out: { type: 'string' },
      list: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
    allowPositionals: false,
  })

  if (values.list) {
    console.log(`Registered strategies (id, interval, sides, name):\n${strategyList()}`)
    return
  }
  if (values.help) {
    console.log(values.strategy ? strategyHelp(getStrategy(values.strategy)) : USAGE)
    return
  }
  if (!values.strategy)
    throw new Error(`--strategy is required.\n\n${USAGE}\n\nStrategies:\n${strategyList()}`)

  let strategy: Strategy
  try {
    strategy = getStrategy(values.strategy)
  } catch (err) {
    throw new Error(
      `${err instanceof Error ? err.message : String(err)}\nStrategies:\n${strategyList()}`,
    )
  }
  const overrides = parseParamOverrides(strategy, values.param ?? [])

  // Universe
  if ([values.symbols, values.basket, values.universe].filter((v) => v !== undefined).length > 1) {
    throw new Error('Pass only one of --basket, --symbols or --universe')
  }
  let symbols: string[]
  let basketStart: string | undefined
  let exchangeDefault = 'binance'
  let allowedExchanges: readonly string[] | null = null
  let universe: LoadedUniverse | null = null
  if (values.universe !== undefined) {
    if (!isKnownUniverse(values.universe)) {
      throw new Error(
        `Unknown universe '${values.universe}' (known: ${KNOWN_UNIVERSES.join(', ')})`,
      )
    }
    universe = await readUniverse(values.universe)
    symbols = []
    exchangeDefault = universe.doc.rule.exchange
    allowedExchanges = [universe.doc.rule.exchange]
  } else if (values.symbols !== undefined) {
    symbols = parseSymbols(values.symbols)
    if (symbols.length === 0) throw new Error('--symbols is empty')
  } else {
    const name = values.basket ?? DEFAULT_BASKET
    const basket = BASKETS[name]
    if (!basket)
      throw new Error(`Unknown basket '${name}' (known: ${Object.keys(BASKETS).join(', ')})`)
    symbols = [...basket.symbols]
    basketStart = basket.start
    exchangeDefault = basket.exchanges[0]
    allowedExchanges = basket.exchanges
  }
  const exchange = parseExchange(values.exchange ?? exchangeDefault)
  if (allowedExchanges && !allowedExchanges.includes(exchange)) {
    throw new Error(
      universe
        ? `Universe '${universe.doc.id}' is defined on ${allowedExchanges.join(', ')}, not ${exchange}`
        : `Basket '${values.basket ?? DEFAULT_BASKET}' is defined on ${allowedExchanges.join(', ')}, not ${exchange}; pass --symbols for other markets`,
    )
  }
  // Same id, params and manage(); only new entries need membership at the signal bar close.
  if (universe) strategy = withUniverse(strategy, MembershipIndex.fromDocument(universe.doc))

  // Engine config
  if (values.shorts && values['no-shorts'])
    throw new Error('Pass either --shorts or --no-shorts, not both')
  const fee = num(
    'fee',
    values.fee,
    DEFAULT_COSTS.takerFeePct,
    (n) => n >= 0 && n < 10,
    'a percentage in [0, 10)',
  )
  const config: EngineConfig = {
    costs: {
      ...DEFAULT_COSTS,
      takerFeePct: fee,
      makerFeePct: fee,
      slippageBps: num(
        'slippage',
        values.slippage,
        DEFAULT_COSTS.slippageBps,
        (n) => n >= 0,
        'a number of bps ≥ 0',
      ),
      stopSlippageBps: num(
        'stop-slippage',
        values['stop-slippage'],
        DEFAULT_COSTS.stopSlippageBps,
        (n) => n >= 0,
        'a number of bps ≥ 0',
      ),
    },
    risk: {
      ...DEFAULT_RISK,
      riskPct: num(
        'risk',
        values.risk,
        DEFAULT_RISK.riskPct,
        (n) => n > 0 && n <= 100,
        'a percentage in (0, 100]',
      ),
      allowShorts: values['no-shorts'] ? false : DEFAULT_RISK.allowShorts,
      maxLossesPerDay: num(
        'max-losses-day',
        values['max-losses-day'],
        DEFAULT_RISK.maxLossesPerDay,
        (n) => Number.isInteger(n) && n >= 0,
        'an integer ≥ 0',
      ),
      cooldownBarsAfterLoss: num(
        'cooldown',
        values.cooldown,
        DEFAULT_RISK.cooldownBarsAfterLoss,
        (n) => Number.isInteger(n) && n >= 0,
        'an integer ≥ 0',
      ),
      maxConcurrentPositions: num(
        'max-positions',
        values['max-positions'],
        DEFAULT_RISK.maxConcurrentPositions,
        (n) => Number.isInteger(n) && n >= 1,
        'an integer ≥ 1',
      ),
    },
  }

  const start = values.start ?? basketStart ?? DEFAULT_START
  const end = values.end ?? DEFAULT_END
  const allowBadData = values['allow-bad-data'] ?? false
  // Sealed holdout guard (BACKTEST-PLAN §3): refuse windows past 2025-06-01 unless --unseal.
  const sealed = checkRunWindow({
    strategyId: strategy.id,
    start,
    end,
    unseal: values.unseal ?? false,
    paramHash: paramHash({ ...strategy.defaultParams, ...overrides }),
  })
  if (sealed.warning) console.warn(sealed.warning)
  let loaded
  if (universe) {
    const u = await loadUniverseRunData({
      strategy,
      universe: universe.doc,
      start,
      end,
      allowBadData,
    })
    console.warn(
      `universe ${universe.doc.id}: ${u.symbols.length} member listings in ${start} → ${end}`,
    )
    if (u.endedInWindow.length) {
      console.warn(
        `listings whose data ends in the window (open positions held at the last close until the run ends): ${u.endedInWindow.map((e) => e.key).join(', ')}`,
      )
    }
    loaded = u
  } else {
    loaded = await loadRunData({ strategy, exchange, symbols, start, end, allowBadData })
  }
  for (const s of loaded.skipped) console.warn(`skipped ${s.symbol}: ${s.reason}`)
  for (const r of loaded.badSeries) {
    console.warn(
      `WARNING bad data (running anyway): ${r.exchange} ${r.symbol} ${r.interval}: ${r.problems.slice(0, 2).join('; ')}`,
    )
  }

  const result = runBacktest(toRunBacktestOptions(loaded, config, overrides))
  const input: RunReportInput = {
    result,
    strategy,
    candles: loaded.data,
    skipped: loaded.skipped,
    warmup: loaded.warmup,
    start: loaded.start,
    end: loaded.end,
    overrides,
    allowBadData,
    command: `pnpm backtest run ${args.map(quote).join(' ')}`,
  }
  const written = await writeRunOutputs(input, values.out)
  if (universe) {
    const { doc } = universe
    const info = {
      id: doc.id,
      file: universe.file,
      fileSha256: universe.fileSha256,
      builtAt: doc.builtAt,
      inputsDataHash: doc.inputs.dataHash,
      rule: doc.rule,
      exclusions: doc.exclusions,
      listings: loaded.symbols,
      gate: 'new entries only while the listing is a member at the signal bar close; open positions always managed',
    }
    await writeFile(path.join(written.dir, 'universe.json'), `${JSON.stringify(info, null, 2)}\n`)
  }
  console.log(renderSummary(input, written.dir))
  if (sealed.overlaps) {
    const runId = await recordUnsealedRun({
      registerPath: resolveRegisterPath(),
      result,
      strategy,
      outDir: written.dir,
      command: input.command,
    })
    console.warn(`REGISTER.md: logged as ${runId} (UNSEALED)`)
  }
}
