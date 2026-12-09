/**
 * Run a pre-registered strategy exactly as registered (params, costs, risk, market) over a window.
 * Shared by `leaderboard` and `portfolio`, so both rank the same runs.
 */
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { runBacktest } from '../engine/run.js'
import { loadRunData, loadUniverseRunData, toRunBacktestOptions } from '../runner/index.js'
import type { LoadedRunData } from '../runner/index.js'
import {
  DEFAULT_COSTS,
  DEFAULT_RISK,
  type EngineConfig,
  type RunResult,
  type Strategy,
} from '../types.js'
import { MembershipIndex, withUniverse } from '../universe/gate.js'
import { readUniverse, type LoadedUniverse } from '../universe/store.js'
import { UNIVERSE_ID } from '../universe/rules.js'
import { readSpecDocument, type SpecDocument } from '../validate/specs.js'
import type { OosResult } from './compute.js'

/** The registered engine config, with the current default slot order so every row is comparable. */
export function engineFor(spec: SpecDocument): EngineConfig {
  return {
    costs: { ...DEFAULT_COSTS, ...spec.engine.costs },
    risk: {
      ...DEFAULT_RISK,
      ...spec.engine.risk,
      slotOrder: DEFAULT_RISK.slotOrder,
      slotSeed: DEFAULT_RISK.slotSeed,
    },
  }
}

/** Latest validate-<stage>-<ts> result under results/<ID>, or null when that stage never ran. */
export async function latestValidation(
  resultsDir: string,
  strategyId: string,
  stage: 'is' | 'oos',
): Promise<OosResult | null> {
  const dir = path.join(resultsDir, strategyId)
  let names: string[]
  try {
    names = (await readdir(dir)).filter((n) => n.startsWith(`validate-${stage}-`)).sort()
  } catch {
    return null
  }
  for (const name of names.reverse()) {
    try {
      const v = JSON.parse(await readFile(path.join(dir, name, 'validation.json'), 'utf8')) as {
        verdict: string
        metrics: { trades: number; expectancyR: number }
        gates?: Array<{ id: string; status: string }>
      }
      return {
        verdict: v.verdict,
        trades: v.metrics.trades,
        expectancyR: v.metrics.expectancyR,
        failedGates: (v.gates ?? []).filter((g) => g.status === 'fail').map((g) => g.id),
        dir: path.join(strategyId, name),
      }
    } catch {
      // unreadable or partial result: try the previous one
    }
  }
  return null
}

export interface RegisteredRun {
  spec: SpecDocument
  /** True when it ran on the survivorship-free universe. */
  fairUniverse: boolean
  market: string
  config: EngineConfig
  loaded: LoadedRunData
  result: RunResult
}

export type RegisteredOutcome =
  | { kind: 'ran'; run: RegisteredRun }
  | { kind: 'skipped'; reason: string }

/** Loads the universe document once per process. */
export class UniverseCache {
  private doc: Promise<LoadedUniverse> | null = null
  get(): Promise<LoadedUniverse> {
    this.doc ??= readUniverse(UNIVERSE_ID)
    return this.doc
  }
}

export async function runRegistered(
  base: Strategy,
  o: { specsDir: string; start: string; end: string; universe: UniverseCache },
): Promise<RegisteredOutcome> {
  const uniSpec = await readSpecDocument(o.specsDir, base.id, UNIVERSE_ID)
  const spec = uniSpec ?? (await readSpecDocument(o.specsDir, base.id))
  if (!spec)
    return { kind: 'skipped', reason: 'no pre-registered spec (not ranked until registered)' }
  let strategy: Strategy = base
  let loaded: LoadedRunData
  let market: string
  try {
    if (uniSpec) {
      const universe = await o.universe.get()
      strategy = withUniverse(base, MembershipIndex.fromDocument(universe.doc))
      loaded = await loadUniverseRunData({
        strategy,
        universe: universe.doc,
        start: o.start,
        end: o.end,
      })
      market = UNIVERSE_ID
    } else {
      loaded = await loadRunData({
        strategy,
        exchange: spec.universe.exchange,
        symbols: spec.universe.symbols,
        start: o.start,
        end: o.end,
      })
      market = `${spec.universe.exchange} ${spec.universe.basket ?? spec.universe.symbols.join(',')}`
    }
  } catch (err) {
    return { kind: 'skipped', reason: `data: ${(err as Error).message.split('\n')[0]}` }
  }
  const config = engineFor(spec)
  const result = runBacktest(toRunBacktestOptions(loaded, config, spec.params))
  return {
    kind: 'ran',
    run: { spec, fairUniverse: uniSpec !== null, market, config, loaded, result },
  }
}
