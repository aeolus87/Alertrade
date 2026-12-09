/**
 * The impact check of the 2026-12-08 engine revision (slot-order-impact.ts): the price-rule
 * emulation used to attribute differences, the run comparison and the verdict assessment.
 */
import { describe, expect, it } from 'vitest'
import { drive, candles, scripted, testConfig } from '../engine/test-helpers.js'
import type { Metrics, Signal } from '../types.js'
import {
  flipAssessment,
  runMismatches,
  withPriceRule,
  type PastRun,
  type VariantResult,
} from './slot-order-impact.js'

const FLAT: [number, number, number, number] = [100, 100, 100, 100]

describe('withPriceRule', () => {
  const signals: Signal[] = [
    { side: 'long', entry: 'market', stop: 95 },
    { side: 'long', entry: 'market', stop: -1 },
    { side: 'long', entry: 'market', stop: 0 },
    { side: 'short', entry: 'market', stop: 105, target: -10 },
    { side: 'short', entry: 'market', stop: 105, target: 90 },
    { side: 'short', entry: 'limit', price: -1, stop: 5 },
    { side: 'long', entry: 'market', stop: 95, target: Number.NaN },
  ]
  // A one-bar time stop frees the symbol every bar, so every signal reaches acceptSignal.
  const strategy = scripted({
    signal: (ctx) => ({ ...signals[ctx.index % signals.length], timeStopBars: 1 }),
  })
  const bars = candles(Array.from({ length: 30 }, () => FLAT))

  it('changes nothing on the revised engine (it emulates exactly what that engine blocks)', () => {
    const plain = drive(strategy, bars, testConfig())
    const wrapped = drive(withPriceRule(strategy), bars, testConfig())
    expect(plain.blocked.some((b) => b.reason === 'invalid-stop')).toBe(true)
    expect(plain.trades.length).toBeGreaterThan(0)
    expect(wrapped.trades).toEqual(plain.trades)
    expect(wrapped.blocked).toEqual(plain.blocked)
  })

  it('turns a bracket with a price <= 0 into one with stop NaN and no target', () => {
    const ctx = { index: 3 } as Parameters<typeof strategy.onBar>[0]
    expect(withPriceRule(strategy).onBar(ctx)).toEqual({
      side: 'short',
      entry: 'market',
      stop: Number.NaN,
      target: undefined,
      timeStopBars: 1,
    })
    expect(withPriceRule(strategy).onBar({ ...ctx, index: 4 })).toEqual({
      ...signals[4],
      timeStopBars: 1,
    })
  })
})

describe('runMismatches', () => {
  const metrics = { trades: 1, expectancyR: 0.5 } as Metrics
  it('compares only the parts the reference stores, after a JSON round trip', () => {
    expect(runMismatches({ metrics, trades: [] }, { metrics })).toEqual([])
    expect(
      runMismatches({ metrics: { ...metrics, sharpe: Number.NaN } }, {
        metrics: { ...metrics, sharpe: null },
      } as never),
    ).toEqual([])
    expect(runMismatches({ metrics, blocked: [] }, { metrics: { ...metrics, trades: 2 } })).toEqual(
      ['metrics'],
    )
  })
})

describe('flipAssessment', () => {
  const past = (failedGates: string[], kind: PastRun['kind'] = 'validate') =>
    ({ kind, verdict: kind === 'validate' ? 'FAIL' : null, failedGates }) as PastRun
  const v = (label: string, stage1: VariantResult['stage1']) => ({ label, stage1 }) as VariantResult

  it('no flip while 1-is fails under every rerun', () => {
    expect(flipAssessment(past(['1-is']), [v('symbol', 'fail'), v('seed 1', 'fail')])).toBe(
      'no: 1-is fails under all 2 reruns',
    )
  })

  it('a pass when 1-is was the only blocker is a possible flip, never a verdict', () => {
    expect(flipAssessment(past(['1-is']), [v('symbol', 'fail'), v('seed 1', 'pass')])).toMatch(
      /^possible: 1-is passes under seed 1 .*only a new \(registered\) validation can tell$/,
    )
    expect(flipAssessment(past(['1-is', 'ruin']), [v('seed 2', 'pass')])).toMatch(
      /also failed ruin \(not rerun\)/,
    )
  })

  it('exploratory runs have no verdict', () => {
    expect(flipAssessment(past([], 'run'), [v('seed 1', 'pass')])).toBe(
      'n/a (exploratory run, no verdict)',
    )
  })
})
