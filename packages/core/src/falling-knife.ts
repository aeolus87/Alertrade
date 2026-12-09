import type { Candle } from './market.js'
import type { SetupTag } from './setups.js'
import { SETUP_LABELS } from './setups.js'
import { atrMultiple, atrSeries, latestAtr } from './indicators.js'

export type KnifeSeverity = 'none' | 'mild' | 'severe'

export type FallingKnifeResult = {
  isFallingKnife: boolean
  severity: KnifeSeverity
  reversalConfirmed: boolean
  consecutiveDownCloses: number
  rangeAtrMultiple: number
  atrBelowSupport: number
}

const WINDOW = 5
const RANGE_ATR_THRESHOLD = 1.8
const SEVERE_RANGE_ATR = 2.5
const MIN_DOWN_CLOSES = 3
const SEVERE_DOWN_CLOSES = 5
const SEVERE_BELOW_SUPPORT_ATR = 1

const NEUTRAL_KNIFE: FallingKnifeResult = {
  isFallingKnife: false,
  severity: 'none',
  reversalConfirmed: false,
  consecutiveDownCloses: 0,
  rangeAtrMultiple: 0,
  atrBelowSupport: 0,
}

function downCloseRunEndingAt(candles: Candle[], end: number): number {
  let count = 0
  for (let i = end; i > 0; i--) {
    if (candles[i].close < candles[i - 1].close) count++
    else break
  }
  return count
}

function isBullishEngulfing(prev: Candle, last: Candle): boolean {
  const prevBearish = prev.close < prev.open
  const lastBullish = last.close > last.open
  return prevBearish && lastBullish && last.close >= prev.open && last.open <= prev.close
}

function reversalAt(candles: Candle[], idx: number, supportPrice: number | null): boolean {
  const prev = candles[idx - 1]
  const cur = candles[idx]
  if (!prev || !cur) return false
  if (isBullishEngulfing(prev, cur)) return true
  if (cur.low > prev.low && cur.close > cur.open) return true
  if (supportPrice !== null && cur.low < supportPrice && cur.close > supportPrice) return true
  return false
}

function findClimax(
  candles: Candle[],
  atr: number[],
  start: number,
): { idx: number; mult: number } {
  let idx = -1
  let mult = 0
  for (let i = start; i < candles.length; i++) {
    const a = atr[i]
    if (!Number.isFinite(a) || a <= 0) continue
    if (candles[i].close >= candles[i - 1].close) continue
    const m = (candles[i].high - candles[i].low) / a
    if (m > mult) {
      mult = m
      idx = i
    }
  }
  return { idx, mult }
}

export function detectFallingKnife(
  candles: Candle[],
  supportPrice: number | null = null,
  period = 14,
): FallingKnifeResult {
  if (candles.length < period + 1) return NEUTRAL_KNIFE

  const atr = atrSeries(candles, period)
  const start = Math.max(1, candles.length - WINDOW)
  const { idx, mult } = findClimax(candles, atr, start)
  if (idx === -1) return NEUTRAL_KNIFE

  const consecutiveDownCloses = downCloseRunEndingAt(candles, idx)
  const last = candles[candles.length - 1]
  const latest = latestAtr(candles, period)
  const atrBelowSupport =
    supportPrice !== null && last.close < supportPrice
      ? atrMultiple(supportPrice - last.close, latest)
      : 0

  const isFallingKnife = mult >= RANGE_ATR_THRESHOLD && consecutiveDownCloses >= MIN_DOWN_CLOSES
  if (!isFallingKnife) {
    return { ...NEUTRAL_KNIFE, consecutiveDownCloses, rangeAtrMultiple: mult, atrBelowSupport }
  }

  let reversalConfirmed = false
  for (let j = idx + 1; j < candles.length; j++) {
    if (reversalAt(candles, j, supportPrice)) {
      reversalConfirmed = true
      break
    }
  }

  const severe =
    mult >= SEVERE_RANGE_ATR ||
    consecutiveDownCloses >= SEVERE_DOWN_CLOSES ||
    atrBelowSupport >= SEVERE_BELOW_SUPPORT_ATR

  return {
    isFallingKnife: true,
    severity: severe ? 'severe' : 'mild',
    reversalConfirmed,
    consecutiveDownCloses,
    rangeAtrMultiple: mult,
    atrBelowSupport,
  }
}

export function fallingKnifeSetupTag(result: FallingKnifeResult): SetupTag | null {
  if (!result.isFallingKnife) return null
  return { type: 'falling_knife', label: SETUP_LABELS.falling_knife }
}
