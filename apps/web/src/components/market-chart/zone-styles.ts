import type { MarketStructure, SrZone } from '@alertrade/core'

export type ChartZoneBand = {
  low: number
  high: number
  label: string
  fill: string
  border: string
  dashed?: boolean
  timeFrom?: number
  timeTo?: number
}

const PALETTE = {
  '1d-support': { fill: 'rgba(52, 211, 153, 0.22)', border: 'rgba(52, 211, 153, 0.65)' },
  '1d-resistance': { fill: 'rgba(248, 113, 113, 0.22)', border: 'rgba(248, 113, 113, 0.65)' },
  '4h-support': { fill: 'rgba(167, 139, 250, 0.18)', border: 'rgba(167, 139, 250, 0.55)' },
  '4h-resistance': { fill: 'rgba(244, 114, 182, 0.18)', border: 'rgba(244, 114, 182, 0.55)' },
  '1h-support': { fill: 'rgba(96, 165, 250, 0.18)', border: 'rgba(96, 165, 250, 0.55)' },
  '1h-resistance': { fill: 'rgba(251, 146, 60, 0.18)', border: 'rgba(251, 146, 60, 0.55)' },
} as const

function zoneToBand(zone: SrZone, useTouchSpan: boolean): ChartZoneBand {
  const key = `${zone.timeframe}-${zone.kind}` as keyof typeof PALETTE
  const tf = zone.timeframe.toUpperCase()
  const kind = zone.kind === 'support' ? 'Support' : 'Resistance'
  return {
    low: zone.low,
    high: zone.high,
    label: `${tf} ${kind}`,
    ...PALETTE[key],
    timeFrom: useTouchSpan ? zone.firstTouchTime : undefined,
    timeTo: useTouchSpan ? zone.lastTouchTime : undefined,
  }
}

export function structureToBands(structure: MarketStructure, useTouchSpan = false): ChartZoneBand[] {
  return [
    structure.majorSupport,
    structure.majorResistance,
    structure.midSupport,
    structure.midResistance,
    structure.minorSupport,
    structure.minorResistance,
  ]
    .filter((z): z is SrZone => z !== null)
    .map((z) => zoneToBand(z, useTouchSpan))
}
