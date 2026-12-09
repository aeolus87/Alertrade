import { atrSeries } from '@alertrade/core'
import { describe, expect, it } from 'vitest'
import { runBacktest } from '../engine/run.js'
import { testConfig } from '../engine/test-helpers.js'
import { SYNTH_T0, syntheticCandles } from '../strategies/test-utils.js'
import { INTERVAL_MS, type Candle, type Strategy } from '../types.js'
import { PLACEBO } from './constants.js'
import {
  calibrateProbability,
  derivePlaceboMatch,
  initialProbability,
  placeboJobs,
} from './placebo.js'
import {
  createPlaceboRunner,
  packCandles,
  runPlaceboJob,
  unpackCandles,
  type PlaceboWorkload,
} from './placebo-pool.js'
import { placeboParams, placeboStrategy } from './placebo-strategy.js'
import { median } from './stats.js'

const DAY = INTERVAL_MS['1d']
const data: Record<string, Candle[]> = {
  AAAUSDT: syntheticCandles('1d', 1500, 11),
  BBBUSDT: syntheticCandles('1d', 1500, 12),
  CCCUSDT: syntheticCandles('1d', 1500, 13),
}
const start = SYNTH_T0 + 100 * DAY
const end = SYNTH_T0 + 1500 * DAY
const config = testConfig({ maxConcurrentPositions: 3 })

/** Two-sided test strategy: 70% longs, 1.5 ATR stop, 2R target. */
function sampleStrategy(sides: Array<'long' | 'short'> = ['long', 'short']): Strategy {
  return {
    id: 'SAMPLE',
    name: 'sample',
    interval: '1d',
    warmupBars: 20,
    defaultParams: {},
    sides,
    onBar(ctx) {
      const bar = ctx.candles[ctx.index]
      const k = Math.round(bar.openTime / DAY)
      if (k % 9 !== 0) return null
      const atr = ctx.memo('atr', () => atrSeries(ctx.candles as Candle[], 14))[ctx.index]
      if (!(atr > 0)) return null
      const long = sides.length === 1 ? sides[0] === 'long' : k % 10 < 7
      const d = long ? 1 : -1
      return {
        side: long ? 'long' : 'short',
        entry: 'market',
        stop: bar.close - d * 1.5 * atr,
        target: bar.close + d * 3 * atr,
      }
    },
  }
}

function strategyRun(strategy: Strategy) {
  return runBacktest({ strategy, config, data, start, end })
}

