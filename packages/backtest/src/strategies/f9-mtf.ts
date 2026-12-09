/**
 * F9-MTF — a higher-timeframe pattern or level with a lower-timeframe execution
 * (STRATEGY-CATALOG.md family F9: CR-06, CB-14, PA-05). One canonical spec; `mode` picks the card.
 * The base series is 1D.
 *
 * mode 'daily-pattern' (CR-06, default; long only):
 *  - Setup at the close of daily bar t: a P-08 bullish pin bar ("hammer"), a P-01 bullish engulfing
 *    or a P-06 morning star (core detector, ATR(14); `patterns` narrows the list).
 *  - Optional priorDecline: the confirmed Swing(swingLookback) trend at t is down (detectTrend).
 *  - Entry: market at the next daily open (00:00 UTC).
 *  - Stop: stopBufferAtr·ATR below the lowest low of the pattern bars (every matched pattern).
 *  - Exit: at the close of the holdBars-th daily bar held (time stop); no target.
 *
 * mode 'weekly-level' (CB-14; both sides):
 *  - Weekly bars are resampled inside the strategy from the daily series (lib/weekly.ts, complete
 *    Monday-UTC weeks only). Weekly zones = PA D4 pivot zones from confirmed Swing(wSwingLookback)
 *    weekly pivots of the last wZoneLookback weeks, >= wZoneMinTouches pivots each.
 *  - Setup at daily bar t (short; long is the mirror at support): a P-09 pin, P-16 IBFB or P-02
 *    engulfing (`signal`) whose extreme (pin high, break-bar high, max of the two engulfing highs)
 *    lies in [zone.low − tol, zone.high + tol] with the close back <= zone.high (tol =
 *    touchTolAtr·daily ATR). The daily trend is not checked (CB-14 is the counter-trend card).
 *  - requireWeeklyRejection: the last closed weekly bar reached the zone (high >= zone.low − weekly
 *    tol) and either its upper wick is >= wRejectionWickPct of its range or it is a weekly P-16.
 *  - Entry: market at the next open (E-PIN-A / E-IBFB / E-ENG). Stop: wStopBufferAtr·ATR beyond
 *    the pattern extreme. Target: T-NEXT on daily pivot zones, RR-GATE minRR, else fallbackR·R.
 * ATR = Wilder ATR(atrPeriod) on the frame it is used on, at its current bar.
 */
import type { Candle, CandlePatternId } from '@alertrade/core'
import type { Signal, StrategyContext } from '../types.js'
import type { DocumentedStrategy } from './doc.js'
import {
  atrOf,
  baseFrame,
  cbPatternsOf,
  finite,
  swingsOf,
  trendAt,
  type Frame,
} from './lib/frame.js'
import type { Zone } from './lib/levels.js'
import { bool, int, num, oneOf } from './lib/params.js'
import { nextLevelTarget, pivotZones } from './lib/pivot-zones.js'
import { weeklyFrame } from './lib/weekly.js'

const ID = 'F9-MTF'
const MODES = ['daily-pattern', 'weekly-level'] as const
const PATTERNS = ['all', 'hammer', 'engulfing', 'morning-star'] as const
const SIGNALS = ['any', 'pin', 'ibfb', 'engulfing'] as const

/** CR-06's patterns in the card's order: core id, tag, bars. */
const CR06: ReadonlyArray<{ id: CandlePatternId; name: (typeof PATTERNS)[number]; bars: number }> =
  [
    { id: 'P-08', name: 'hammer', bars: 1 },
    { id: 'P-01', name: 'engulfing', bars: 2 },
    { id: 'P-06', name: 'morning-star', bars: 3 },
  ]

