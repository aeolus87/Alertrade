import { atrSeries, DEFAULT_ATR_PERIOD } from './indicators.js'
import type { Candle } from './market.js'

// Candlestick pattern detector: P-01…P-16 exactly as defined in
// docs/research/sources/candlestick-bible.md ("Pattern definitions").
//
// Conventions (from the doc's notation and detector rules):
// - The bar at `index` is the signal bar (newest bar of the pattern) and must be closed.
// - ATR is ATR(14) at the signal bar and is used for every ATR-unit condition of the pattern,
//   including conditions on its older bars. No ATR (warm-up) → no patterns.
// - Any bar of a pattern with range == 0 makes the pattern not match.
// - Geometry only: context labels (hammer, shooting star, …) belong to the strategies.
// - Every match is reported; patterns overlap (a dragonfly doji is also a bullish pin bar, …).
// - Causal: a pattern at `index` reads only candles[index − bars + 1 .. index] (plus earlier bars
//   for engulfedCount).

export type CandlePatternId =
  | 'P-01'
  | 'P-02'
  | 'P-03'
  | 'P-04'
  | 'P-05'
  | 'P-06'
  | 'P-07'
  | 'P-08'
  | 'P-09'
  | 'P-10'
  | 'P-11'
  | 'P-12'
  | 'P-13'
  | 'P-14'
  | 'P-15'
  | 'P-16'

export type CandlePatternDirection = 'bullish' | 'bearish' | 'neutral'

export type CandlePatternInfo = {
  name: string
  direction: CandlePatternDirection
  /** Number of candles in the pattern; the oldest is at index − bars + 1. */
  bars: 1 | 2 | 3
}

export type CandlePatternMatch = CandlePatternInfo & {
  id: CandlePatternId
  /** P-08/P-09 only, for ranking: tail / range, + 0.1 if the bar closes in the pin's direction. */
  quality?: number
  /**
   * P-01/P-02 only: consecutive bars, counting back from bar 1, whose bodies fit inside the
   * engulfing body (open side with the same ε tolerance). Always ≥ 1; capped at 50.
   */
  engulfedCount?: number
}

export const CANDLE_PATTERN_INFO: Readonly<Record<CandlePatternId, CandlePatternInfo>> = {
  'P-01': { name: 'Bullish engulfing', direction: 'bullish', bars: 2 },
  'P-02': { name: 'Bearish engulfing', direction: 'bearish', bars: 2 },
  'P-03': { name: 'Doji', direction: 'neutral', bars: 1 },
  'P-04': { name: 'Dragonfly doji', direction: 'bullish', bars: 1 },
  'P-05': { name: 'Gravestone doji', direction: 'bearish', bars: 1 },
  'P-06': { name: 'Morning star', direction: 'bullish', bars: 3 },
  'P-07': { name: 'Evening star', direction: 'bearish', bars: 3 },
  'P-08': { name: 'Bullish pin bar', direction: 'bullish', bars: 1 },
  'P-09': { name: 'Bearish pin bar', direction: 'bearish', bars: 1 },
  'P-10': { name: 'Bullish harami', direction: 'bullish', bars: 2 },
  'P-11': { name: 'Bearish harami', direction: 'bearish', bars: 2 },
  'P-12': { name: 'Inside bar', direction: 'neutral', bars: 2 },
  'P-13': { name: 'Tweezer bottom', direction: 'bullish', bars: 2 },
  'P-14': { name: 'Tweezer top', direction: 'bearish', bars: 2 },
  'P-15': { name: 'Bullish inside-bar false breakout', direction: 'bullish', bars: 3 },
  'P-16': { name: 'Bearish inside-bar false breakout', direction: 'bearish', bars: 3 },
}

export const CANDLE_PATTERN_IDS = Object.keys(CANDLE_PATTERN_INFO) as CandlePatternId[]

