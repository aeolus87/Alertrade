/** Typed parameter readers. A wrong type or value throws with the strategy id and key. */
import type { Params } from '../../types.js'

export function num(params: Params, key: string, id: string): number {
  const v = params[key]
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new Error(`${id}: parameter '${key}' must be a finite number (got ${String(v)})`)
  }
  return v
}

/** Integer >= min (default 1). */
export function int(params: Params, key: string, id: string, min = 1): number {
  const v = num(params, key, id)
  if (!Number.isInteger(v) || v < min) {
    throw new Error(`${id}: parameter '${key}' must be an integer >= ${min} (got ${v})`)
  }
  return v
}

export function bool(params: Params, key: string, id: string): boolean {
  const v = params[key]
  if (typeof v !== 'boolean') {
    throw new Error(`${id}: parameter '${key}' must be true or false (got ${String(v)})`)
  }
  return v
}

export function oneOf<T extends string>(
  params: Params,
  key: string,
  id: string,
  values: readonly T[],
): T {
  const v = params[key]
  if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) {
    throw new Error(`${id}: parameter '${key}' must be one of ${values.join(' | ')} (got ${String(v)})`)
  }
  return v as T
}
