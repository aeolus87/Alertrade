import type { FairValueGap, MarketStructure, OrderBlock } from '@alertrade/core'
import type { ChartZoneBand } from './zone-styles'
import { fvgsToBands } from './fvg-styles'
import { orderBlocksToBands } from './ob-styles'
import { structureToBands } from './zone-styles'

export function buildChartBands(
  structure: MarketStructure,
  fvgs: FairValueGap[],
  showSr: boolean,
  showFvgs: boolean,
  useTouchSpan: boolean,
  orderBlocks: OrderBlock[] = [],
  showOrderBlocks = false,
): ChartZoneBand[] {
  const sr = showSr ? structureToBands(structure, useTouchSpan) : []
  const ob = showOrderBlocks && orderBlocks.length > 0 ? orderBlocksToBands(orderBlocks) : []
  if (!showFvgs || fvgs.length === 0) return [...sr, ...ob]
  return [...sr, ...fvgsToBands(fvgs), ...ob]
}
