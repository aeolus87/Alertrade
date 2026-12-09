/**
 * Stateless deterministic randomness: a uniform number in [0, 1) derived from a hash of its
 * inputs, so a "random" decision is a pure function of (seed, symbol, bar time). Restarting a run,
 * restoring a snapshot or replaying live bars gives the same coin flips. Not for cryptography.
 */

/** 32-bit FNV-1a over the UTF-16 code units, finished with the murmur3 fmix32 avalanche. */
export function hash32(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return h >>> 0
}

export function hashUniform(...parts: ReadonlyArray<string | number>): number {
  return hash32(parts.join('|')) / 4294967296
}
