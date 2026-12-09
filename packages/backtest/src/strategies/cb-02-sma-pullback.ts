/**
 * CB-02 — Pullback to the 8/21 SMA in a trend (pin bar or engulfing).
 * docs/research/sources/candlestick-bible.md#cb-02, with the shared execution rules (E-PIN-A,
 * E-PIN-C, E-ENG, T-NEXT, RR-GATE) and filters F-1, F-2, F-4, F-6, F-9 of the same file.
 *
 * Long (short is the mirror), at the close of bar t on the 4H signal timeframe:
 *  - Context: SMA21[t] − SMA21[t − slopeBars] > 0; C > SMA21; F-1 trend up (confirmed
 *    Swing(swingLookback) structure); not in an F-6 range regime (F-9: no MA trades in ranges);
 *    F-2 top-down: 1D trend up and 1W trend not down.
 *  - Setup: a P-08 bullish pin bar or P-01 bullish engulfing (core detector, book defaults) whose
 *    low touches SMA8 or SMA21 (maTouch): patternLow <= SMA_k + touchTolAtr·ATR and C >= SMA_k
 *    (F-4). patternLow = L (pin) or min(L1, L2) (engulfing). A pin is preferred when both match.
 *  - Entry: pin → E-PIN-A (market, next open) or E-PIN-C (limit at the pin midpoint, live
 *    limitBars bars); engulfing → E-ENG (market).
 *  - Stop: pin low (or min(L1, L2)) − stopBufferAtr·ATR.
 *  - Target T-NEXT: near edge of the closest S/R zone beyond the entry, from confirmed swing
 *    pivots on 4H, 1D and 1W (clustered like market-zones.ts); none → fallbackR·R.
 *  - RR-GATE: skip if (target − entry) / R < minRR. Set-and-forget, except the optional M-6
 *    doji take-profit (dojiExit).
 *  ATR = ATR(14) of the signal timeframe. R and T-NEXT use the signal close for market entries
 *  (the limit price for E-PIN-C).
 */
