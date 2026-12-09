import { describe, expect, it } from 'vitest'
import { getStrategy, isDocumented, listStrategies, parseParamOverrides } from './index.js'

describe('strategy registry', () => {
  it('registers the wave 0-5 cards and our own', () => {
    expect(listStrategies().map((s) => s.id)).toStrictEqual([
      'BASE-2',
      'BASE-3',
      'PA-14',
      'PA-13',
      'TEAM-01',
      'CB-02',
      'PA-10',
      'CR-02',
      'F1-LEVEL-PULLBACK',
      'F7-FRESH-ZONE',
      'F6-COMPRESSION-BO',
      'F5-BREAKOUT-RETEST',
      'F3-RANGE-REVERSAL',
      'F4-FALSE-BREAKOUT',
      'F8-VOLUME-SIGNAL',
      'F9-MTF',
      'F10-COUNTER-TREND',
      'AT-01',
      'AT-01B',
      'AT-02',
      'AT-03',
      'AT-04',
      'AT-05',
      'AT-09',
      'AT-10',
    ])
    expect(() => getStrategy('NOPE')).toThrow(/Unknown strategy: NOPE/)
  })

  it.each(listStrategies().map((s) => [s.id, s] as const))(
    '%s documents every parameter and its source',
    (_id, s) => {
      expect(isDocumented(s)).toBe(true)
      if (!isDocumented(s)) return
      expect(Object.keys(s.paramDocs).sort()).toStrictEqual(Object.keys(s.defaultParams).sort())
      for (const [key, doc] of Object.entries(s.paramDocs)) {
        expect(doc.description.length, key).toBeGreaterThan(5)
        const def = s.defaultParams[key]
        if (doc.values) expect(doc.values, key).toContain(def)
      }
      expect(s.source).toMatch(/\.md#/)
      expect(s.sides.length).toBeGreaterThan(0)
    },
  )

  it('parses --param overrides to the default type and rejects bad input', () => {
    const s = getStrategy('TEAM-01')
    expect(
      parseParamOverrides(s, ['oversold=25', 'haNoWick=true', 'exitMode=haAfter1R']),
    ).toStrictEqual({
      oversold: 25,
      haNoWick: true,
      exitMode: 'haAfter1R',
    })
    expect(() => parseParamOverrides(s, ['nope=1'])).toThrow(/no parameter 'nope'/)
    expect(() => parseParamOverrides(s, ['oversold=abc'])).toThrow(/must be a number/)
    expect(() => parseParamOverrides(s, ['haNoWick=yes'])).toThrow(/true or false/)
    expect(() => parseParamOverrides(s, ['exitMode=sometimes'])).toThrow(
      /one of target \| haAfter1R/,
    )
    expect(() => parseParamOverrides(s, ['oversold'])).toThrow(/key=value/)
  })
})
