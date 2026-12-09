/**
 * PA-10 — MA pullback bounce (healthy trend → SMA50, weak trend → SMA200 / support).
 * docs/research/sources/price-action-secrets.md#pa-10 (definitions D1–D6 of the same file).
 *
 * Long (short is the mirror), evaluated at the close of bar t:
 *  - Structure: uptrend = last two confirmed Swing(swingK) highs and lows rising.
 *  - Retracement (D2): B = last confirmed swing high, A = the confirmed swing low before it,
 *    C = lowest low since B (through t). Retr = (B − C) / (B − A). Retr > 1 = structure broken.
 *  - Trend class (D2, tested in order):
 *      strong  Retr <= 0.382 and C >= MA20 − 0.5·ATR       → no PA-10 trade (breakout regime)
 *      healthy Retr <= 0.50 and |C − MA50| <= 1·ATR (requireMaTouch)
 *      weak    Retr >= 0.618; the undefined 0.50–0.618 gap counts as weak (gapAsWeak)
 *  - Setup + trigger: a T_bull pattern (D3) on bar t at the class's area of value:
 *      healthy: AtMA(50), or a flipped zone within 1·ATR of MA50 (AtZone)
 *      weak:    AtMA(200), or a support zone (AtZone)
 *    AtMA(n): pattern low <= MAn + maTolAtr·ATR and C >= MAn − 0.5·ATR (D4).
 *    AtZone: pattern low <= Z.high + 0.25·ATR, >= Z.low − 1·ATR, C >= Z.low (D4).
 *  - Entry: market at the next open.
 *  - Stop: min(pattern low, level) − stopAtrMult·ATR (level = the MA, or the zone's low).
 *  - Target: X-SWING at the prior trend high B, pulled in by targetPullInAtr·ATR. Healthy trades
 *    may instead trail (healthyExit = trailAtr3: ATR trailing stop, no target).
 *  ATR is Wilder ATR(20), the book's only explicit setting.
 *  Zones (D4): confirmed Swing(swingK) pivots from the last zoneLookback bars, clustered within
 *  zoneClusterAtr·ATR, at least zoneMinSwings pivots, padded to zoneMinWidthAtr·ATR. A zone is
 *  "flipped" (resistance → support) when it contains a swing high and some later close exceeded
 *  Z.high + flipCloseAtr·ATR.
 */