/** The switches and sweep parameters the doc names. Defaults are the doc's defaults. */
export type CandlePatternOptions = {
  /** P-01/P-02: require opposite colours (bear then bull for P-01). Off = bar 1 any colour. */
  engRequireOpposite?: boolean
  /** P-01/P-02: 'range' also requires H2 ≥ H1 and L2 ≤ L1. */
  engMode?: 'body' | 'range'
  /** P-01/P-02: body2 ≥ engMinBodyAtr·ATR. */
  engMinBodyAtr?: number
  /** P-01/P-02: ε = engToleranceAtr·ATR on the open side (O2 vs C1). */
  engToleranceAtr?: number
  /** P-08/P-09: tail ≥ pinTailBodyMult·body. */
  pinTailBodyMult?: number
  /** P-08/P-09: tail ≥ pinTailRangeMin·range. */
  pinTailRangeMin?: number
  /** P-12 (and P-15/P-16 through it): mother range ≥ ibMotherMinAtr·ATR. */
  ibMotherMinAtr?: number
  /** P-15/P-16: the break is measured past the mother bar (default) or the inside bar. */
  ibfbBreakRef?: 'mother' | 'inside'
  /** P-15/P-16: the break bar must close back inside the mother's (default) or inside bar's range. */
  ibfbCloseZone?: 'motherRange' | 'insideRange'
  /** P-15/P-16: also require the break bar to close in the signal direction (bull for P-15). */
  ibfbRequireColor?: boolean
  /** P-06/P-07: the book's gap rule (bar 3 opens beyond the star's body). Off for 24/7 markets. */
  starRequireGap?: boolean
  /** P-13/P-14: require matching lows (P-13) / highs (P-14) within 0.1·ATR. */
  tweezerMatchExtremes?: boolean
}

type ResolvedOptions = Required<CandlePatternOptions>

export const DEFAULT_CANDLE_PATTERN_OPTIONS: Readonly<ResolvedOptions> = {
  engRequireOpposite: true,
  engMode: 'body',
  engMinBodyAtr: 0.5,
  engToleranceAtr: 0.05,
  pinTailBodyMult: 2,
  pinTailRangeMin: 0.6,
  ibMotherMinAtr: 0.8,
  ibfbBreakRef: 'mother',
  ibfbCloseZone: 'motherRange',
  ibfbRequireColor: false,
  starRequireGap: false,
  tweezerMatchExtremes: true,
}

// Fixed thresholds from the doc (all "(our interpretation)" unless noted).
const NOISE_FLOOR_ATR = 0.5 // one-bar patterns: range ≥ 0.5·ATR
const DOJI_NOISE_FLOOR_ATR = 0.3 // P-03: range ≥ 0.3·ATR
const DOJI_BODY_MAX = 0.1 // P-03/P-04/P-05: body ≤ 0.1·range
const DOJI_WICK_MAX = 0.1 // P-04: upper ≤ 0.1·range; P-05: lower ≤ 0.1·range
const PIN_NOSE_MAX = 0.2 // P-08: upper ≤ 0.2·range; P-09: lower ≤ 0.2·range
const PIN_BODY_MAX = 0.33 // P-08/P-09: body ≤ 0.33·range
const PIN_COLOR_BONUS = 0.1 // P-08/P-09 quality bonus; the doc says "a bonus" without a size
const HARAMI_MOTHER_BODY_ATR = 0.6 // P-10/P-11: body1 ≥ 0.6·ATR
const HARAMI_BABY_BODY_MAX = 0.5 // P-10/P-11: body2 ≤ 0.5·body1
const TWEEZER_FIRST_BODY_ATR = 0.5 // P-13/P-14: body1 ≥ 0.5·ATR
const TWEEZER_CLOSE_TOL = 0.1 // P-13: C2 ≥ O1 − 0.1·body1; P-14: C2 ≤ O1 + 0.1·body1
const TWEEZER_EXTREME_TOL_ATR = 0.1 // P-13/P-14: |L1 − L2| / |H1 − H2| ≤ 0.1·ATR
const STAR_FIRST_BODY_ATR = 0.6 // P-06/P-07: body1 ≥ 0.6·ATR
const STAR_BODY_MAX = 0.3 // P-06/P-07: body2 ≤ 0.3·body1
const EVENING_STAR_THIRD_BODY_MIN = 0.5 // P-07 only: body3 ≥ 0.5·body1
const ENGULFED_COUNT_CAP = 50 // keeps patternSeries linear on pathological data

