/**
 * Funding-rate carry, simulated day by day: long spot + short USDⓈ-M perpetual of the same coin,
 * equal notional, so the price moves cancel and the position collects funding while it is
 * positive. Fixed size (no compounding), like the bar engine.
 *
 * Two steps, so decisions can never depend on P&L or on the future:
 *  1. decidePositions: every Monday open, using only information up to the Sunday close (funding
 *     settled strictly before it, bars that opened before it), exit and enter positions.
 *  2. positionPath: the daily P&L of one position from its entry open to its exit open: spot leg,
 *     perp leg (the basis), funding settlements strictly inside the holding period, fees and
 *     slippage on all four fills. The account curve is the sum of the paths.
 *
 * A leg with no bar on a day keeps its last close (no P&L that day). A position is only closed
 * when its signal turns off or disappears (funding stopped); if either leg has no bar on that
 * Monday it is closed at its last closes (stale exit), as the bar engine holds a delisted coin at
 * its last close. Missing bars alone never force an exit. Positions still open at the end close at the last close.
 * Idle capital earns nothing.
 */
import type { Candle } from '../types.js'
import type { FundingPoint } from '../data/funding.js'

export const DAY_MS = 86_400_000
const MONDAY = 1

export interface CarryCoin {
  /** Universe listing key (spot), e.g. 'BTCUSDT' or 'LUNAUSDT#2'. */
  key: string
  perp: string
  /** Perp contract size versus spot (1000 for 1000SHIBUSDT). */
  mult: number
  spot: ReadonlyMap<number, Candle>
  perpBars: ReadonlyMap<number, Candle>
  /** Funding settlements, ascending by time. */
  funding: readonly FundingPoint[]
}

export interface CarryInput {
  coins: readonly CarryCoin[]
  isMember(key: string, time: number): boolean
}

export interface CarryParams {
  /** Trailing window of the funding signal, days. */
  lookbackDays: number
  /** Enter when the trailing funding, annualised, is above this (%). */
  entryAnnualPct: number
  /** Exit when it is at or below this (%). */
  exitAnnualPct: number
  maxPositions: number
  /** Notional of each leg, % of the starting equity. */
  positionPct: number
}

export interface CarryCosts {
  spotFeePct: number
  perpFeePct: number
  slippageBps: number
}

/**
 * How a held position is managed (AT-07 onward). AT-06 was registered without these: quantity
 * fixed at entry and liquidation only reported.
 */
export interface CarryMechanics {
  /** Every Monday open, resize both legs back to the target notional (costs on the trades). */
  resizeWeekly: boolean
  /**
   * A 1× short is liquidated when the perp trades at this multiple of its last entry/resize price
   * (null: not modelled). Counted per position-day; the validation fails on any.
   */
  liquidationMultiple: number | null
  /**
   * AT-08 onward: when a daily perp close is at or above this multiple of the reference price,
   * resize both legs at the next open (null: weekly only). Uses only that close: no lookahead.
   */
  resizeTriggerMultiple?: number | null
}

export const NO_MECHANICS: CarryMechanics = {
  resizeWeekly: false,
  liquidationMultiple: null,
  resizeTriggerMultiple: null,
}

export const CARRY_DEFAULT_COSTS: CarryCosts = { spotFeePct: 0.1, perpFeePct: 0.05, slippageBps: 5 }

/** |perp / (mult × spot) − 1| above this on the decision close means the two series disagree. */
export const MAX_BASIS = 0.2

export interface PlannedPosition {
  key: string
  /** Day of the Monday open it entered at. */
  entryDay: number
  /** Day of the Monday open it exited at, or null when still open at the end. */
  exitDay: number | null
  exitReason: 'signal' | 'no-signal' | 'stale' | 'end'
  /** Annualised trailing funding at entry (%). */
  signalPct: number
}

const isMonday = (day: number) => new Date(day * DAY_MS).getUTCDay() === MONDAY

