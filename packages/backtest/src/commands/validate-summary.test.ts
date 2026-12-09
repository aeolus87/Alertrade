import { describe, expect, it } from 'vitest'
import type { ValidationReport } from '../types.js'
import { renderValidationSummary } from './validate.js'

function report(gates: Array<{ id: string; status: string; notes: string[] }>): ValidationReport {
  return {
    spec: {
      strategyId: 'X',
      exchange: 'binance',
      basket: 'majors',
      symbols: [],
      interval: '4h',
      window: { start: '2019-01-01', end: '2024-01-01' },
    },
    stage: 'is',
    gates: gates.map((g) => ({ name: g.id, measured: {}, threshold: {}, ...g })),
    verdict: 'FAIL',
    forced: false,
    timings: { total: 1000 },
    placebo: null,
    registerRunId: null,
  } as unknown as ValidationReport
}

describe('renderValidationSummary', () => {
  it('leads a failed gate with the note whose verdict suffix is "→ FAIL", not the first note', () => {
    const out = renderValidationSummary(
      report([
        {
          id: '5-cross-feed',
          status: 'fail',
          notes: [
            'coinbase …: ratio 1.07, same sign → pass',
            'mexc …: ratio 0.37 (outside [1/2, 2]) → FAIL',
          ],
        },
      ]),
      '/tmp/out',
    )
    expect(out).toMatch(/5-cross-feed\s+mexc/)
    expect(out).not.toMatch(/5-cross-feed\s+coinbase/)
  })

  it('still prefers a "FAIL" prefix and falls back to the first note', () => {
    const out = renderValidationSummary(
      report([
        {
          id: '1-is',
          status: 'fail',
          notes: ['trades 300 ≥ 200', 'FAIL expectancy 0.05R < 0.10R'],
        },
        { id: '3-placebo', status: 'pass', notes: ['rank 97.0'] },
      ]),
      '/tmp/out',
    )
    expect(out).toMatch(/1-is\s+FAIL expectancy/)
    expect(out).toMatch(/3-placebo\s+rank 97\.0/)
  })
})