function bodyOf(c: Candle): number {
  return Math.abs(c.close - c.open)
}

function rangeOf(c: Candle): number {
  return c.high - c.low
}

function bodyTop(c: Candle): number {
  return Math.max(c.open, c.close)
}

function bodyBot(c: Candle): number {
  return Math.min(c.open, c.close)
}

function upperOf(c: Candle): number {
  return c.high - bodyTop(c)
}

function lowerOf(c: Candle): number {
  return bodyBot(c) - c.low
}

function isBull(c: Candle): boolean {
  return c.close > c.open
}

function isBear(c: Candle): boolean {
  return c.close < c.open
}

/** Notation: skip any bar with range == 0 (false for NaN too). */
function hasRange(c: Candle): boolean {
  return c.high - c.low > 0
}

// --- single-bar ------------------------------------------------------------------------------

function doji(c: Candle, atr: number): boolean {
  const range = rangeOf(c)
  return hasRange(c) && range >= DOJI_NOISE_FLOOR_ATR * atr && bodyOf(c) <= DOJI_BODY_MAX * range
}

function dragonflyOrGravestone(c: Candle, atr: number, dragonfly: boolean): boolean {
  const range = rangeOf(c)
  if (!hasRange(c) || range < NOISE_FLOOR_ATR * atr) return false
  if (bodyOf(c) > DOJI_BODY_MAX * range) return false
  const wick = dragonfly ? upperOf(c) : lowerOf(c)
  return wick <= DOJI_WICK_MAX * range
}

/** P-08 (bullish) / P-09 (bearish). Returns the quality score, or null when not a pin bar. */
function pinBar(c: Candle, atr: number, o: ResolvedOptions, bullish: boolean): number | null {
  const range = rangeOf(c)
  if (!hasRange(c) || range < NOISE_FLOOR_ATR * atr) return null
  const body = bodyOf(c)
  const tail = bullish ? lowerOf(c) : upperOf(c)
  const nose = bullish ? upperOf(c) : lowerOf(c)
  if (tail < o.pinTailBodyMult * body) return null
  if (tail < o.pinTailRangeMin * range) return null
  if (nose > PIN_NOSE_MAX * range) return null
  if (body > PIN_BODY_MAX * range) return null
  const withColor = bullish ? isBull(c) : isBear(c)
  return tail / range + (withColor ? PIN_COLOR_BONUS : 0)
}

// --- two-bar ---------------------------------------------------------------------------------

/** P-01 (bullish) / P-02 (bearish). Returns engulfedCount, or null when not engulfing. */
function engulfing(
  candles: Candle[],
  i: number,
  atr: number,
  o: ResolvedOptions,
  bullish: boolean,
): number | null {
  if (i < 1) return null
  const c1 = candles[i - 1]
  const c2 = candles[i]
  if (!hasRange(c1) || !hasRange(c2)) return null
  const eps = o.engToleranceAtr * atr

  // With opposite colours, bodyBot1 = C1 and bodyTop1 = O1 for P-01, so this is the doc's
  // O2 ≤ C1 + ε and C2 > O1; with engRequireOpposite off it still means body2 covers body1.
  if (bullish) {
    if (!isBull(c2) || (o.engRequireOpposite && !isBear(c1))) return null
    if (!(c2.open <= bodyBot(c1) + eps && c2.close > bodyTop(c1))) return null
  } else {
    if (!isBear(c2) || (o.engRequireOpposite && !isBull(c1))) return null
    if (!(c2.open >= bodyTop(c1) - eps && c2.close < bodyBot(c1))) return null
  }
  if (bodyOf(c2) < o.engMinBodyAtr * atr) return null
  if (o.engMode === 'range' && !(c2.high >= c1.high && c2.low <= c1.low)) return null

  let count = 1 // bar 1 is engulfed by definition
  for (let j = i - 2; j >= 0 && count < ENGULFED_COUNT_CAP; j--) {
    const c = candles[j]
    const fits = bullish
      ? bodyBot(c) >= c2.open - eps && bodyTop(c) <= c2.close
      : bodyTop(c) <= c2.open + eps && bodyBot(c) >= c2.close
    if (!fits) break
    count++
  }
  return count
}

