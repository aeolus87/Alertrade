/**
 * Identity hashes of a validation:
 *  - paramHash (8 hex): the resolved parameters alone. The sealed holdout is allowed once per
 *    (strategy id, paramHash).
 *  - configHash (16 hex): strategy id + params + exchange + symbols + interval + engine config,
 *    i.e. everything that defines "the same system" across stages (the window and the data are
 *    not part of it). An OOS run needs an IS pass with the same configHash. On a point-in-time
 *    universe the member list depends on the window, so the universe id replaces the symbols.
 */
import { createHash } from 'node:crypto'
import type { EngineConfig, Exchange, Interval, Params } from '../types.js'

/** JSON with object keys sorted at every level, so key order never changes a hash. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.keys(value as Record<string, unknown>)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
    return `{${entries.join(',')}}`
  }
  return JSON.stringify(value)
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

export function paramHash(params: Params): string {
  return sha256(canonicalJson(params)).slice(0, 8)
}

export interface ConfigIdentity {
  strategyId: string
  params: Params
  exchange: Exchange
  symbols: readonly string[]
  interval: Interval
  config: EngineConfig
  /** Point-in-time universe id; when set it identifies the symbols (and `symbols` is ignored). */
  universe?: string | null
}

export function configHash(identity: ConfigIdentity): string {
  const symbols = identity.universe
    ? { universe: identity.universe }
    : { symbols: identity.symbols.slice().sort() }
  return sha256(
    canonicalJson({
      strategyId: identity.strategyId,
      params: identity.params,
      exchange: identity.exchange,
      ...symbols,
      interval: identity.interval,
      config: identity.config,
    }),
  ).slice(0, 16)
}