export const f9Mtf: DocumentedStrategy = {
  id: ID,
  name: 'Multi-timeframe pattern / level (family F9)',
  family: 'F9',
  source: 'STRATEGY-CATALOG.md#2-families--test-the-idea-once-not-48-times',
  interval: '1d',
  warmupBars: 30,
  sides: ['long', 'short'],
  defaultParams: {
    mode: 'daily-pattern',
    patterns: 'all',
    priorDecline: false,
    signal: 'any',
    requireWeeklyRejection: true,
    atrPeriod: 14,
    stopBufferAtr: 0.25,
    holdBars: 1,
    swingLookback: 5,
    wSwingLookback: 3,
    wZoneLookback: 104,
    wZoneMinTouches: 2,
    wRejectionWickPct: 0.5,
    zoneLookback: 300,
    zoneClusterAtr: 0.5,
    zoneMinSwings: 2,
    zoneMinWidthAtr: 0.25,
    touchTolAtr: 0.1,
    wStopBufferAtr: 0.1,
    minRR: 2,
    fallbackR: 3,
  },
  description:
    "Daily pattern, next-day hold (CR-06): when yesterday's closed daily candle is a bullish pin " +
    "bar (hammer), a bullish engulfing or a morning star, buy at today's 00:00 UTC open with a stop " +
    "0.25 ATR below the lowest low of the pattern bars, and exit at today's daily close. Long only.",
  paramDocs: {
    mode: {
      description:
        "'daily-pattern' = CR-06 (default); 'weekly-level' = CB-14 (daily reversal pattern inside a weekly zone).",
      values: MODES,
      interpretation: true,
    },
    patterns: {
      description: 'CR-06 setup patterns: all three, or one of them.',
      values: PATTERNS,
      sweep: '{hammer, engulfing, morning_star} [subsets]',
    },
    priorDecline: {
      description:
        "CR-06's optional prior-decline check: confirmed swing trend down at the pattern bar.",
      interpretation: true,
    },
    signal: {
      description:
        'CB-14 daily signal: P-08/P-09 pin, P-15/P-16 IBFB, P-01/P-02 engulfing, or any.',
      values: SIGNALS,
      sweep: '[pin | ibfb | engulfing | any]',
    },
    requireWeeklyRejection: {
      description:
        'CB-14: the last closed weekly bar must reject the zone (long wick or weekly IBFB).',
      sweep: '[true | false]',
    },
    atrPeriod: { description: 'Wilder ATR period (daily and weekly).', interpretation: true },
    stopBufferAtr: {
      description: 'CR-06 stop buffer below the pattern low, in ATR (crypto-part1 default buffer).',
      interpretation: true,
    },
    holdBars: {
      description:
        "CR-06: daily bars held before the time exit (1 = exit at the entry day's close).",
      interpretation: true,
    },
    swingLookback: {
      description: 'Daily swing pivot size (CR-06 prior decline, CB-14 daily target zones).',
      interpretation: true,
    },
    wSwingLookback: {
      description: 'Weekly swing pivot size for CB-14 zones.',
      interpretation: true,
    },
    wZoneLookback: {
      description: 'Weeks of weekly pivot history for CB-14 zones.',
      interpretation: true,
    },
    wZoneMinTouches: {
      description: 'CB-14: weekly pivots (rejections) a zone needs.',
      interpretation: true,
      sweep: '[1–3]',
    },
    wRejectionWickPct: {
      description: 'CB-14: weekly rejection wick, as a fraction of the weekly range.',
      interpretation: true,
      sweep: '[0.3–0.7]',
    },
    zoneLookback: {
      description: 'Daily bars of pivot history for CB-14 targets.',
      interpretation: true,
    },
    zoneClusterAtr: {
      description: 'Pivots within this many ATR form one zone (PA D4), daily and weekly.',
      interpretation: true,
    },
    zoneMinSwings: {
      description: 'Daily pivots needed for a CB-14 target zone.',
      interpretation: true,
    },
    zoneMinWidthAtr: {
      description: 'Zones are padded to at least this width, in ATR of their own timeframe.',
      interpretation: true,
    },
    touchTolAtr: {
      description:
        'CB-14: tolerance for "inside the weekly zone", in ATR of the timeframe checked.',
      interpretation: true,
    },
    wStopBufferAtr: {
      description: 'CB-14 stop buffer beyond the pattern extreme, in daily ATR (CB stopBuffer).',
      interpretation: true,
    },
    minRR: { description: 'CB-14 RR-GATE: minimum reward to the target, in R.', sweep: '[1.5–3]' },
    fallbackR: {
      description: 'CB-14 target in R when no daily zone lies beyond the entry.',
      interpretation: true,
    },
  },
  notes: [
    "Default mode = CR-06, the catalog's first Wave 5 test; it is long only, as the card is. `sides` lists both because the weekly-level mode is two-sided; the short-side ablation of the default is empty.",
    "CR-06 is run as a 1D strategy with a 1-bar time stop: the stop is checked on the daily bar's low (touched any time that day = stopped, at the stop price plus slippage) and the exit is the daily close at 24:00 UTC instead of 23:55. entry_delay_h and exit_before_close_min are not modelled; the stop: none variant is not available (the engine needs a stop).",
    "CR-06's BTC context filter is not implemented: a strategy sees only its own symbol. The pattern definitions are the core candlestick-bible detector's (P-08 pin = hammer geometry, P-01, P-06), since CR-06 only names the patterns.",
    "CB-14 weekly bars are resampled from the daily series inside the strategy (no 1w HTF is declared, which keeps the MEXC 1h cross-feed usable); with warmupBars 30 the first months of each symbol have few or no weekly zones. Its stop option past the weekly zone's far edge is not implemented.",
    'PA-05 (daily area of value + 4H 1-2-3 break with a sell-stop) is not implemented: it needs a 4H base with a daily HTF, a different base timeframe from CR-06 and CB-14.',
  ],
  onBar(ctx) {
    const mode = oneOf(ctx.params, 'mode', ID, MODES)
    return mode === 'daily-pattern' ? dailyPattern(ctx) : weeklyLevel(ctx)
  },
}