/** P-10 (bullish) / P-11 (bearish). */
function harami(candles: Candle[], i: number, atr: number, bullish: boolean): boolean {
  if (i < 1) return false
  const mother = candles[i - 1]
  const baby = candles[i]
  if (!hasRange(mother) || !hasRange(baby)) return false
  if (bullish ? !isBear(mother) : !isBull(mother)) return false
  const body1 = bodyOf(mother)
  if (body1 < HARAMI_MOTHER_BODY_ATR * atr) return false
  // P-10: baby body inside the mother body, i.e. closes inside (p. 41), not outside (p. 40).
  if (bodyTop(baby) > bodyTop(mother) || bodyBot(baby) < bodyBot(mother)) return false
  return bodyOf(baby) <= HARAMI_BABY_BODY_MAX * body1
}

/** P-12. */
function insideBar(candles: Candle[], i: number, atr: number, o: ResolvedOptions): boolean {
  if (i < 1) return false
  const mother = candles[i - 1]
  const inside = candles[i]
  if (!hasRange(mother) || !hasRange(inside)) return false
  if (inside.high > mother.high || inside.low < mother.low) return false
  if (inside.high === mother.high && inside.low === mother.low) return false
  return rangeOf(mother) >= o.ibMotherMinAtr * atr
}

/** P-13 (bottom, bullish) / P-14 (top, bearish). */
function tweezer(
  candles: Candle[],
  i: number,
  atr: number,
  o: ResolvedOptions,
  bottom: boolean,
): boolean {
  if (i < 1) return false
  const c1 = candles[i - 1]
  const c2 = candles[i]
  if (!hasRange(c1) || !hasRange(c2)) return false
  // P-14: a tweezer top is bearish (the book's p. 44 "bullish" is a typo).
  if (bottom ? !(isBear(c1) && isBull(c2)) : !(isBull(c1) && isBear(c2))) return false
  const body1 = bodyOf(c1)
  if (body1 < TWEEZER_FIRST_BODY_ATR * atr) return false
  const tol = TWEEZER_CLOSE_TOL * body1
  if (bottom ? c2.close < c1.open - tol : c2.close > c1.open + tol) return false
  if (o.tweezerMatchExtremes) {
    const diff = bottom ? Math.abs(c1.low - c2.low) : Math.abs(c1.high - c2.high)
    if (diff > TWEEZER_EXTREME_TOL_ATR * atr) return false
  }
  return true
}

// --- three-bar -------------------------------------------------------------------------------

/** P-06 (morning) / P-07 (evening). */
function star(
  candles: Candle[],
  i: number,
  atr: number,
  o: ResolvedOptions,
  morning: boolean,
): boolean {
  if (i < 2) return false
  const c1 = candles[i - 2]
  const c2 = candles[i - 1]
  const c3 = candles[i]
  if (!hasRange(c1) || !hasRange(c2) || !hasRange(c3)) return false
  if (morning ? !isBear(c1) : !isBull(c1)) return false
  const body1 = bodyOf(c1)
  if (body1 < STAR_FIRST_BODY_ATR * atr) return false
  if (bodyOf(c2) > STAR_BODY_MAX * body1) return false
  const mid1 = (c1.open + c1.close) / 2

  if (morning) {
    if (!(bodyTop(c2) < mid1)) return false
    if (!isBull(c3) || !(c3.close > mid1)) return false
    if (o.starRequireGap && !(c3.open > bodyTop(c2))) return false
    return true
  }
  if (!(bodyBot(c2) > mid1)) return false
  if (!isBear(c3) || !(c3.close < mid1)) return false
  // P-07 alone has the large-third-candle rule; P-06 as written has none.
  if (bodyOf(c3) < EVENING_STAR_THIRD_BODY_MIN * body1) return false
  if (o.starRequireGap && !(c3.open < bodyBot(c2))) return false
  return true
}

