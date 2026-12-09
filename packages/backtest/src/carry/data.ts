/**
 * Loads what the carry simulation needs for a window: the point-in-time universe's spot daily
 * candles per listing key, and for each key the matching Binance perpetual (itself, else a 1000×
 * contract) with its daily klines and funding history. Listings without stored perp data are
 * left out and reported.
 */
import { perpCandidates, readFunding } from '../data/funding.js'
import { readPerpKlines } from '../data/perp-klines.js'
import { loadUniverseRunData } from '../runner/index.js'
import type { Candle, Strategy } from '../types.js'
import type { UniverseDocument } from '../universe/build.js'
import { MembershipIndex } from '../universe/gate.js'
import { parseSegmentKey } from '../universe/segments.js'
import { DAY_MS, type CarryCoin, type CarryInput } from './simulate.js'

const LOADER: Strategy = {
  id: 'AT-06',
  name: 'carry data loader',
  interval: '1d',
  warmupBars: 1,
  defaultParams: {},
  sides: ['long'],
  onBar: () => null,
}

const multOf = (perp: string, spot: string): number =>
  perp === spot ? 1 : perp.startsWith('1000') ? 1000 : perp.startsWith('1M') ? 1_000_000 : 1

function byDay(candles: readonly Candle[], from: number, to: number): Map<number, Candle> {
  const m = new Map<number, Candle>()
  for (const c of candles) {
    const d = Math.floor(c.openTime / DAY_MS)
    if (d >= from && d < to) m.set(d, c)
  }
  return m
}

export interface LoadedCarry {
  input: CarryInput
  /** Listings in the window with no stored perpetual data. */
  noPerp: string[]
  dataNote: string
}

export async function loadCarryInput(o: {
  universe: UniverseDocument
  start: string | number
  end: string | number
  /** Days of history needed before start (signal lookback). */
  warmupDays: number
  dataDir?: string
}): Promise<LoadedCarry> {
  const startMs = typeof o.start === 'number' ? o.start : Date.parse(o.start)
  const endMs = typeof o.end === 'number' ? o.end : Date.parse(o.end)
  const from = Math.floor(startMs / DAY_MS) - o.warmupDays - 2
  const to = Math.floor(endMs / DAY_MS)
  const loaded = await loadUniverseRunData({
    strategy: LOADER,
    universe: o.universe,
    start: startMs,
    end: endMs,
    dataDir: o.dataDir,
    warmupBars: o.warmupDays + 2,
  })
  const coins: CarryCoin[] = []
  const noPerp: string[] = []
  const cache = new Map<string, { funding: CarryCoin['funding']; bars: Candle[] } | null>()
  for (const key of Object.keys(loaded.data).sort()) {
    const spot = parseSegmentKey(key).symbol
    let found: { perp: string; funding: CarryCoin['funding']; bars: Candle[] } | null = null
    for (const perp of perpCandidates(spot)) {
      if (!cache.has(perp)) {
        const [f, k] = await Promise.all([
          readFunding(perp, o.dataDir),
          readPerpKlines(perp, o.dataDir),
        ])
        cache.set(perp, f && k ? { funding: f.points, bars: k.candles } : null)
      }
      const hit = cache.get(perp)
      if (hit) {
        found = { perp, ...hit }
        break
      }
    }
    if (!found) {
      noPerp.push(key)
      continue
    }
    coins.push({
      key,
      perp: found.perp,
      mult: multOf(found.perp, spot),
      spot: byDay(loaded.data[key], from, to),
      perpBars: byDay(found.bars, from, to),
      funding: found.funding.filter((p) => p.time >= from * DAY_MS && p.time < to * DAY_MS),
    })
  }
  const membership = MembershipIndex.fromDocument(o.universe)
  return {
    input: { coins, isMember: (k, t) => membership.isMember(k, t) },
    noPerp,
    dataNote: `spot ${loaded.dataHash.slice(0, 12)}; ${coins.length} listings with perp data, ${noPerp.length} without`,
  }
}
