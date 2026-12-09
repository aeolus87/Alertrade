/**
 * Documentation attached to every implemented strategy: what each parameter means, which defaults
 * are our interpretation rather than the source's, and where the implementation has to
 * approximate the card (engine limits). The report prints these as caveats.
 */
import type { Params, Strategy } from '../types.js'

export interface ParamDoc {
  description: string
  /** The default is our interpretation, not the source's own number. */
  interpretation?: boolean
  /** Sweep range from the spec card, e.g. '[20–100]'. */
  sweep?: string
  /** Allowed values for a string parameter. */
  values?: readonly string[]
}

export interface DocumentedStrategy extends Strategy {
  /** One paragraph: what the strategy does, in plain words. */
  description: string
  /** One entry per key of `defaultParams`. */
  paramDocs: Readonly<Record<string, ParamDoc>>
  /** Where the implementation narrows or approximates the spec (engine limits, unsupported variants). */
  notes: readonly string[]
}

export function isDocumented(strategy: Strategy): strategy is DocumentedStrategy {
  const s = strategy as Partial<DocumentedStrategy>
  return typeof s.description === 'string' && typeof s.paramDocs === 'object' && Array.isArray(s.notes)
}

/**
 * Coerce `key=value` strings to the type of the strategy's default and check enum values.
 * Throws with the list of known keys on an unknown key.
 */
export function parseParamOverrides(strategy: Strategy, pairs: readonly string[]): Params {
  const out: Params = {}
  const known = Object.keys(strategy.defaultParams)
  for (const pair of pairs) {
    const eq = pair.indexOf('=')
    if (eq <= 0) throw new Error(`--param expects key=value, got '${pair}'`)
    const key = pair.slice(0, eq).trim()
    const raw = pair.slice(eq + 1).trim()
    if (!(key in strategy.defaultParams)) {
      throw new Error(`${strategy.id} has no parameter '${key}'. Known: ${known.join(', ')}`)
    }
    const def = strategy.defaultParams[key]
    if (typeof def === 'number') {
      const n = Number(raw)
      if (raw === '' || !Number.isFinite(n)) throw new Error(`--param ${key} must be a number, got '${raw}'`)
      out[key] = n
    } else if (typeof def === 'boolean') {
      if (raw !== 'true' && raw !== 'false') {
        throw new Error(`--param ${key} must be true or false, got '${raw}'`)
      }
      out[key] = raw === 'true'
    } else {
      const values = isDocumented(strategy) ? strategy.paramDocs[key]?.values : undefined
      if (values && !values.includes(raw)) {
        throw new Error(`--param ${key} must be one of ${values.join(' | ')}, got '${raw}'`)
      }
      out[key] = raw
    }
  }
  return out
}