/** P-15 (bullish) / P-16 (bearish). Bars: 1 = mother, 2 = inside bar, 3 = break bar. */
function insideBarFalseBreakout(
  candles: Candle[],
  i: number,
  atr: number,
  o: ResolvedOptions,
  bullish: boolean,
): boolean {
  if (i < 2 || !insideBar(candles, i - 1, atr, o)) return false
  const mother = candles[i - 2]
  const inside = candles[i - 1]
  const brk = candles[i]
  if (!hasRange(brk)) return false
  const ref = o.ibfbBreakRef === 'inside' ? inside : mother
  const zone = o.ibfbCloseZone === 'insideRange' ? inside : mother

  if (bullish) {
    if (!(brk.low < ref.low)) return false
    if (!(brk.close > zone.low && brk.close <= zone.high)) return false
    if (brk.high > mother.high) return false
    return !o.ibfbRequireColor || isBull(brk)
  }
  if (!(brk.high > ref.high)) return false
  if (!(brk.close >= zone.low && brk.close < zone.high)) return false
  if (brk.low < mother.low) return false
  return !o.ibfbRequireColor || isBear(brk)
}

// --- public API ------------------------------------------------------------------------------

function resolveOptions(options?: CandlePatternOptions): ResolvedOptions {
  return options
    ? { ...DEFAULT_CANDLE_PATTERN_OPTIONS, ...options }
    : DEFAULT_CANDLE_PATTERN_OPTIONS
}

function usableAtr(atr: number | undefined): atr is number {
  return atr !== undefined && Number.isFinite(atr) && atr > 0
}

/** ATR(14) at `index` from candles[0..index] only (O(index)); used when the caller passes none. */
function atrAt(candles: Candle[], index: number): number {
  return atrSeries(candles.slice(0, index + 1), DEFAULT_ATR_PERIOD)[index]
}

function match(id: CandlePatternId): CandlePatternMatch {
  return { id, ...CANDLE_PATTERN_INFO[id] }
}

function collect(
  candles: Candle[],
  i: number,
  atr: number,
  o: ResolvedOptions,
): CandlePatternMatch[] {
  const out: CandlePatternMatch[] = []
  const c = candles[i]

  const bullEng = engulfing(candles, i, atr, o, true)
  if (bullEng !== null) out.push({ ...match('P-01'), engulfedCount: bullEng })
  const bearEng = engulfing(candles, i, atr, o, false)
  if (bearEng !== null) out.push({ ...match('P-02'), engulfedCount: bearEng })
  if (doji(c, atr)) out.push(match('P-03'))
  if (dragonflyOrGravestone(c, atr, true)) out.push(match('P-04'))
  if (dragonflyOrGravestone(c, atr, false)) out.push(match('P-05'))
  if (star(candles, i, atr, o, true)) out.push(match('P-06'))
  if (star(candles, i, atr, o, false)) out.push(match('P-07'))
  const bullPin = pinBar(c, atr, o, true)
  if (bullPin !== null) out.push({ ...match('P-08'), quality: bullPin })
  const bearPin = pinBar(c, atr, o, false)
  if (bearPin !== null) out.push({ ...match('P-09'), quality: bearPin })
  if (harami(candles, i, atr, true)) out.push(match('P-10'))
  if (harami(candles, i, atr, false)) out.push(match('P-11'))
  if (insideBar(candles, i, atr, o)) out.push(match('P-12'))
  if (tweezer(candles, i, atr, o, true)) out.push(match('P-13'))
  if (tweezer(candles, i, atr, o, false)) out.push(match('P-14'))
  if (insideBarFalseBreakout(candles, i, atr, o, true)) out.push(match('P-15'))
  if (insideBarFalseBreakout(candles, i, atr, o, false)) out.push(match('P-16'))
  return out
}

/**
 * All patterns whose signal (newest) bar is `index`, in P-id order. `atr` is ATR(14) at `index`;
 * when omitted it is computed from candles[0..index] (O(index), so prefer patternSeries or pass the
 * value from atrSeries in loops). Returns [] during ATR warm-up or for an out-of-range index.
 */
export function detectPatterns(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): CandlePatternMatch[] {
  if (!Number.isInteger(index) || index < 0 || index >= candles.length) return []
  const a = atr ?? atrAt(candles, index)
  if (!usableAtr(a)) return []
  return collect(candles, index, a, resolveOptions(options))
}

