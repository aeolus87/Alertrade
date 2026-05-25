import type { ChartInterval } from './chart-intervals.js'
import { normalizeChartInterval } from './chart-intervals.js'
import type { FvgMitigationMode } from './fvg.js'

export type UserPreferences = {
  defaultChartInterval: ChartInterval
  showFvgs: boolean
  unmitigatedOnly: boolean
  showSr: boolean
  showHtfFvgs: boolean
  useTouchSpan: boolean
  pageLimit: number
  defaultLadderEntries: 2 | 3 | 4 | 5
  defaultRiskBudget: number
  defaultLeverage: number
  showOrderBlocks: boolean
  fvgMitigationMode: FvgMitigationMode
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  defaultChartInterval: '1h',
  showFvgs: false,
  unmitigatedOnly: true,
  showSr: true,
  showHtfFvgs: false,
  useTouchSpan: false,
  pageLimit: 25,
  defaultLadderEntries: 3,
  defaultRiskBudget: 5,
  defaultLeverage: 200,
  showOrderBlocks: false,
  fvgMitigationMode: 'wick',
}

export function mergeUserPreferences(patch: Partial<UserPreferences>): UserPreferences {
  const merged = { ...DEFAULT_USER_PREFERENCES, ...patch }
  return {
    ...merged,
    defaultChartInterval: normalizeChartInterval(merged.defaultChartInterval),
    pageLimit: [25, 50, 100].includes(merged.pageLimit) ? merged.pageLimit : DEFAULT_USER_PREFERENCES.pageLimit,
    defaultLadderEntries: ([2, 3, 4, 5] as const).includes(merged.defaultLadderEntries)
      ? merged.defaultLadderEntries
      : DEFAULT_USER_PREFERENCES.defaultLadderEntries,
    fvgMitigationMode: merged.fvgMitigationMode === 'ce50' ? 'ce50' : 'wick',
  }
}
