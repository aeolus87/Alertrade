import { describe, it, expect } from 'vitest'
import { buildLadderChartLevels, buildSlTpBands, resolveAxisLabels, type LadderChartLevel } from './ladder-chart-levels'

describe('buildSlTpBands', () => {
  const window = { timeFrom: 1, timeTo: 2 }

  it('anchors short zones at avg entry so SL and TP blocks match distance', () => {
    const bands = buildSlTpBands('short', 0.12, 0.13, 0.11, window)
    expect(bands[0]).toMatchObject({ low: 0.12, high: 0.13, label: 'Stop loss' })
    expect(bands[1]).toMatchObject({ low: 0.11, high: 0.12, label: 'Take profit' })
    expect(bands[0].high - bands[0].low).toBeCloseTo(bands[1].high - bands[1].low)
  })

  it('anchors long zones at avg entry', () => {
    const bands = buildSlTpBands('long', 100, 95, 110, window)
    expect(bands[0]).toMatchObject({ low: 95, high: 100, label: 'Stop loss' })
    expect(bands[1]).toMatchObject({ low: 100, high: 110, label: 'Take profit' })
  })
})

describe('resolveAxisLabels', () => {
  it('hides avg when it sits on current price', () => {
    const levels: LadderChartLevel[] = [
      {
        kind: 'sl',
        price: 0.13,
        title: 'SL',
        color: '#f87171',
        lineStyle: 0,
        lineWidth: 2,
        axisLabelVisible: true,
      },
      {
        kind: 'tp',
        price: 0.11,
        title: 'TP',
        color: '#34d399',
        lineStyle: 0,
        lineWidth: 2,
        axisLabelVisible: true,
      },
      {
        kind: 'avg',
        price: 0.12,
        title: 'Avg',
        color: '#fbbf24',
        lineStyle: 2,
        lineWidth: 1,
        axisLabelVisible: true,
      },
    ]

    const resolved = resolveAxisLabels(levels, 0.12)
    expect(resolved.find((l) => l.kind === 'sl')?.axisLabelVisible).toBe(true)
    expect(resolved.find((l) => l.kind === 'tp')?.axisLabelVisible).toBe(true)
    expect(resolved.find((l) => l.kind === 'avg')?.axisLabelVisible).toBe(false)
  })
})

describe('buildLadderChartLevels', () => {
  it('does not put axis labels on individual entries', () => {
    const levels = buildLadderChartLevels(
      'short',
      0.13,
      0.11,
      [
        { index: 1, price: 0.1216, weight: 1, entryRisk: 1, position: 1, margin: 1, contracts: 1, liqPrice: 1, pnlIfSl: 1, pnlIfTp: 1 },
        { index: 2, price: 0.12, weight: 3, entryRisk: 1, position: 1, margin: 1, contracts: 1, liqPrice: 1, pnlIfSl: 1, pnlIfTp: 1 },
        { index: 3, price: 0.1185, weight: 9, entryRisk: 1, position: 1, margin: 1, contracts: 1, liqPrice: 1, pnlIfSl: 1, pnlIfTp: 1 },
      ],
      0.12,
      0.12,
    )

    const entryLabels = levels.filter((l) => l.kind === 'entry')
    expect(entryLabels.every((l) => l.axisLabelVisible === false)).toBe(true)
    expect(levels.filter((l) => l.axisLabelVisible).length).toBeLessThanOrEqual(3)
  })
})
