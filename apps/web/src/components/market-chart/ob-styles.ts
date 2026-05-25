import type { OrderBlock } from '@alertrade/core'
import type { ChartZoneBand } from './zone-styles'

const UNMITIGATED = {
  bullish: { fill: 'rgba(251, 191, 36, 0.22)', border: 'rgba(251, 191, 36, 0.7)' },
  bearish: { fill: 'rgba(167, 139, 250, 0.22)', border: 'rgba(167, 139, 250, 0.7)' },
} as const

const MITIGATED = {
  fill: 'rgba(115, 115, 115, 0.1)',
  border: 'rgba(115, 115, 115, 0.35)',
}

export function orderBlockToBand(ob: OrderBlock): ChartZoneBand {
  const dir = ob.direction === 'bullish' ? 'Bull' : 'Bear'
  const mitigated = ob.status === 'mitigated'
  const palette = mitigated ? MITIGATED : UNMITIGATED[ob.direction]

  return {
    low: ob.low,
    high: ob.high,
    label: `${dir} OB (${mitigated ? 'mitigated' : 'open'})`,
    fill: palette.fill,
    border: palette.border,
    dashed: mitigated,
    timeFrom: ob.formedAt,
  }
}

export function orderBlocksToBands(blocks: OrderBlock[]): ChartZoneBand[] {
  return blocks.map(orderBlockToBand)
}