/**
 * detectPatterns for every bar in one O(n) pass: result[i] = patterns whose signal bar is i.
 * `atr` defaults to atrSeries(candles, 14); pass your own series to reuse it.
 */
export function patternSeries(
  candles: Candle[],
  atr: number[] = atrSeries(candles, DEFAULT_ATR_PERIOD),
  options?: CandlePatternOptions,
): CandlePatternMatch[][] {
  const o = resolveOptions(options)
  const out = new Array<CandlePatternMatch[]>(candles.length)
  for (let i = 0; i < candles.length; i++) {
    out[i] = usableAtr(atr[i]) ? collect(candles, i, atr[i], o) : []
  }
  return out
}

type Check = (candles: Candle[], i: number, atr: number, o: ResolvedOptions) => boolean

function runCheck(
  check: Check,
  candles: Candle[],
  index: number,
  atr: number | undefined,
  options: CandlePatternOptions | undefined,
): boolean {
  if (!Number.isInteger(index) || index < 0 || index >= candles.length) return false
  const a = atr ?? atrAt(candles, index)
  if (!usableAtr(a)) return false
  return check(candles, index, a, resolveOptions(options))
}

// Named predicates: same arguments and semantics as detectPatterns, for a single pattern.

/** P-01 */
export function isBullishEngulfing(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck(
    (cs, i, a, o) => engulfing(cs, i, a, o, true) !== null,
    candles,
    index,
    atr,
    options,
  )
}

/** P-02 */
export function isBearishEngulfing(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck(
    (cs, i, a, o) => engulfing(cs, i, a, o, false) !== null,
    candles,
    index,
    atr,
    options,
  )
}

/** P-03 */
export function isDoji(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck((cs, i, a) => doji(cs[i], a), candles, index, atr, options)
}

/** P-04 */
export function isDragonflyDoji(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck((cs, i, a) => dragonflyOrGravestone(cs[i], a, true), candles, index, atr, options)
}

/** P-05 */
export function isGravestoneDoji(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck(
    (cs, i, a) => dragonflyOrGravestone(cs[i], a, false),
    candles,
    index,
    atr,
    options,
  )
}

/** P-06 */
export function isMorningStar(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck((cs, i, a, o) => star(cs, i, a, o, true), candles, index, atr, options)
}

/** P-07 */
export function isEveningStar(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck((cs, i, a, o) => star(cs, i, a, o, false), candles, index, atr, options)
}

/** P-08 */
export function isBullishPinBar(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck((cs, i, a, o) => pinBar(cs[i], a, o, true) !== null, candles, index, atr, options)
}

/** P-09 */
export function isBearishPinBar(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck(
    (cs, i, a, o) => pinBar(cs[i], a, o, false) !== null,
    candles,
    index,
    atr,
    options,
  )
}

/** P-10 */
export function isBullishHarami(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck((cs, i, a) => harami(cs, i, a, true), candles, index, atr, options)
}

/** P-11 */
export function isBearishHarami(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck((cs, i, a) => harami(cs, i, a, false), candles, index, atr, options)
}

/** P-12 (the bar at `index` is the inside bar; index − 1 is the mother). */
export function isInsideBar(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck(insideBar, candles, index, atr, options)
}

/** P-13 */
export function isTweezerBottom(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck((cs, i, a, o) => tweezer(cs, i, a, o, true), candles, index, atr, options)
}

/** P-14 */
export function isTweezerTop(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck((cs, i, a, o) => tweezer(cs, i, a, o, false), candles, index, atr, options)
}

/** P-15 (the bar at `index` is the break bar). */
export function isBullishInsideBarFalseBreakout(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck(
    (cs, i, a, o) => insideBarFalseBreakout(cs, i, a, o, true),
    candles,
    index,
    atr,
    options,
  )
}

/** P-16 (the bar at `index` is the break bar). */
export function isBearishInsideBarFalseBreakout(
  candles: Candle[],
  index: number,
  atr?: number,
  options?: CandlePatternOptions,
): boolean {
  return runCheck(
    (cs, i, a, o) => insideBarFalseBreakout(cs, i, a, o, false),
    candles,
    index,
    atr,
    options,
  )
}
