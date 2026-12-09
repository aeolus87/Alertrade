import { describe, expect, it } from 'vitest'
import { getStrategy } from '../strategies/index.js'
import { int, num } from '../strategies/lib/params.js'
import type { Params } from '../types.js'
import {
  floatNeighbours,
  integerNeighbours,
  perturbationPlan,
  roundSignificant,
  runNeighbours,
} from './perturb.js'

describe('perturbation rules', () => {
  it('perturbs every numeric parameter ±20%, one at a time, and lists booleans, strings and zeros as skipped', () => {
    const plan = perturbationPlan({ fast: 50, mult: 1.5, flag: true, mode: 'swing', buffer: 0 })
    expect(plan.neighbours.map((n) => `${n.key}=${n.value}`)).toStrictEqual([
      'fast=40',
      'fast=60',
      'mult=1.2',
      'mult=1.8',
    ])
    expect(plan.skipped.map((s) => s.key)).toStrictEqual(['flag', 'mode', 'buffer'])
    expect(plan.skipped[0].reason).toMatch(/boolean/)
    expect(plan.skipped[1].reason).toMatch(/string/)
    expect(plan.skipped[2].reason).toMatch(/zero/)
  })

  it('strips float noise', () => {
    expect(floatNeighbours(0.25)).toStrictEqual([0.2, 0.3])
    expect(floatNeighbours(3)).toStrictEqual([2.4, 3.6])
    expect(roundSignificant(0.1 + 0.2)).toBe(0.3)
  })

  it('keeps integers integer and always moves at least one step', () => {
    expect(integerNeighbours(14)).toStrictEqual([11, 17])
    expect(integerNeighbours(10)).toStrictEqual([8, 12])
    expect(integerNeighbours(3)).toStrictEqual([2, 4])
    expect(integerNeighbours(2)).toStrictEqual([1, 3])
    expect(integerNeighbours(1)).toStrictEqual([0, 2])
    expect(integerNeighbours(200)).toStrictEqual([160, 240])
  })

  it('retries a value rejected as non-integer as the integer neighbour; other rejections are invalid, never replaced', () => {
    const seen: Params[] = []
    const outcomes = runNeighbours(
      { period: 14, mult: 3, count: 1 },
      perturbationPlan({ period: 14, mult: 3, count: 1 }),
      (p) => {
        seen.push(p)
        int(p, 'period', 'T')
        num(p, 'mult', 'T')
        int(p, 'count', 'T')
        return (p.period as number) + (p.mult as number)
      },
    )
    expect(
      outcomes.map(
        (o) =>
          `${o.neighbour.key}=${o.neighbour.value}${o.neighbour.integer ? 'i' : ''}${o.error ? '!' : ''}`,
      ),
    ).toStrictEqual(['period=11i', 'period=17i', 'mult=2.4', 'mult=3.6', 'count=0i!', 'count=2i'])
    expect(outcomes[4].error).toMatch(/must be an integer >= 1 \(got 0\)/)
    // Every successful run kept the other parameters at base.
    expect(outcomes[2].result).toBe(14 + 2.4)
    // The fractional probes were tried once and never reported.
    expect(seen.some((p) => p.period === 11.2)).toBe(true)
    expect(outcomes.some((o) => o.neighbour.value === 11.2)).toBe(false)
  })

  it('treats a parameter with an integer default that accepts fractions as a float (e.g. a 2R target)', () => {
    const outcomes = runNeighbours({ targetR: 2 }, perturbationPlan({ targetR: 2 }), (p) =>
      num(p, 'targetR', 'T'),
    )
    expect(outcomes.map((o) => o.neighbour.value)).toStrictEqual([1.6, 2.4])
    expect(outcomes.every((o) => !o.neighbour.integer)).toBe(true)
  })

  it('produces valid integer neighbours for every registered strategy parameter read with int()', () => {
    // BASE-3: emaFast/emaSlow/atrPeriod are int(), atrStopMult is num().
    const strategy = getStrategy('BASE-3')
    const outcomes = runNeighbours(
      strategy.defaultParams,
      perturbationPlan(strategy.defaultParams),
      (p) => {
        int(p, 'emaFast', 'BASE-3')
        int(p, 'emaSlow', 'BASE-3')
        int(p, 'atrPeriod', 'BASE-3')
        return num(p, 'atrStopMult', 'BASE-3')
      },
    )
    expect(outcomes.map((o) => `${o.neighbour.key}=${o.neighbour.value}`)).toStrictEqual([
      'emaFast=40',
      'emaFast=60',
      'emaSlow=160',
      'emaSlow=240',
      'atrPeriod=11',
      'atrPeriod=17',
      'atrStopMult=2.4',
      'atrStopMult=3.6',
    ])
    expect(outcomes.every((o) => o.error === undefined)).toBe(true)
  })
})