/** CR-06: bullish daily pattern at t → long at the next open, held holdBars days. */
function dailyPattern(ctx: StrategyContext): Signal | null {
  const p = ctx.params
  const which = oneOf(p, 'patterns', ID, PATTERNS)
  const f = baseFrame(ctx)
  const t = ctx.index
  const atr = atrOf(f, int(p, 'atrPeriod', ID))[t]
  if (!finite(atr) || atr <= 0) return null
  const matches = cbPatternsOf(f)[t]
  let low = Number.POSITIVE_INFINITY
  let tag = ''
  for (const pat of CR06) {
    if (which !== 'all' && which !== pat.name) continue
    if (t < pat.bars - 1 || !matches.some((m) => m.id === pat.id)) continue
    for (let k = t - pat.bars + 1; k <= t; k++) low = Math.min(low, f.candles[k].low)
    if (tag === '') tag = `cr06-${pat.name}`
  }
  if (tag === '') return null
  if (
    bool(p, 'priorDecline', ID) &&
    trendAt(swingsOf(f, int(p, 'swingLookback', ID)), t) !== 'bearish'
  ) {
    return null
  }
  const stop = low - num(p, 'stopBufferAtr', ID) * atr
  if (!(stop < ctx.candles[t].close)) return null
  return {
    side: 'long',
    entry: 'market',
    stop,
    timeStopBars: int(p, 'holdBars', ID),
    tag,
  }
}

interface DailySignal {
  extreme: number
  kind: 'pin' | 'ibfb' | 'engulfing'
}

/** CB-14 daily signal at t in direction `long`, with its extreme. */
function dailySignal(
  f: Frame,
  t: number,
  long: boolean,
  allow: (typeof SIGNALS)[number],
): DailySignal | null {
  const matches = cbPatternsOf(f)[t]
  const c: readonly Candle[] = f.candles
  const has = (id: CandlePatternId) => matches.some((m) => m.id === id)
  const ext = (k: number) => (long ? c[k].low : c[k].high)
  if ((allow === 'any' || allow === 'pin') && has(long ? 'P-08' : 'P-09')) {
    return { extreme: ext(t), kind: 'pin' }
  }
  if ((allow === 'any' || allow === 'ibfb') && has(long ? 'P-15' : 'P-16')) {
    return { extreme: ext(t), kind: 'ibfb' }
  }
  if ((allow === 'any' || allow === 'engulfing') && t >= 1 && has(long ? 'P-01' : 'P-02')) {
    const e = long ? Math.min(ext(t - 1), ext(t)) : Math.max(ext(t - 1), ext(t))
    return { extreme: e, kind: 'engulfing' }
  }
  return null
}

