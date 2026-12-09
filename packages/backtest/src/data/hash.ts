import { createHash, type Hash } from 'node:crypto'
import type { Candle } from '../types.js'

/**
 * sha256 (hex) of the candle data a run used, so the run can be reproduced. Series are hashed in
 * code-unit order of their keys (locale-independent); rows in the order given, as
 * `openTime,open,high,low,close,volume`.
 */
export function dataHash(series: Readonly<Record<string, readonly Candle[]>>): string {
  const hasher = new DataHasher()
  for (const key of Object.keys(series).sort()) hasher.add(key, series[key])
  return hasher.digest()
}

/**
 * Streaming `dataHash`: add series one at a time in ascending key order (enforced) and get the
 * same digest without holding every series in memory.
 */
export class DataHasher {
  private readonly hash: Hash = createHash('sha256')
  private lastKey: string | null = null

  add(key: string, candles: readonly Candle[]): void {
    if (this.lastKey !== null && !(key > this.lastKey)) {
      throw new Error(`DataHasher: keys must ascend ('${key}' after '${this.lastKey}')`)
    }
    this.lastKey = key
    this.hash.update(`#${key}\n`)
    for (const c of candles) {
      this.hash.update(`${c.openTime},${c.open},${c.high},${c.low},${c.close},${c.volume}\n`)
    }
  }

  digest(): string {
    return this.hash.digest('hex')
  }
}
