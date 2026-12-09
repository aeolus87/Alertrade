/**
 * pnpm backtest universe build [--id binance-top30-pit] [--allow-missing]
 * pnpm backtest universe show  [--id binance-top30-pit] [--from 2019-01-01] [--to 2024-01-01]
 *
 * build: compute the quarterly point-in-time membership from the stored binance 1d candles of
 * every candidate (download them first with `download --archive --universe-candidates`) and
 * write {dataDir}/universes/<id>.json. show: print the table per quarter. Neither looks at any
 * strategy result.
 */
import { parseArgs } from 'node:util'
import { parseTime } from '../data/time.js'
import {
  readUniverse,
  buildUniverseFromStore,
  KNOWN_UNIVERSES,
  writeUniverse,
} from '../universe/store.js'
import { UNIVERSE_EXCLUSIONS, UNIVERSE_ID, UNIVERSE_RULE } from '../universe/rules.js'
import { renderQuarterLines, renderWindowStats, windowStats } from '../universe/summary.js'
import type { UniverseDocument } from '../universe/build.js'

const USAGE = `Usage: pnpm backtest universe build [--id ${UNIVERSE_ID}] [--allow-missing]
       pnpm backtest universe show  [--id ${UNIVERSE_ID}] [--from 2019-01-01] [--to 2024-01-01]

  universes: ${KNOWN_UNIVERSES.join(', ')}`

function printRule(): void {
  console.log(
    `rule: top ${UNIVERSE_RULE.topN} ${UNIVERSE_RULE.quote} pairs on ${UNIVERSE_RULE.exchange} by ${UNIVERSE_RULE.quoteVolume}; ` +
      `${UNIVERSE_RULE.minHistoryDays} days of history; rebalance ${UNIVERSE_RULE.rebalance}; ` +
      `segments split at gaps > ${UNIVERSE_RULE.segmentGapMs / 86_400_000} days; still trading within ${UNIVERSE_RULE.aliveWithinMs / 86_400_000} days of the rebalance`,
  )
  console.log(
    'exclusions: ' +
      Object.entries(UNIVERSE_EXCLUSIONS)
        .map(([group, list]) => `${group} [${(list as readonly string[]).join(' ')}]`)
        .join('; '),
  )
}

function printDocument(doc: UniverseDocument, from?: number, to?: number): void {
  console.log(
    `${doc.id}: built ${doc.builtAt} from ${doc.inputs.symbols} candidate series (data hash ${doc.inputs.dataHash.slice(0, 12)}, ` +
      `data end ${new Date(doc.dataEnd).toISOString().slice(0, 10)}); ${doc.segments.length} listings, ` +
      `${doc.segments.filter((s) => s.ended).length} ended; missing candidates: ${doc.inputs.missing.length ? doc.inputs.missing.join(' ') : 'none'}`,
  )
  console.log(
    'excluded: ' +
      Object.entries(doc.excludedSymbols)
        .map(([reason, list]) => `${reason} ${list?.length ?? 0}`)
        .join(', '),
  )
  for (const line of renderQuarterLines(doc, from, to)) console.log(line)
  if (from !== undefined && to !== undefined) {
    for (const line of renderWindowStats(
      windowStats(doc, from, to),
      `${new Date(from).toISOString().slice(0, 10)} → ${new Date(to).toISOString().slice(0, 10)}`,
    ))
      console.log(line)
  }
}

export async function run(args: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args,
    options: {
      id: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      'allow-missing': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
    allowPositionals: true,
  })
  const action = positionals[0]
  if (values.help || !action) {
    console.log(USAGE)
    return
  }
  const id = values.id ?? UNIVERSE_ID
  if (!KNOWN_UNIVERSES.includes(id)) throw new Error(`Unknown universe '${id}'.\n${USAGE}`)
  const from = values.from === undefined ? undefined : parseTime(values.from, '--from')
  const to = values.to === undefined ? undefined : parseTime(values.to, '--to')
  if ((from === undefined) !== (to === undefined))
    throw new Error('Pass both --from and --to, or neither')
  if (action === 'build') {
    printRule()
    const doc = await buildUniverseFromStore({
      allowMissing: values['allow-missing'] ?? false,
      log: (line) => console.log(line),
    })
    const file = await writeUniverse(doc)
    printDocument(doc, from, to)
    console.log(`→ ${file}`)
  } else if (action === 'show') {
    const { doc, file, fileSha256 } = await readUniverse(id)
    console.log(`${file} (sha256 ${fileSha256.slice(0, 12)})`)
    printDocument(doc, from, to)
  } else {
    throw new Error(`Unknown action '${action}'.\n${USAGE}`)
  }
}
