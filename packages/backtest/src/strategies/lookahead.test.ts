/**
 * Generic lookahead guard, run for EVERY registered strategy (types.ts timing model):
 *  - on a deterministic synthetic market (>= 3,000 base bars plus its declared HTF series resampled
 *    from it), the signal from onBar at ~30 sampled bars t must deep-equal the signal computed on
 *    arrays truncated to t + 1 (HTF views truncated to the bars closed by then);
 *  - the same for manage() with positions opened from the strategy's own signals;
 *  - every strategy must signal at least once on that data (so the parity checks aren't vacuous);
 *  - a full engine run (the synthetic coin plus a synthetic BTCUSDT, for ctx.peer) works, is
 *    deterministic, and a JSON snapshot/restore mid-run reproduces it exactly (strategies keep no
 *    hidden state; peer candles are primed after the restore, as the paper bot does).
 */
import { describe, expect, it } from 'vitest'
import { BarFeed } from '../engine/feed.js'
import { runBacktest } from '../engine/run.js'
import { Simulator, type SimulatorState } from '../engine/simulator.js'
import {
  DEFAULT_COSTS,
  DEFAULT_RISK,
  INTERVAL_MS,
  type EngineConfig,
  type OpenPositionView,
  type Signal,
  type Strategy,
} from '../types.js'
import { listStrategies } from './index.js'
import { makeContext, syntheticMarket, type SyntheticMarket } from './test-utils.js'

const BARS = 3_200
const SEED = 20_240_601
const SAMPLES = 30

const CONFIG: EngineConfig = {
  costs: DEFAULT_COSTS,
  risk: { ...DEFAULT_RISK, maxLossesPerDay: 0, cooldownBarsAfterLoss: 0 },
}

interface Prepared {
  market: SyntheticMarket
  signals: Array<{ index: number; signal: Signal }>
}

const cache = new Map<string, Prepared>()

function prepare(strategy: Strategy): Prepared {
  const hit = cache.get(strategy.id)
  if (hit) return hit
  const market = syntheticMarket(strategy, BARS, SEED)
  const memo = new Map<string, unknown>()
  const signals: Prepared['signals'] = []
  for (let i = strategy.warmupBars; i < market.base.length; i++) {
    const signal = strategy.onBar(
      makeContext({ strategy, market, index: i, truncate: false, memo }),
    )
    if (signal) signals.push({ index: i, signal })
  }
  const prepared = { market, signals }
  cache.set(strategy.id, prepared)
  return prepared
}

/** Up to half the samples at signal bars (evenly picked), the rest evenly spaced. */
function sampleIndices(strategy: Strategy, p: Prepared): number[] {
  const out = new Set<number>()
  const n = p.market.base.length
  const fromSignals = Math.min(SAMPLES / 2, p.signals.length)
  for (let k = 0; k < fromSignals; k++) {
    out.add(p.signals[Math.floor((k * p.signals.length) / fromSignals)].index)
  }
  const first = strategy.warmupBars
  for (let k = 0; k < SAMPLES && out.size < SAMPLES; k++) {
    out.add(first + Math.floor((k * (n - 1 - first)) / (SAMPLES - 1)))
  }
  for (let extra = first + 1; out.size < SAMPLES && extra < n; extra += 37) out.add(extra)
  return [...out].sort((a, b) => a - b)
}

const strategies = listStrategies()

/** Deliberately leaky: peeks at the next bar's close (and the HTF bar still forming). */
const leaky: Strategy = {
  id: 'LEAKY',
  name: 'reads the future',
  interval: '1h',
  htfIntervals: ['4h'],
  warmupBars: 1,
  defaultParams: {},
  sides: ['long'],
  onBar(ctx) {
    const next = ctx.candles[ctx.index + 1]
    const htf = ctx.htf('4h')
    const forming = htf.candles[htf.index + 1]
    if (next === undefined || forming === undefined) return null
    const c = ctx.candles[ctx.index]
    return next.close > c.close && forming.close > c.close
      ? { side: 'long', entry: 'market', stop: c.low * 0.99 }
      : null
  },
}