import { confirmedSwingCount, type Candle, type ConfirmedSwingPoint } from '@alertrade/core'
import type { StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import {
  atrOf,
  baseFrame,
  confirmedSince,
  finite,
  lastConfirmed,
  maOf,
  swingsOf,
  trendAt,
} from './lib/frame.js'
import { clusterSwings, padZone, type Zone } from './lib/levels.js'
import { paTrigger, type PaPatternOptions } from './lib/pa-patterns.js'
import { bool, int, num, oneOf } from './lib/params.js'

const ID = 'PA-10'
const MA_TYPES = ['sma', 'ema'] as const
const HEALTHY_EXITS = ['swing', 'trailAtr3'] as const
const ENGULF_MODES = ['body', 'high'] as const

export const pa10MaPullback: DocumentedStrategy = {
  id: ID,
  name: 'MA pullback bounce (healthy → MA50, weak → MA200 / support)',
  family: 'F2',
  source: 'sources/price-action-secrets.md#pa-10',
  interval: '1d',
  warmupBars: 250,
  sides: ['long', 'short'],
  defaultParams: {
    maType: 'sma',
    healthyMa: 50,
    weakMa: 200,
    strongMa: 20,
    maTolAtr: 0.25,
    stopAtrMult: 1,
    healthyExit: 'swing',
    trailAtrMult: 3,
    atrPeriod: 20,
    swingK: 5,
    requireMaTouch: true,
    gapAsWeak: true,
    useZones: true,
    zoneLookback: 300,
    zoneClusterAtr: 0.5,
    zoneMinSwings: 2,
    zoneMinWidthAtr: 0.25,
    flipCloseAtr: 0.25,
    targetPullInAtr: 0.1,
    requireBullClose: false,
    engulfMode: 'body',
    priorMoveBars: 5,
  },
  description:
    'In an uptrend, classify the pullback (healthy: shallow and near MA50; weak: deep), then buy ' +
    'the next open after a bullish reversal pattern at MA50 (healthy) or MA200 / a support zone ' +
    '(weak). Stop 1 ATR below the pattern and the level; target just under the prior trend high. ' +
    'Shorts mirror.',
  paramDocs: {
    maType: { description: 'Moving-average type for every MA in the card.', values: MA_TYPES, sweep: '[SMA–EMA]' },
    healthyMa: { description: 'MA defining a healthy trend\'s area of value.', sweep: '[40–60]' },
    weakMa: { description: 'MA defining a weak trend\'s area of value.', sweep: '[150–250]' },
    strongMa: { description: 'MA of the strong-trend test (D2), which PA-10 skips.' },
    maTolAtr: { description: 'AtMA tolerance above the MA, in ATR.', interpretation: true, sweep: '[0–0.5]' },
    stopAtrMult: { description: 'Stop buffer below min(pattern low, level), in ATR.', sweep: '[0.5–2.0]' },
    healthyExit: {
      description: "Healthy-trend exit: 'swing' = X-SWING target; 'trailAtr3' = ATR trailing stop, no target.",
      values: HEALTHY_EXITS,
      sweep: '[swing, hybrid, trailAtr3]',
    },
    trailAtrMult: { description: 'ATR multiple of the trailing stop (TR-ATR).' },
    atrPeriod: { description: 'Wilder ATR period (the book\'s 20).' },
    swingK: { description: 'Bars each side of a swing pivot (major swings).', interpretation: true },
    requireMaTouch: {
      description: 'Healthy class also needs the pullback low within 1 ATR of MA50 (D2).',
      interpretation: true,
    },
    gapAsWeak: { description: 'Treat the undefined 0.50–0.618 retracement gap as weak.', interpretation: true },
    useZones: { description: 'Allow S/R-zone areas of value (flipped zone / support zone) besides the MAs.' },
    zoneLookback: { description: 'Bars of swing history used to draw zones (book: at least 300).', interpretation: true },
    zoneClusterAtr: { description: 'Pivots within this many ATR join one zone.', interpretation: true },
    zoneMinSwings: { description: 'Pivots needed for a zone.', interpretation: true },
    zoneMinWidthAtr: { description: 'Zones are padded to at least this width, in ATR.', interpretation: true },
    flipCloseAtr: { description: 'Close beyond a zone (in ATR) that flips its role.', interpretation: true },
    targetPullInAtr: { description: 'Target placed this many ATR before the swing (book: slightly before).', interpretation: true },
    requireBullClose: { description: 'Hammer also needs a bullish close.', interpretation: true },
    engulfMode: {
      description: "Engulfing: 'body' = C2 >= O1; 'high' = C2 > H1.",
      interpretation: true,
      values: ENGULF_MODES,
    },
    priorMoveBars: { description: 'PriorMove(n): pattern low is the lowest of the last n + length bars. 0 = off.', interpretation: true },
  },
  notes: [
    "The card's HYBRID exit (50% at the target, rest trailed) is not implemented: the engine has no partial exits.",
    'Healthy-trend trailing "if the higher timeframe is strong" is a switch (healthyExit), not an automatic HTF check.',
  ],
  onBar(ctx) {
    return setup(ctx, true) ?? setup(ctx, false)
  },
}

function setup(ctx: StrategyContext, long: boolean) {
  const p = ctx.params
  const f = baseFrame(ctx)
  const c = ctx.candles
  const i = ctx.index
  const d = long ? 1 : -1
  const atr = atrOf(f, int(p, 'atrPeriod', ID))[i]
  if (!finite(atr) || atr <= 0) return null
  const patternOpts: PaPatternOptions = {
    requireBullClose: bool(p, 'requireBullClose', ID),
    engulfMode: oneOf(p, 'engulfMode', ID, ENGULF_MODES),
    priorMoveBars: int(p, 'priorMoveBars', ID, 0),
  }
  const pattern = paTrigger(c, i, atr, long, patternOpts)
  if (pattern === null) return null

  const swings = swingsOf(f, int(p, 'swingK', ID))
  if (trendAt(swings, i) !== (long ? 'bullish' : 'bearish')) return null
  const B = lastConfirmed(swings, i, long ? 'high' : 'low', 1)[0]
  if (B === undefined) return null
  const A = previousOpposite(swings, i, B, long)
  if (A === undefined) return null
  let C = long ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY
  for (let k = B.index + 1; k <= i; k++) C = long ? Math.min(C, c[k].low) : Math.max(C, c[k].high)
  const leg = (B.price - A.price) * d
  if (!(leg > 0)) return null
  const retr = ((B.price - C) * d) / leg
  if (retr > 1) return null

  const maType = oneOf(p, 'maType', ID, MA_TYPES)
  const ma20 = maOf(f, maType, int(p, 'strongMa', ID))[i]
  const ma50 = maOf(f, maType, int(p, 'healthyMa', ID))[i]
  const ma200 = maOf(f, maType, int(p, 'weakMa', ID))[i]
  if (!finite(ma20, ma50, ma200)) return null
  if (retr <= 0.382 && (C - (ma20 - d * 0.5 * atr)) * d >= 0) return null // strong trend
  let klass: 'healthy' | 'weak'
  if (retr <= 0.5 && (!bool(p, 'requireMaTouch', ID) || Math.abs(C - ma50) <= atr)) klass = 'healthy'
  else if (retr >= 0.618 || (bool(p, 'gapAsWeak', ID) && retr > 0.5)) klass = 'weak'
  else return null

  const close = c[i].close
  const ext = pattern.extreme
  const tol = num(p, 'maTolAtr', ID) * atr
  const atMa = (ma: number) =>
    (ext - (ma + d * tol)) * d <= 0 && (close - (ma - d * 0.5 * atr)) * d >= 0
  const atZone = (z: Zone) =>
    long
      ? ext <= z.high + 0.25 * atr && ext >= z.low - atr && close >= z.low
      : ext >= z.low - 0.25 * atr && ext <= z.high + atr && close <= z.high

  let level = Number.NaN
  let where = ''
  const ma = klass === 'healthy' ? ma50 : ma200
  if (atMa(ma)) {
    level = ma
    where = 'ma'
  } else if (bool(p, 'useZones', ID)) {
    const zones = paZones(ctx, swings, atr)
    for (const z of zones) {
      if (!atZone(z)) continue
      if (klass === 'healthy') {
        if (Math.abs((z.low + z.high) / 2 - ma50) > atr || !flipped(c, z, i, atr, long, p)) continue
      }
      const edge = long ? z.low : z.high
      if (!finite(level) || (edge - level) * d > 0) level = edge // tightest qualifying zone
      where = 'zone'
    }
  }
  if (!finite(level)) return null

  const stop = (long ? Math.min(ext, level) : Math.max(ext, level)) - d * num(p, 'stopAtrMult', ID) * atr
  const tag = `${klass}-${where}-${pattern.name}`
  if (klass === 'healthy' && oneOf(p, 'healthyExit', ID, HEALTHY_EXITS) === 'trailAtr3') {
    return {
      side: long ? ('long' as const) : ('short' as const),
      entry: 'market' as const,
      stop,
      trailing: { type: 'atr' as const, multiple: num(p, 'trailAtrMult', ID), period: int(p, 'atrPeriod', ID) },
      tag,
    }
  }
  const target = B.price - d * num(p, 'targetPullInAtr', ID) * atr
  if ((target - close) * d <= 0) return null
  return {
    side: long ? ('long' as const) : ('short' as const),
    entry: 'market' as const,
    stop,
    target,
    tag,
  }
}

/** The confirmed swing of the opposite type immediately before B (by bar index). */
function previousOpposite(
  swings: readonly ConfirmedSwingPoint[],
  index: number,
  B: ConfirmedSwingPoint,
  long: boolean,
): ConfirmedSwingPoint | undefined {
  const want = long ? 'low' : 'high'
  for (let k = confirmedSwingCount(swings as ConfirmedSwingPoint[], index) - 1; k >= 0; k--) {
    const s = swings[k]
    if (s.index < B.index && s.type === want) return s
  }
  return undefined
}

function paZones(ctx: StrategyContext, swings: readonly ConfirmedSwingPoint[], atr: number): Zone[] {
  const p = ctx.params
  const i = ctx.index
  const pivots = confirmedSince(swings, i, i - int(p, 'zoneLookback', ID) + 1)
  const tol = num(p, 'zoneClusterAtr', ID) * atr
  const minSwings = int(p, 'zoneMinSwings', ID)
  const minWidth = num(p, 'zoneMinWidthAtr', ID) * atr
  return clusterSwings(pivots, () => tol)
    .filter((z) => z.count >= minSwings)
    .map((z) => padZone(z, minWidth))
}

/** Role reversal: a resistance zone (has a swing high) later closed above by flipCloseAtr·ATR (mirror for shorts). */
function flipped(
  c: readonly Candle[],
  z: Zone,
  i: number,
  atr: number,
  long: boolean,
  p: StrategyContext['params'],
): boolean {
  const from = long ? z.lastHighIndex : z.lastLowIndex
  if (from < 0) return false
  const beyond = num(p, 'flipCloseAtr', ID) * atr
  for (let k = from + 1; k <= i; k++) {
    if (long ? c[k].close > z.high + beyond : c[k].close < z.low - beyond) return true
  }
  return false
}