import type { Interval, Signal, StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import {
  atrOf,
  baseFrame,
  cbPatternsOf,
  confirmedSince,
  finite,
  htfFrame,
  smaOf,
  swingsOf,
  trendAt,
  type Frame,
} from './lib/frame.js'
import { clusterSwings, inRangeRegime, nearestBeyond, type Zone } from './lib/levels.js'
import { bool, int, num, oneOf } from './lib/params.js'

const ID = 'CB-02'
const ATR_PERIOD = 14
const MA_TOUCH = ['either', 'fast', 'slow'] as const
const SIGNALS = ['both', 'pin', 'engulfing'] as const
const ENTRY_MODES = ['aggressive', 'conservative'] as const

export const cb02SmaPullback: DocumentedStrategy = {
  id: ID,
  name: 'Pullback to the 8/21 SMA in a trend (pin bar or engulfing)',
  family: 'F2',
  source: 'sources/candlestick-bible.md#cb-02',
  interval: '4h',
  htfIntervals: ['1d', '1w'],
  warmupBars: 60,
  sides: ['long', 'short'],
  defaultParams: {
    maFast: 8,
    maSlow: 21,
    maTouch: 'either',
    slopeBars: 5,
    signal: 'both',
    touchTolAtr: 0.1,
    minRR: 2,
    swingLookback: 5,
    stopBufferAtr: 0.1,
    entryMode: 'aggressive',
    limitBars: 3,
    fallbackR: 3,
    topDown: true,
    rangeFilter: true,
    rangeLookback: 100,
    rangeMinTouches: 2,
    rangeMinHeightAtr: 4,
    boundaryBandAtr: 0.5,
    zoneLookback: 300,
    zoneClusterPct: 0.3,
    dojiExit: false,
  },
  description:
    '4H trend pullback: with SMA21 rising, price above it, rising swing structure and the daily ' +
    'trend up (weekly not down), buy after a bullish pin bar or engulfing bar that touches SMA8 or ' +
    'SMA21. Stop just past the pattern; target the next S/R level, taken only if it is at least 2R ' +
    'away. Shorts mirror.',
  paramDocs: {
    maFast: { description: 'Fast SMA length.', sweep: '[5–13]' },
    maSlow: { description: 'Slow SMA length (slope and trend side).', sweep: '[20–50]' },
    maTouch: { description: 'Which SMA the pattern must touch.', values: MA_TOUCH, sweep: '[fast | slow | either]' },
    slopeBars: { description: 'Bars over which the SMA21 slope is measured.', interpretation: true, sweep: '[3–10]' },
    signal: { description: 'Trigger patterns allowed.', values: SIGNALS, sweep: '[pin | engulfing | both]' },
    touchTolAtr: { description: 'Touch tolerance past the SMA, in ATR.', interpretation: true, sweep: '[0–0.3]' },
    minRR: { description: 'RR-GATE: minimum reward:risk to the target.', sweep: '[1.5–3]' },
    swingLookback: { description: 'Bars each side of a swing pivot (F-1, F-2, F-6, T-NEXT).', interpretation: true },
    stopBufferAtr: { description: 'Stop buffer past the pattern extreme, in ATR.', interpretation: true },
    entryMode: {
      description: "Pin entries: 'aggressive' = market next open (E-PIN-A); 'conservative' = limit at the pin midpoint (E-PIN-C).",
      values: ENTRY_MODES,
    },
    limitBars: { description: 'Bars an E-PIN-C limit order stays live.', interpretation: true },
    fallbackR: { description: 'Target in R when no opposing zone exists (T-NEXT).', interpretation: true },
    topDown: { description: 'F-2 top-down alignment (4H: 1D trend = direction, 1W not opposite).', interpretation: true },
    rangeFilter: { description: 'F-9: no MA trades while an F-6 range regime holds.' },
    rangeLookback: { description: 'F-6 window in bars.', interpretation: true },
    rangeMinTouches: { description: 'F-6 swings needed in each boundary band.' },
    rangeMinHeightAtr: { description: 'F-6 minimum range height, in ATR.', interpretation: true },
    boundaryBandAtr: { description: 'F-6 boundary band width, in ATR.', interpretation: true },
    zoneLookback: { description: 'Bars of swing history (per timeframe) used for T-NEXT zones.', interpretation: true },
    zoneClusterPct: { description: 'Pivots within this % of each other form one zone (market-zones.ts rule).', interpretation: true },
    dojiExit: { description: 'M-6: exit at the next open on a P-03 doji at +2R or a new 20-bar extreme.', interpretation: true },
  },
  notes: [
    "E-PIN-C's \"cancel if price reaches the target first\" is not modelled: the limit simply expires after limitBars.",
    "The book's requireNoStaticLevel switch (use the 21 MA only when no static level can be drawn) is untestable and not implemented (its default is off).",
    'T-NEXT zones come from confirmed swing pivots (4H, 1D, 1W), not from hand-drawn levels.',
  ],
  onBar(ctx) {
    return trySide(ctx, true) ?? trySide(ctx, false)
  },
  manage(ctx) {
    const pos = ctx.position
    if (pos === null || !bool(ctx.params, 'dojiExit', ID)) return null
    const f = baseFrame(ctx)
    const t = ctx.index
    if (!cbPatternsOf(f)[t].some((m) => m.id === 'P-03')) return null
    const c = ctx.candles
    const long = pos.side === 'long'
    const risk = Math.abs(pos.entryPrice - pos.initialStop)
    const profit = (c[t].close - pos.entryPrice) * (long ? 1 : -1)
    let extreme = t >= 19
    for (let k = t - 19; extreme && k < t; k++) {
      if (long ? c[k].high > c[t].high : c[k].low < c[t].low) extreme = false
    }
    if (profit >= 2 * risk || extreme) return { action: 'close', reason: 'doji-take-profit' }
    return null
  },
}

function trySide(ctx: StrategyContext, long: boolean): Signal | null {
  const p = ctx.params
  const f = baseFrame(ctx)
  const c = ctx.candles
  const t = ctx.index
  const d = long ? 1 : -1
  const slopeBars = int(p, 'slopeBars', ID)
  if (t < slopeBars + 1) return null
  const atr = atrOf(f, ATR_PERIOD)[t]
  const fastSeries = smaOf(f, int(p, 'maFast', ID))
  const slowSeries = smaOf(f, int(p, 'maSlow', ID))
  const fast = fastSeries[t]
  const slow = slowSeries[t]
  const slowBack = slowSeries[t - slopeBars]
  if (!finite(atr, fast, slow, slowBack) || atr <= 0) return null
  const close = c[t].close
  if ((slow - slowBack) * d <= 0 || (close - slow) * d <= 0) return null

  const matches = cbPatternsOf(f)[t]
  const signal = oneOf(p, 'signal', ID, SIGNALS)
  const pin = signal !== 'engulfing' && matches.some((m) => m.id === (long ? 'P-08' : 'P-09'))
  const engulf = signal !== 'pin' && matches.some((m) => m.id === (long ? 'P-01' : 'P-02'))
  if (!pin && !engulf) return null
  const extreme = pin
    ? long
      ? c[t].low
      : c[t].high
    : long
      ? Math.min(c[t - 1].low, c[t].low)
      : Math.max(c[t - 1].high, c[t].high)

  const tol = num(p, 'touchTolAtr', ID) * atr
  const touches = (ma: number) => (extreme - (ma + d * tol)) * d <= 0 && (close - ma) * d >= 0
  const maTouch = oneOf(p, 'maTouch', ID, MA_TOUCH)
  const touched =
    (maTouch !== 'slow' && touches(fast)) || (maTouch !== 'fast' && touches(slow))
  if (!touched) return null

  const swingLookback = int(p, 'swingLookback', ID)
  const swings = swingsOf(f, swingLookback)
  if (trendAt(swings, t) !== (long ? 'bullish' : 'bearish')) return null
  if (bool(p, 'rangeFilter', ID)) {
    const lookback = int(p, 'rangeLookback', ID)
    const ranging = inRangeRegime(c, confirmedSince(swings, t, t - lookback + 1), t, {
      lookback,
      minTouches: int(p, 'rangeMinTouches', ID),
      band: num(p, 'boundaryBandAtr', ID) * atr,
      minHeight: num(p, 'rangeMinHeightAtr', ID) * atr,
    })
    if (ranging) return null
  }
  if (bool(p, 'topDown', ID) && !topDownAligned(ctx, long, swingLookback)) return null

  const conservative = pin && oneOf(p, 'entryMode', ID, ENTRY_MODES) === 'conservative'
  const entryRef = conservative ? (c[t].high + c[t].low) / 2 : close
  const stop = extreme - d * num(p, 'stopBufferAtr', ID) * atr
  const risk = (entryRef - stop) * d
  if (!(risk > 0)) return null

  const zones = targetZones(ctx, f, swings, swingLookback)
  const zone = nearestBeyond(zones, entryRef, long)
  const target = zone ? (long ? zone.low : zone.high) : entryRef + d * num(p, 'fallbackR', ID) * risk
  if (((target - entryRef) * d) / risk < num(p, 'minRR', ID)) return null

  const out: Signal = {
    side: long ? 'long' : 'short',
    entry: conservative ? 'limit' : 'market',
    stop,
    target,
    tag: `${pin ? 'pin' : 'engulfing'}-${zone ? 'zone' : 'fallback'}`,
  }
  if (conservative) {
    out.price = entryRef
    out.expiryBars = int(p, 'limitBars', ID)
  }
  return out
}

/** F-2: 4H → 1D = direction and 1W not opposite; 1H → 1D = direction; 1D → 1W = direction. */
function topDownAligned(ctx: StrategyContext, long: boolean, lookback: number): boolean {
  const want = long ? 'bullish' : 'bearish'
  const against = long ? 'bearish' : 'bullish'
  const trend = (interval: Interval) => {
    const hf = htfFrame(ctx, interval)
    return trendAt(swingsOf(hf, lookback), hf.index)
  }
  if (ctx.interval === '4h') return trend('1d') === want && trend('1w') !== against
  if (ctx.interval === '1h') return trend('1d') === want
  if (ctx.interval === '1d') return trend('1w') === want
  throw new Error(`${ID}: no F-2 rule for signal interval ${ctx.interval}`)
}

/** T-NEXT candidate zones: confirmed pivots of the signal TF and each HTF, clustered by %. */
function targetZones(
  ctx: StrategyContext,
  f: Frame,
  swings: ReturnType<typeof swingsOf>,
  lookback: number,
): Zone[] {
  const p = ctx.params
  const span = int(p, 'zoneLookback', ID)
  const pct = num(p, 'zoneClusterPct', ID) / 100
  const pivots = confirmedSince(swings, f.index, f.index - span + 1)
  for (const interval of ctx.interval === '4h' ? (['1d', '1w'] as const) : []) {
    const hf = htfFrame(ctx, interval)
    if (hf.index < 0) continue
    pivots.push(...confirmedSince(swingsOf(hf, lookback), hf.index, hf.index - span + 1))
  }
  return clusterSwings(pivots, (price) => price * pct)
}