/** The last closed weekly bar rejects `z` in direction `long` (long wick toward it, or IBFB). */
function weeklyRejects(w: Frame, z: Zone, long: boolean, wickPct: number, tol: number): boolean {
  if (w.index < 0) return false
  const b = w.candles[w.index]
  const range = b.high - b.low
  if (!(range > 0)) return false
  const reached = long ? b.low <= z.high + tol : b.high >= z.low - tol
  if (!reached) return false
  const wick = long ? Math.min(b.open, b.close) - b.low : b.high - Math.max(b.open, b.close)
  if (wick >= wickPct * range) return true
  return cbPatternsOf(w)[w.index].some((m) => m.id === (long ? 'P-15' : 'P-16'))
}

/** CB-14: daily reversal pattern inside a weekly zone, T-NEXT on daily zones. */
function weeklyLevel(ctx: StrategyContext): Signal | null {
  const p = ctx.params
  const allow = oneOf(p, 'signal', ID, SIGNALS)
  const f = baseFrame(ctx)
  const t = ctx.index
  const atrPeriod = int(p, 'atrPeriod', ID)
  const atr = atrOf(f, atrPeriod)[t]
  if (!finite(atr) || atr <= 0) return null
  const w = weeklyFrame(f)
  if (w.index < 0) return null
  const watr = atrOf(w, atrPeriod)[w.index]
  if (!finite(watr) || watr <= 0) return null
  const clusterAtr = num(p, 'zoneClusterAtr', ID)
  const minWidthAtr = num(p, 'zoneMinWidthAtr', ID)
  const weeklyZones = pivotZones(swingsOf(w, int(p, 'wSwingLookback', ID)), w.index, watr, {
    lookback: int(p, 'wZoneLookback', ID),
    clusterAtr,
    minSwings: int(p, 'wZoneMinTouches', ID),
    minWidthAtr,
  })
  if (weeklyZones.length === 0) return null
  const touchTol = num(p, 'touchTolAtr', ID)
  const tol = touchTol * atr
  const requireRejection = bool(p, 'requireWeeklyRejection', ID)
  const wickPct = num(p, 'wRejectionWickPct', ID)
  const close = ctx.candles[t].close

  for (const long of [true, false]) {
    const sig = dailySignal(f, t, long, allow)
    if (sig === null) continue
    const zone = weeklyZones.find(
      (z) =>
        sig.extreme >= z.low - tol &&
        sig.extreme <= z.high + tol &&
        (long ? close >= z.low : close <= z.high) &&
        (!requireRejection || weeklyRejects(w, z, long, wickPct, touchTol * watr)),
    )
    if (zone === undefined) continue
    const d = long ? 1 : -1
    const stop = sig.extreme - d * num(p, 'wStopBufferAtr', ID) * atr
    const risk = (close - stop) * d
    if (!(risk > 0)) continue
    const dailyZones = pivotZones(swingsOf(f, int(p, 'swingLookback', ID)), t, atr, {
      lookback: int(p, 'zoneLookback', ID),
      clusterAtr,
      minSwings: int(p, 'zoneMinSwings', ID),
      minWidthAtr,
    })
    const pick = nextLevelTarget(
      dailyZones,
      close,
      risk,
      long,
      num(p, 'minRR', ID),
      num(p, 'fallbackR', ID),
    )
    if (pick === null) continue
    return {
      side: long ? 'long' : 'short',
      entry: 'market',
      stop,
      target: pick.target,
      tag: `cb14-${sig.kind}${pick.fromLevel ? '' : '-fallback'}`,
    }
  }
  return null
}