describe('lookahead guard', () => {
  it('covers every registered strategy', () => {
    expect(strategies.length).toBeGreaterThanOrEqual(8)
  })

  it('detects a strategy that reads past ctx.index', () => {
    const p = prepare(leaky)
    const mismatches = sampleIndices(leaky, p).filter((index) => {
      const full = leaky.onBar(
        makeContext({ strategy: leaky, market: p.market, index, truncate: false }),
      )
      const cut = leaky.onBar(
        makeContext({ strategy: leaky, market: p.market, index, truncate: true }),
      )
      return JSON.stringify(full) !== JSON.stringify(cut)
    })
    expect(mismatches.length).toBeGreaterThan(0)
  })

  describe.each(strategies.map((s) => [s.id, s] as const))('%s', (_id, strategy) => {
    it('produces at least one signal on the synthetic market', () => {
      const p = prepare(strategy)
      expect(p.market.base.length).toBeGreaterThanOrEqual(3_000)
      for (const interval of strategy.htfIntervals ?? []) {
        expect(p.market.htf[interval]?.length ?? 0).toBeGreaterThan(0)
      }
      expect(p.signals.length).toBeGreaterThan(0)
      for (const { signal } of p.signals) expect(strategy.sides).toContain(signal.side)
    })

    it('onBar on truncated data equals onBar on full data', () => {
      const p = prepare(strategy)
      const memo = new Map<string, unknown>()
      const indices = sampleIndices(strategy, p)
      expect(indices.length).toBeGreaterThanOrEqual(SAMPLES - 2)
      let nonNull = 0
      for (const index of indices) {
        const full = strategy.onBar(
          makeContext({ strategy, market: p.market, index, truncate: false, memo }),
        )
        const cut = strategy.onBar(
          makeContext({ strategy, market: p.market, index, truncate: true }),
        )
        expect(cut, `${strategy.id} at bar ${index}`).toStrictEqual(full)
        if (full) nonNull++
      }
      expect(nonNull).toBeGreaterThan(0)
    })

    it('manage() on truncated data equals manage() on full data', () => {
      if (!strategy.manage) return
      const p = prepare(strategy)
      const memo = new Map<string, unknown>()
      const n = p.market.base.length
      const picks = p.signals.filter(
        (_, k) => k % Math.max(1, Math.floor(p.signals.length / 10)) === 0,
      )
      let checked = 0
      for (const { index: s, signal } of picks.slice(0, 10)) {
        if (s + 1 >= n) continue
        const fill = p.market.base[s + 1]
        for (const offset of [1, 4, 9]) {
          const t = s + offset
          if (t >= n) continue
          const position: OpenPositionView = {
            side: signal.side,
            entryTime: fill.openTime,
            entryPrice: signal.entry === 'market' ? fill.open : (signal.price as number),
            qty: 1,
            initialStop: signal.stop,
            stop: signal.stop,
            barsHeld: offset,
            ...(signal.target !== undefined ? { target: signal.target } : {}),
            ...(signal.tag !== undefined ? { tag: signal.tag } : {}),
          }
          const manage = strategy.manage.bind(strategy)
          const full = manage(
            makeContext({ strategy, market: p.market, index: t, truncate: false, memo, position }),
          )
          const cut = manage(
            makeContext({ strategy, market: p.market, index: t, truncate: true, position }),
          )
          expect(cut, `${strategy.id} manage at bar ${t}`).toStrictEqual(full)
          checked++
        }
      }
      expect(checked).toBeGreaterThan(0)
    })

    it('runs through the engine deterministically and survives snapshot/restore', () => {
      const p = prepare(strategy)
      // Two symbols: the synthetic coin and an independent synthetic BTCUSDT (ctx.peer).
      const data = { SYNUSDT: p.market.base, ...p.market.peers }
      const htfData = { SYNUSDT: p.market.htf, ...p.market.peerHtf }
      const a = runBacktest({ strategy, config: CONFIG, data, htfData })
      const b = runBacktest({ strategy, config: CONFIG, data, htfData })
      expect(a.trades.length + a.blocked.length).toBeGreaterThan(0)
      expect(b.trades).toStrictEqual(a.trades)
      expect(b.blocked).toStrictEqual(a.blocked)

      const feed = new BarFeed({ strategy, data, htfData })
      let sim = new Simulator({ strategy, config: CONFIG })
      const ms = INTERVAL_MS[strategy.interval]
      let step = 0
      while (!feed.done) {
        const t = feed.step(sim)
        sim.markToMarket(t + ms)
        if (++step === Math.floor(p.market.base.length / 2)) {
          const state = JSON.parse(JSON.stringify(sim.snapshot())) as SimulatorState
          sim = Simulator.restore(state, strategy)
          // Peer candles are not part of the snapshot: prime them as the paper bot does.
          for (const [symbol, candles] of Object.entries(data)) sim.observe(symbol, candles)
        }
      }
      sim.finish()
      expect(sim.trades).toStrictEqual(a.trades)
      expect(sim.blocked).toStrictEqual(a.blocked)
    })
  })
})
