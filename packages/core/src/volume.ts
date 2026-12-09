import type { Candle } from './market.js'

export const DEFAULT_VOLUME_LOOKBACK = 20

const CLIMAX_MULT = 2
const HIGH_MULT = 1.5
const DEAD_MULT = 0.6

export type VolumeLevel = 'dead' | 'normal' | 'high' | 'climax'

export type VolumeAnalysis = {
  relativeVolume: number
  level: VolumeLevel
  isClimax: boolean
  isDeadVolume: boolean
}

const NEUTRAL_VOLUME: VolumeAnalysis = {
  relativeVolume: 1,
  level: 'normal',
  isClimax: false,
  isDeadVolume: false,
}

export function trailingAvgVolume(candles: Candle[], lookback = DEFAULT_VOLUME_LOOKBACK): number {
  if (candles.length < 2) return 0
  const end = candles.length - 1
  const start = Math.max(0, end - lookback)
  const slice = candles.slice(start, end)
  if (!slice.length) return 0
  return slice.reduce((sum, c) => sum + c.volume, 0) / slice.length
}

export function analyzeVolume(
  candles: Candle[],
  lookback = DEFAULT_VOLUME_LOOKBACK,
): VolumeAnalysis {
  const avg = trailingAvgVolume(candles, lookback)
  const last = candles[candles.length - 1]
  if (!last || avg <= 0) return NEUTRAL_VOLUME

  const relativeVolume = last.volume / avg
  let level: VolumeLevel = 'normal'
  if (relativeVolume >= CLIMAX_MULT) level = 'climax'
  else if (relativeVolume >= HIGH_MULT) level = 'high'
  else if (relativeVolume <= DEAD_MULT) level = 'dead'

  return {
    relativeVolume,
    level,
    isClimax: level === 'climax',
    isDeadVolume: level === 'dead',
  }
}

export function volumeStrengthBonus(analysis: VolumeAnalysis): number {
  if (analysis.level === 'climax') return 15
  if (analysis.level === 'high') return 8
  return 0
}

export function volumeConfirmsEntry(analysis: VolumeAnalysis): boolean {
  return analysis.level === 'high' || analysis.level === 'climax'
}