describe('placebo matching', () => {
  it('derives side mix, holding time, stop in ATR and target in R from the strategy trades', () => {
    const result = strategyRun(sampleStrategy())
    const match = derivePlaceboMatch(result.trades, data, '1d', ['long', 'short'])
    expect(match).not.toBeNull()
    const m = match!
    const longs = result.trades.filter((t) => t.side === 'long').length / result.trades.length
    expect(m.targetTrades).toBe(result.trades.length)
    expect(m.shape.longShare).toBeCloseTo(longs, 10)
    expect(m.shape.longShare).toBeGreaterThan(0.6)
    expect(m.shape.timeStopBars).toBe(
      Math.max(1, Math.round(median(result.trades.map((t) => t.barsHeld)))),
    )
    // Stops were 1.5 ATR from the signal close; the fill at the next open moves |entry − stop| a little.
    expect(m.shape.atrStop).toBeGreaterThan(1.2)
    expect(m.shape.atrStop).toBeLessThan(1.8)
    expect(m.shape.rr).not.toBeNull()
    expect(m.shape.rr!).toBeGreaterThan(1.6)
    expect(m.shape.rr!).toBeLessThan(2.4)
    expect(m.strategy.stopSamples).toBe(result.trades.length)
  })

  it('a one-sided strategy gets a one-sided placebo, and no target when the strategy has none', () => {
    const base = sampleStrategy(['long'])
    const noTarget: Strategy = {
      ...base,
      onBar: (ctx) => {
        const s = base.onBar(ctx)
        return s && { ...s, target: undefined }
      },
    }
    const result = strategyRun(noTarget)
    const m = derivePlaceboMatch(result.trades, data, '1d', ['long'])!
    expect(m.shape.longShare).toBe(1)
    expect(m.shape.rr).toBeNull()
    const workload: PlaceboWorkload = {
      shape: m.shape,
      interval: '1d',
      config,
      start,
      end,
      packed: packCandles(data),
    }
    const r = runBacktest({
      strategy: placeboStrategy('1d', m.shape),
      params: placeboParams(m.shape, 3, 0.05),
      config,
      data,
      start,
      end,
    })
    expect(r.trades.length).toBeGreaterThan(20)
    expect(r.trades.every((t) => t.side === 'long')).toBe(true)
    expect(r.trades.every((t) => t.target === undefined)).toBe(true)
    expect(r.trades.every((t) => t.barsHeld <= m.shape.timeStopBars)).toBe(true)
    expect(
      runPlaceboJob(workload, unpackCandles(workload.packed), { seed: 3, probability: 0.05 })
        .longShare,
    ).toBe(1)
  })

  it('calibrates the trade count within ±10% and matches the side mix; runs are deterministic per seed', async () => {
    const result = strategyRun(sampleStrategy())
    const m = derivePlaceboMatch(result.trades, data, '1d', ['long', 'short'])!
    const workload: PlaceboWorkload = {
      shape: m.shape,
      interval: '1d',
      config,
      start,
      end,
      packed: packCandles(data),
    }
    const runner = await createPlaceboRunner(workload, 0)
    expect(runner.workers).toBe(0)
    const bars = 3 * 1400
    const calibration = await calibrateProbability(
      runner,
      m.targetTrades,
      initialProbability(m.targetTrades, bars, m.shape.timeStopBars),
      {
        seeds: [1_000_001, 1_000_002, 1_000_003, 1_000_004],
        tolerance: PLACEBO.calibrationTolerance,
        maxIterations: PLACEBO.calibrationMaxIterations,
      },
    )
    expect(calibration.reachable).toBe(true)
    expect(Math.abs(calibration.meanTrades - m.targetTrades) / m.targetTrades).toBeLessThanOrEqual(
      0.05,
    )

    const jobs = placeboJobs(30, 1, calibration.probability)
    const runs = await runner.run(jobs)
    const trades = runs.map((r) => r.trades)
    expect(Math.abs(median(trades) - m.targetTrades)).toBeLessThanOrEqual(
      PLACEBO.tradeTolerance * m.targetTrades,
    )
    const allLongShare = median(runs.map((r) => r.longShare))
    expect(Math.abs(allLongShare - m.shape.longShare)).toBeLessThan(0.08)

    // Determinism: same seeds → identical runs; another seed → a different run.
    const again = await runner.run(jobs.slice(0, 5))
    expect(again).toStrictEqual(runs.slice(0, 5))
    expect(runs[0].expectancyR).not.toBe(runs[1].expectancyR)
    expect(runs.map((r) => r.seed)).toStrictEqual(Array.from({ length: 30 }, (_, i) => i + 1))
    await runner.close()
  })

  it('packs candles into shared memory losslessly', () => {
    const packed = packCandles(data)
    expect(packed.AAAUSDT.buffer).toBeInstanceOf(SharedArrayBuffer)
    expect(unpackCandles(packed)).toStrictEqual(data)
  })

  it('mirrors stop and target for short placebo entries', () => {
    const shape = { atrPeriod: 14, atrStop: 2, rr: 1.5, timeStopBars: 5, longShare: 0 }
    const r = runBacktest({
      strategy: placeboStrategy('1d', shape),
      params: placeboParams(shape, 9, 0.1),
      config,
      data,
      start,
      end,
    })
    expect(r.trades.length).toBeGreaterThan(10)
    for (const t of r.trades) {
      expect(t.side).toBe('short')
      expect(t.initialStop).toBeGreaterThan(t.entryPrice)
      expect(t.target!).toBeLessThan(t.initialStop)
    }
  })
})
