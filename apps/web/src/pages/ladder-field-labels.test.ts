import { describe, expect, it } from 'vitest'
import { ladderFieldLabels } from './ladder-field-labels'

describe('ladderFieldLabels', () => {
  it('labels long range relative to SL and fill order', () => {
    const labels = ladderFieldLabels('long')
    expect(labels.rangeStart).toContain('nearest SL')
    expect(labels.rangeEnd).toContain('first fill')
    expect(labels.stopLoss).toContain('below')
    expect(labels.takeProfit).toContain('above')
  })

  it('labels short range relative to SL and fill order', () => {
    const labels = ladderFieldLabels('short')
    expect(labels.rangeStart).toContain('first fill')
    expect(labels.rangeEnd).toContain('nearest SL')
    expect(labels.stopLoss).toContain('above')
    expect(labels.takeProfit).toContain('below')
  })
})
