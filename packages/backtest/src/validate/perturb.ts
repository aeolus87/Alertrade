/**
 * Parameter perturbation for the robustness gate: ±20% on every numeric parameter, one at a time.
 *
 * Rules:
 *  - Booleans and strings (enums) are not perturbed; they are listed as skipped.
 *  - A zero default is skipped (±20% of 0 is 0).
 *  - Values are rounded to 12 significant digits so 0.25 × 1.2 is 0.3, not 0.30000000000000004.
 *  - Integer parameters stay integers. Strategies don't declare types, so a parameter counts as an
 *    integer when its default is an integer AND the strategy rejects a fractional value (its
 *    `int()` reader throws "must be an integer"); a parameter with an integer default that accepts
 *    fractions (e.g. a 2R target) is perturbed as a float. `integerNeighbours` gives the integer
 *    values: round(v × 0.8) and round(v × 1.2), moved one step further when rounding lands back on
 *    v, so every neighbour really differs from the base.
 *  - A neighbour the strategy rejects (any other validation error) is reported as invalid and
 *    left out of the neighbourhood; it is never silently replaced.
 */
import type { Params } from '../types.js'
import { ROBUSTNESS } from './constants.js'

export interface Neighbour {
  key: string
  /** −1 = minus 20%, +1 = plus 20%. */
  direction: -1 | 1
  base: number
  value: number
  /** True once the strategy is known to require an integer here. */
  integer: boolean
}

export interface SkippedParam {
  key: string
  reason: string
}

export interface PerturbationPlan {
  neighbours: Neighbour[]
  skipped: SkippedParam[]
}

/** 12 significant digits: strips float noise from v × (1 ± f). */
export function roundSignificant(v: number): number {
  return Number(v.toPrecision(12))
}

/** Float neighbours of `base`: base × (1 − f), base × (1 + f). */
export function floatNeighbours(
  base: number,
  fraction: number = ROBUSTNESS.perturbation,
): [number, number] {
  return [roundSignificant(base * (1 - fraction)), roundSignificant(base * (1 + fraction))]
}

/**
 * Integer neighbours of an integer `base`: rounded ±20%, stepped one further when rounding lands
 * on the base (so 3 → 2 / 4 and 1 → 0 / 2). Validity (e.g. a period of 0) is decided by running
 * the strategy, not here.
 */
export function integerNeighbours(
  base: number,
  fraction: number = ROBUSTNESS.perturbation,
): [number, number] {
  let lo = Math.round(base * (1 - fraction))
  let hi = Math.round(base * (1 + fraction))
  if (lo === base) lo = base - Math.sign(base || 1)
  if (hi === base) hi = base + Math.sign(base || 1)
  if (base < 0) [lo, hi] = [Math.min(lo, hi), Math.max(lo, hi)]
  return [lo, hi]
}

/** The perturbation plan for resolved `params` (float neighbours; integers are resolved by running). */
export function perturbationPlan(
  params: Params,
  fraction: number = ROBUSTNESS.perturbation,
): PerturbationPlan {
  const neighbours: Neighbour[] = []
  const skipped: SkippedParam[] = []
  for (const key of Object.keys(params)) {
    const value = params[key]
    if (typeof value === 'boolean') {
      skipped.push({ key, reason: `boolean (${String(value)}): not perturbed` })
      continue
    }
    if (typeof value === 'string') {
      skipped.push({ key, reason: `string/enum ('${value}'): not perturbed` })
      continue
    }
    if (!Number.isFinite(value)) {
      skipped.push({ key, reason: `non-finite number (${value}): not perturbed` })
      continue
    }
    if (value === 0) {
      skipped.push({ key, reason: 'zero default: ±20% of 0 is still 0' })
      continue
    }
    const [lo, hi] = floatNeighbours(value, fraction)
    neighbours.push({ key, direction: -1, base: value, value: lo, integer: false })
    neighbours.push({ key, direction: 1, base: value, value: hi, integer: false })
  }
  return { neighbours, skipped }
}

/** True when an error from a run says the parameter must be an integer (lib/params `int()`). */
export function isIntegerParamError(err: unknown, key: string): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return message.includes(`parameter '${key}' must be an integer`)
}

/** The integer version of a float neighbour. */
export function toIntegerNeighbour(
  n: Neighbour,
  fraction: number = ROBUSTNESS.perturbation,
): Neighbour {
  const [lo, hi] = integerNeighbours(n.base, fraction)
  return { ...n, value: n.direction < 0 ? lo : hi, integer: true }
}

export interface NeighbourOutcome<T> {
  neighbour: Neighbour
  /** Present when the run succeeded. */
  result?: T
  /** Present when the strategy rejected the value. */
  error?: string
}

/**
 * Run every neighbour with `runOne(params)`. A float value rejected as "must be an integer" is
 * retried once as the integer neighbour; any other error marks the neighbour invalid.
 */
export function runNeighbours<T>(
  params: Params,
  plan: PerturbationPlan,
  runOne: (params: Params) => T,
  fraction: number = ROBUSTNESS.perturbation,
): Array<NeighbourOutcome<T>> {
  const out: Array<NeighbourOutcome<T>> = []
  const integerKeys = new Set<string>()
  for (const planned of plan.neighbours) {
    let n = integerKeys.has(planned.key) ? toIntegerNeighbour(planned, fraction) : planned
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        out.push({ neighbour: n, result: runOne({ ...params, [n.key]: n.value }) })
        break
      } catch (err) {
        if (!n.integer && Number.isInteger(n.base) && isIntegerParamError(err, n.key)) {
          integerKeys.add(n.key)
          n = toIntegerNeighbour(planned, fraction)
          continue
        }
        out.push({ neighbour: n, error: err instanceof Error ? err.message : String(err) })
        break
      }
    }
  }
  return out
}
