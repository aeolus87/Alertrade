import type { FairValueGap } from '@alertrade/core'
import type { ChartZoneBand } from './zone-styles'

const UNMITIGATED = {
  bullish: { fill: 'rgba(167, 139, 250, 0.22)', border: 'rgba(167, 139, 250, 0.7)' },
  bearish: { fill: 'rgba(45, 212, 191, 0.2)', border: 'rgba(45, 212, 191, 0.65)' },
} as const

const MITIGATED = {
  fill: 'rgba(115, 115, 115, 0.12)',
  border: 'rgba(115, 115, 115, 0.4)',
}

export function fvgToBand(fvg: FairValueGap): ChartZoneBand {
  const dir = fvg.direction === 'bullish' ? 'Bullish' : 'Bearish'
  const tf = fvg.timeframe.toUpperCase()
  const mitigated = fvg.status === 'mitigated'
  const palette = mitigated ? MITIGATED : UNMITIGATED[fvg.direction]

  return {
    low: fvg.low,
    high: fvg.high,
    label: `${tf} ${dir} FVG (${mitigated ? 'mitigated' : 'open'})`,
    fill: palette.fill,
    border: palette.border,
    dashed: mitigated,
  }
}

export function fvgsToBands(fvgs: FairValueGap[]): ChartZoneBand[] {
  return fvgs.map(fvgToBand)
}
