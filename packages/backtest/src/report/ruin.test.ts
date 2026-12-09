import { describe, expect, it } from 'vitest'
import { runBacktest } from '../engine/run.js'
import { candles, scripted, testConfig, T0, H } from '../engine/test-helpers.js'
import { ruinGate } from '../validate/gates.js'
import { renderReport, renderSummary } from './markdown.js'
import { detectRuin, ruinSentence } from './ruin.js'

describe('detectRuin', () => {
  it('records the first time equity reaches zero and the lowest equity', () => {
    const day = 86_400_000
    const curve = [
      { time: T0, equity: 10_000 },
      { time: T0 + day, equity: 2_000 },
      { time: T0 + 2 * day, equity: 0 },
      { time: T0 + 3 * day, equity: -5_000 },
      { time: T0 + 4 * day, equity: 1_000 },
    ]
    const ruin = detectRuin(curve, 10_000, 1)
    expect(ruin).toStrictEqual({
      wipedOut: true,
      time: T0 + 2 * day,
      date: '2024-01-03',
      minEquity: -5_000,
      minEquityPct: -50,
      riskPct: 1,
    })
    expect(ruinSentence(ruin)).toBe('account wiped out on 2024-01-03 at 1% risk/trade')
    expect(ruinGate(ruin).status).toBe('fail')
  })

  it('is clean when equity stays above zero', () => {
    const ruin = detectRuin([{ time: T0, equity: 9_000 }], 10_000, 1)
    expect(ruin.wipedOut).toBe(false)
    expect(ruin.date).toBeNull()
    expect(ruinSentence(ruin)).toBeNull()
    expect(ruinGate(ruin).status).toBe('pass')
  })
})

describe('single-run report', () => {
  it('says "account wiped out on <date>" instead of a >100% drawdown, and keeps the R metrics', () => {
    // Every other bar: a long with a 1% stop that the next bar trades through; 60% risk per trade.
    const rows: Array<[number, number, number, number]> = []
    for (let i = 0; i < 12; i++)
      rows.push(i % 2 === 0 ? [100, 101, 99.8, 100] : [100, 100.5, 96, 97])
    const bars = candles(rows)
    const strategy = scripted({
      signal: (ctx) => (ctx.index % 2 === 0 ? { side: 'long', entry: 'market', stop: 99 } : null),
    })
    const config = testConfig({ riskPct: 60, maxNotionalPct: 100_000 })
    const result = runBacktest({ strategy, config, data: { TESTUSDT: bars } })
    const ruin = detectRuin(result.equity, 10_000, 60)
    expect(ruin.wipedOut).toBe(true)
    expect(result.metrics.maxDrawdownPct).toBeGreaterThan(100)
    const input = {
      result,
      strategy,
      candles: { TESTUSDT: bars },
      skipped: [],
      warmup: { TESTUSDT: 0 },
      start: T0,
      end: T0 + bars.length * H,
      overrides: {},
      allowBadData: false,
    }
    const report = renderReport(input)
    const headline = report.split('\n').find((l) => l.startsWith('**')) ?? ''
    expect(headline).toContain(`account wiped out on ${ruin.date} at 60% risk/trade`)
    expect(headline).not.toMatch(/max DD/)
    expect(report).toMatch(/\*\*Ruin: account wiped out on/)
    expect(report).toMatch(/\| Expectancy \(net\) \| −/)
    expect(renderSummary(input)).toContain(`account wiped out on ${ruin.date}`)
  })
})
