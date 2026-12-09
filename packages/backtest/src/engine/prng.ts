/**
 * mulberry32: a tiny, fast, seedable 32-bit PRNG. Deterministic across platforms (pure 32-bit
 * integer arithmetic), so bootstrap CIs and synthetic test data are reproducible. Not for crypto.
 * Returns a function yielding floats in [0, 1).
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