/** Index of the first point with time >= t. */
function lowerBound(points: readonly FundingPoint[], t: number): number {
  let lo = 0
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (points[mid].time < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * Annualised trailing funding (%) from settlements in [t − lookback, t) — strictly before the
 * decision time — or null when fewer than lookback − 1 distinct days have a settlement.
 */
export function trailingFundingPct(
  funding: readonly FundingPoint[],
  t: number,
  lookbackDays: number,
): number | null {
  const a = lowerBound(funding, t - lookbackDays * DAY_MS)
  const b = lowerBound(funding, t)
  let sum = 0
  const days = new Set<number>()
  for (let i = a; i < b; i++) {
    sum += funding[i].rate
    days.add(Math.floor(funding[i].time / DAY_MS))
  }
  if (days.size < lookbackDays - 1) return null
  return (sum * 365 * 100) / lookbackDays
}

/** Can a position be opened or closed normally on Monday `day` (decided at its open)? */
function tradable(c: CarryCoin, day: number): boolean {
  const s = c.spot.get(day)
  const p = c.perpBars.get(day)
  const s0 = c.spot.get(day - 1)
  const p0 = c.perpBars.get(day - 1)
  if (!s || !p || !s0 || !p0) return false
  return Math.abs(p0.close / (c.mult * s0.close) - 1) <= MAX_BASIS
}

/** Coins that could be entered on Monday `day`, with their signal (no threshold applied). */
export function eligibleOn(
  input: CarryInput,
  day: number,
  lookbackDays: number,
): Array<{ coin: CarryCoin; signalPct: number }> {
  const t = day * DAY_MS
  const out: Array<{ coin: CarryCoin; signalPct: number }> = []
  for (const coin of input.coins) {
    if (!input.isMember(coin.key, t) || !tradable(coin, day)) continue
    const signalPct = trailingFundingPct(coin.funding, t, lookbackDays)
    if (signalPct !== null) out.push({ coin, signalPct })
  }
  return out
}

export function decidePositions(
  input: CarryInput,
  params: CarryParams,
  startDay: number,
  endDay: number,
): PlannedPosition[] {
  const done: PlannedPosition[] = []
  const open = new Map<string, PlannedPosition>()
  const byKey = new Map(input.coins.map((c) => [c.key, c]))
  for (let day = startDay; day < endDay; day++) {
    if (!isMonday(day)) continue
    const t = day * DAY_MS
    for (const [key, pos] of [...open]) {
      const coin = byKey.get(key) as CarryCoin
      const sig = trailingFundingPct(coin.funding, t, params.lookbackDays)
      if (sig !== null && sig > params.exitAnnualPct) continue // keep holding
      // Wants out: the signal turned off, or there is no signal (funding stopped).
      const canTrade = coin.spot.get(day) !== undefined && coin.perpBars.get(day) !== undefined
      const exitReason = !canTrade ? 'stale' : sig === null ? 'no-signal' : 'signal'
      done.push({ ...pos, exitDay: day, exitReason })
      open.delete(key)
    }
    const free = params.maxPositions - open.size
    if (free <= 0) continue
    const candidates = eligibleOn(input, day, params.lookbackDays)
      .filter((x) => !open.has(x.coin.key) && x.signalPct > params.entryAnnualPct)
      .sort((a, b) => b.signalPct - a.signalPct || (a.coin.key < b.coin.key ? -1 : 1))
      .slice(0, free)
    for (const x of candidates) {
      open.set(x.coin.key, {
        key: x.coin.key,
        entryDay: day,
        exitDay: null,
        exitReason: 'end',
        signalPct: x.signalPct,
      })
    }
  }
  for (const pos of open.values()) done.push(pos)
  return done.sort((a, b) => a.entryDay - b.entryDay || (a.key < b.key ? -1 : 1))
}

export interface PositionResult {
  key: string
  perp: string
  entryDay: number
  exitDay: number | null
  exitReason: PlannedPosition['exitReason']
  signalPct: number
  /** Daily P&L ($) for days startDay.. of the window (index = day − startDay). */
  daily: Map<number, number>
  fundingPnl: number
  spotPnl: number
  perpPnl: number
  fees: number
  net: number
  /** Days the perp traded at ≥ 1.8× its reference price (entry, or last resize). */
  liquidationRiskDays: number
  /** Days at or past the liquidation multiple (only when modelled). */
  liquidations: number
  /** Fees and slippage of the weekly resizes (included in `fees`). */
  resizeCosts: number
}

/** Daily P&L of one position, in $, on a fixed notional of positionPct% of initial equity. */
export function positionPath(
  coin: CarryCoin,
  plan: Pick<PlannedPosition, 'entryDay' | 'exitDay' | 'exitReason' | 'signalPct'>,
  notional: number,
  costs: CarryCosts,
  endDay: number,
  mech: CarryMechanics = NO_MECHANICS,
): PositionResult {
  const slip = costs.slippageBps / 10_000
  const fs = costs.spotFeePct / 100
  const fp = costs.perpFeePct / 100
  const e = plan.entryDay
  const sOpen = (coin.spot.get(e) as Candle).open
  const pOpen = (coin.perpBars.get(e) as Candle).open
  const fillS = sOpen * (1 + slip)
  const fillP = pOpen * (1 - slip)
  let qtyS = notional / fillS
  let qtyP = notional / fillP
  let refP = fillP
  let resizeNext = false
  const trigger = mech.resizeTriggerMultiple ?? null
  let liquidations = 0
  let resizeCosts = 0
  const daily = new Map<number, number>()
  let markS = fillS
  let markP = fillP
  let spotPnl = 0
  let perpPnl = 0
  let fundingPnl = 0
  let fees = notional * fs + notional * fp
  let liq = 0
  const add = (d: number, v: number) => daily.set(d, (daily.get(d) ?? 0) + v)
  add(e, -fees)
  const entryTime = e * DAY_MS
  const last = plan.exitDay === null ? endDay - 1 : plan.exitDay - 1
  let fi = lowerBound(coin.funding, entryTime + 1)
  for (let d = e; d <= last; d++) {
    const s = coin.spot.get(d)
    const p = coin.perpBars.get(d)
    if (d > e && ((mech.resizeWeekly && isMonday(d)) || resizeNext) && s && p) {
      resizeNext = false
      // Mark both legs to the open, then trade them back to the target notional.
      const vs = qtyS * (s.open - markS)
      const vp = -qtyP * (p.open - markP)
      spotPnl += vs
      perpPnl += vp
      add(d, vs + vp)
      markS = s.open
      markP = p.open
      const nS = notional / s.open
      const nP = notional / p.open
      const cost =
        Math.abs(nS - qtyS) * s.open * (slip + fs) + Math.abs(nP - qtyP) * p.open * (slip + fp)
      fees += cost
      resizeCosts += cost
      add(d, -cost)
      qtyS = nS
      qtyP = nP
      refP = p.open
    }
    if (s) {
      const v = qtyS * (s.close - markS)
      spotPnl += v
      add(d, v)
      markS = s.close
    }
    if (p) {
      const v = -qtyP * (p.close - markP)
      perpPnl += v
      add(d, v)
      markP = p.close
      if (p.high >= refP * 1.8) liq++
      if (mech.liquidationMultiple !== null && p.high >= refP * mech.liquidationMultiple) {
        liquidations++
      }
      if (trigger !== null && p.close >= refP * trigger) resizeNext = true
    }
    const dayEnd = (d + 1) * DAY_MS
    while (fi < coin.funding.length && coin.funding[fi].time < dayEnd) {
      const f = coin.funding[fi]
      if (f.time > entryTime) {
        const v = qtyP * markP * f.rate
        fundingPnl += v
        add(d, v)
      }
      fi++
    }
  }
  // Exit: at the exit Monday's open, or at the last closes (stale exit / end of window).
  let exitS: number
  let exitP: number
  let exitDay: number
  if (plan.exitDay !== null && (plan.exitReason === 'signal' || plan.exitReason === 'no-signal')) {
    exitS = (coin.spot.get(plan.exitDay) as Candle).open
    exitP = (coin.perpBars.get(plan.exitDay) as Candle).open
    exitDay = plan.exitDay
  } else {
    exitS = markS
    exitP = markP
    exitDay = plan.exitDay ?? endDay - 1
  }
  const outS = exitS * (1 - slip)
  const outP = exitP * (1 + slip)
  const vS = qtyS * (outS - markS)
  const vP = -qtyP * (outP - markP)
  const exitFees = qtyS * outS * fs + qtyP * outP * fp
  spotPnl += vS
  perpPnl += vP
  fees += exitFees
  add(exitDay, vS + vP - exitFees)
  return {
    key: coin.key,
    perp: coin.perp,
    entryDay: e,
    exitDay: plan.exitDay,
    exitReason: plan.exitReason,
    signalPct: plan.signalPct,
    daily,
    fundingPnl,
    spotPnl,
    perpPnl,
    fees,
    net: spotPnl + perpPnl + fundingPnl - fees,
    liquidationRiskDays: liq,
    liquidations,
    resizeCosts,
  }
}

export interface CarryRun {
  params: CarryParams
  costs: CarryCosts
  startDay: number
  endDay: number
  initialEquity: number
  mechanics: CarryMechanics
  positions: PositionResult[]
  /** Engine-style equity points at each day's close (time = next day 00:00 UTC). */
  equity: Array<{ time: number; equity: number }>
  /** Open positions at each day's close. */
  openCount: number[]
}

export function simulateCarry(
  input: CarryInput,
  params: CarryParams,
  costs: CarryCosts,
  o: {
    startDay: number
    endDay: number
    initialEquity: number
    plan?: PlannedPosition[]
    mechanics?: CarryMechanics
  },
): CarryRun {
  const mechanics = o.mechanics ?? NO_MECHANICS
  const plan = o.plan ?? decidePositions(input, params, o.startDay, o.endDay)
  const byKey = new Map(input.coins.map((c) => [c.key, c]))
  const notional = (params.positionPct / 100) * o.initialEquity
  const positions = plan.map((p) =>
    positionPath(byKey.get(p.key) as CarryCoin, p, notional, costs, o.endDay, mechanics),
  )
  const n = o.endDay - o.startDay
  const pnl = new Float64Array(n)
  const openCount = new Array<number>(n).fill(0)
  for (const r of positions) {
    for (const [d, v] of r.daily) if (d >= o.startDay && d < o.endDay) pnl[d - o.startDay] += v
    const last = r.exitDay === null ? o.endDay : r.exitDay
    for (let d = r.entryDay; d < last; d++) if (d >= o.startDay) openCount[d - o.startDay]++
  }
  const equity: CarryRun['equity'] = []
  let eq = o.initialEquity
  for (let i = 0; i < n; i++) {
    eq += pnl[i]
    equity.push({ time: (o.startDay + i + 1) * DAY_MS, equity: eq })
  }
  return {
    params,
    costs,
    startDay: o.startDay,
    endDay: o.endDay,
    initialEquity: o.initialEquity,
    mechanics,
    positions,
    equity,
    openCount,
  }
}
