/**
 * Single-run report (report.md) and the compact stdout summary.
 *
 * Every ratio is printed next to its trade count and the expectancy's 95% bootstrap CI, so a
 * number is never read without its sample size (BACKTEST-PLAN §2.3: never a win rate alone).
 */
import type { Candle } from '@alertrade/core'
import { computeMetrics } from '../engine/metrics.js'
import { formatBarTime, formatDuration } from '../data/time.js'
import type { SkippedSymbol } from '../runner/load.js'
import { buyAndHoldBenchmark, type BuyAndHold } from '../strategies/baselines.js'
import { isDocumented } from '../strategies/doc.js'
import { detectRuin, ruinSentence } from './ruin.js'
import {
  INTERVAL_MS,
  type BlockReason,
  type ExitReason,
  type Params,
  type RunResult,
  type Side,
  type Strategy,
  type Trade,
} from '../types.js'

export interface RunReportInput {
  result: RunResult
  strategy: Strategy
  /** Base candles per symbol (warm-up included), for buy & hold. */
  candles: Readonly<Record<string, readonly Candle[]>>
  skipped: readonly SkippedSymbol[]
  /** Warm-up bars before start, per symbol. */
  warmup: Readonly<Record<string, number>>
  /** Window as ms (inclusive start, exclusive end). */
  start: number
  end: number
  /** Parameters given on the command line (the rest are defaults). */
  overrides: Params
  allowBadData: boolean
  /** The command line, for reproducibility. */
  command?: string
}

/** Pre-registered data split (BACKTEST-PLAN §3). */
const OOS_START = Date.UTC(2024, 0, 1)
const HOLDOUT_START = Date.UTC(2025, 5, 1)
const STAGE1_MIN_TRADES = 200

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export const fmtR = (v: number, digits = 3) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}R`
export const fmtPct = (v: number, digits = 1) => `${v >= 0 ? '' : '−'}${Math.abs(v).toFixed(digits)}%`
export const fmtSignedPct = (v: number, digits = 1) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}%`
export const fmtNum = (v: number, digits = 2) => (Number.isFinite(v) ? v.toFixed(digits) : '–')
export const fmtCi = (ci: readonly [number, number]) => `[${fmtR(ci[0])}, ${fmtR(ci[1])}]`
const day = (t: number) => new Date(t).toISOString().slice(0, 10)

function table(header: readonly string[], rows: ReadonlyArray<readonly string[]>, align?: string[]): string {
  const sep = header.map((_, i) => (align?.[i] === 'l' ? '---' : '---:'))
  return [header, sep, ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n')
}

/** How much of the result is cost: fees in R, expectancy before fees, typical stop distance. */
export function costProfile(trades: readonly Trade[]): { grossExpectancyR: number; avgFeesR: number; medianStopPct: number } {
  if (trades.length === 0) return { grossExpectancyR: 0, avgFeesR: 0, medianStopPct: 0 }
  let gross = 0
  let fees = 0
  const stops: number[] = []
  for (const t of trades) {
    const risk = t.riskPerUnit * t.qty
    gross += t.grossPnl / risk
    fees += t.fees / risk
    stops.push((t.riskPerUnit / t.entryPrice) * 100)
  }
  stops.sort((a, b) => a - b)
  const mid = stops.length >> 1
  const median = stops.length % 2 ? stops[mid] : (stops[mid - 1] + stops[mid]) / 2
  return { grossExpectancyR: gross / trades.length, avgFeesR: fees / trades.length, medianStopPct: median }
}

function groupCi(trades: readonly Trade[], initialEquity: number): readonly [number, number] {
  return trades.length === 0 ? [0, 0] : computeMetrics(trades, [], initialEquity).expectancyCI95
}

// ---------------------------------------------------------------------------
// Buy & hold
// ---------------------------------------------------------------------------

export interface BuyAndHoldRow {
  symbol: string
  bh: BuyAndHold | null
  trades: number
  totalR: number
  /** Strategy net PnL on this symbol as % of initial equity (non-compounding). */
  netPct: number
}

export function buyAndHoldRows(input: RunReportInput): BuyAndHoldRow[] {
  const { result } = input
  const ms = INTERVAL_MS[input.strategy.interval]
  const initial = result.spec.config.risk.initialEquity
  return result.spec.symbols.map((symbol) => {
    const trades = result.trades.filter((t) => t.symbol === symbol)
    const bh = buyAndHoldBenchmark(input.candles[symbol] ?? [], input.start, input.end, ms)
    return {
      symbol,
      bh,
      trades: trades.length,
      totalR: trades.reduce((s, t) => s + t.rMultiple, 0),
      netPct: (trades.reduce((s, t) => s + t.netPnl, 0) / initial) * 100,
    }
  })
}

// ---------------------------------------------------------------------------
// report.md
// ---------------------------------------------------------------------------

export function renderReport(input: RunReportInput): string {
  const { result, strategy } = input
  const { spec, metrics: m } = result
  const cfg = spec.config
  const initial = cfg.risk.initialEquity
  const doc = isDocumented(strategy) ? strategy : null
  const out: string[] = []
  const ci = fmtCi(m.expectancyCI95)
  const n = String(m.trades)
  const ruin = detectRuin(result.equity, initial, cfg.risk.riskPct)
  const wiped = ruinSentence(ruin)

  out.push(`# ${strategy.id} — ${strategy.name}`)
  out.push('')
  out.push(
    `${spec.exchange} · ${spec.interval}${strategy.htfIntervals?.length ? ` (+${strategy.htfIntervals.join(', ')})` : ''} · ` +
      `${spec.symbols.length} symbol(s) · ${spec.start} → ${spec.end} · shorts ${cfg.risk.allowShorts ? 'allowed' : 'blocked (spot)'}`,
  )
  out.push('')
  out.push(
    `**${m.trades} trades · expectancy ${fmtR(m.expectancyR)} (95% CI ${ci}) · PF ${fmtNum(m.profitFactorR)} · ` +
      `total ${fmtR(m.totalR, 1)} · ${wiped ?? `max DD ${fmtPct(m.maxDrawdownPct)}`}**`,
  )
  out.push('')

  // --- Spec ---------------------------------------------------------------
  out.push('## Spec')
  out.push('')
  if (doc) out.push(doc.description, '')
  const specRows: string[][] = [
    ['Strategy', `${strategy.id} (${strategy.family ?? '—'})`],
    ['Source', strategy.source ? `docs/research/${strategy.source}` : '—'],
    ['Interval', `${spec.interval}${strategy.htfIntervals?.length ? `, HTF ${strategy.htfIntervals.join(', ')}` : ''}`],
    ['Sides (strategy)', strategy.sides.join(', ')],
    ['Exchange', spec.exchange],
    ['Symbols', spec.symbols.join(', ')],
    ['Window', `${spec.start} → ${spec.end} (end exclusive)`],
    ['Warm-up', `${strategy.warmupBars} bars required; loaded ${Object.entries(input.warmup).map(([s, w]) => `${s} ${w}`).join(', ')}`],
    ['Costs', `taker ${cfg.costs.takerFeePct}% · maker ${cfg.costs.makerFeePct}% · slippage ${cfg.costs.slippageBps} bps · stop slippage ${cfg.costs.stopSlippageBps} bps`],
    [
      'Risk',
      `${cfg.risk.riskPct}% of ${cfg.risk.compounding ? 'current' : 'initial'} equity (${initial}) per trade · max ${cfg.risk.maxConcurrentPositions} open · ` +
        `${cfg.risk.maxLossesPerDay || 'no'} losses/day limit · cooldown ${cfg.risk.cooldownBarsAfterLoss} bars · max notional ${cfg.risk.maxNotionalPct}% · shorts ${cfg.risk.allowShorts ? 'on' : 'off'}`,
    ],
    ['Data hash', `\`${result.dataHash}\``],
    ['Run', `${result.startedAt} (${result.durationMs} ms)`],
  ]
  if (input.command) specRows.push(['Command', `\`${input.command}\``])
  out.push(table(['', ''], specRows, ['l', 'l']))
  out.push('')
  out.push('Parameters (`*` = overridden on the command line, `†` = default is our interpretation):')
  out.push('')
  const paramRows = Object.keys(spec.params).map((key) => {
    const d = doc?.paramDocs[key]
    const flags = `${key in input.overrides ? '*' : ''}${d?.interpretation ? '†' : ''}`
    return [`\`${key}\`${flags}`, `\`${String(spec.params[key])}\``, d?.description ?? '', d?.sweep ?? '']
  })
  out.push(table(['Param', 'Value', 'Meaning', 'Card sweep'], paramRows, ['l', 'l', 'l', 'l']))
  out.push('')

  // --- Data quality ---------------------------------------------------------
  out.push('## Data quality')
  out.push('')
  const dqRows = result.dataQuality.map((r) => {
    const ms = INTERVAL_MS[r.interval]
    const expected = r.bars ? Math.floor((r.lastOpenTime - r.firstOpenTime) / ms) + 1 : 0
    const largest = r.gaps.reduce((a, g) => Math.max(a, g[2]), 0)
    const notes = r.problems.filter((p) => !p.startsWith('gap ')).slice(0, 3).join('; ')
    return [
      `${r.symbol} ${r.interval}`,
      String(r.bars),
      r.bars ? `${formatBarTime(r.firstOpenTime, r.interval)} → ${formatBarTime(r.lastOpenTime, r.interval)}` : '–',
      `${r.missingBars} (${expected ? ((r.missingBars / expected) * 100).toFixed(2) : '0.00'}%)`,
      String(r.gaps.length),
      largest ? formatDuration(largest * ms) : '–',
      r.ok ? 'OK' : '**FAIL**',
      notes || '',
    ]
  })
  out.push(table(['Series', 'Bars', 'Range (incl. warm-up)', 'Missing', 'Gaps', 'Largest gap', 'Check', 'Notes'], dqRows, ['l', 'r', 'l', 'r', 'r', 'r', 'l', 'l']))
  out.push('')
  if (input.skipped.length) {
    out.push('**Skipped symbols** (no data in the window):')
    out.push('')
    for (const s of input.skipped) out.push(`- ${s.symbol}: ${s.reason}`)
    out.push('')
  }
  const bad = result.dataQuality.filter((r) => !r.ok)
  if (bad.length) {
    out.push(`**${bad.length} series failed the quality check; the run used them because of --allow-bad-data.**`)
    out.push('')
  }

  // --- Metrics ----------------------------------------------------------------
  out.push('## Metrics')
  out.push('')
  const row = (name: string, value: string): string[] => [name, value, n, ci]
  const cost = costProfile(result.trades)
  out.push(
    table(
      ['Metric', 'Value', 'Trades', 'Expectancy 95% CI'],
      [
        row('Trades (wins / losses)', `${m.trades} (${m.wins} / ${m.losses})`),
        row('Win rate', fmtPct(m.winRate * 100)),
        row('Avg win / avg loss', `${fmtR(m.avgWinR, 2)} / ${fmtR(m.avgLossR, 2)}`),
        row('Payoff ratio', fmtNum(m.payoffRatio)),
        row('Expectancy (net)', fmtR(m.expectancyR)),
        row('Expectancy before fees (slippage still in fills)', fmtR(cost.grossExpectancyR)),
        row('Avg fees per trade', fmtR(-cost.avgFeesR)),
        row('Median stop distance (% of entry)', fmtPct(cost.medianStopPct, 2)),
        row('Profit factor (R)', fmtNum(m.profitFactorR)),
        row('Total R', fmtR(m.totalR, 1)),
        row('Net PnL / return', `${fmtNum(m.netPnl, 0)} / ${fmtSignedPct(m.returnPct)}`),
        row('Max drawdown', wiped ? `${wiped} (${fmtNum(m.maxDrawdownR, 1)}R peak-to-trough)` : `${fmtPct(m.maxDrawdownPct)} (${fmtNum(m.maxDrawdownR, 1)}R)`),
        row('Longest losing streak', String(m.longestLosingStreak)),
        row('Worst 20-trade window', fmtR(m.worst20TradeR, 1)),
        row('Sharpe / Sortino (daily, ann.)', `${fmtNum(m.sharpe)} / ${fmtNum(m.sortino)}`),
        row('Exposure', fmtPct(m.exposure * 100)),
        row('Avg bars held', fmtNum(m.avgBarsHeld, 1)),
      ],
      ['l', 'r', 'r', 'r'],
    ),
  )
  out.push('')

  const groupTable = <K extends string | number>(
    title: string,
    label: string,
    groups: Array<{ key: K; trades: number; totalR: number; expectancyR: number; winRate: number }>,
    pick: (t: Trade, key: K) => boolean,
  ) => {
    out.push(`### ${title}`)
    out.push('')
    if (groups.length === 0) {
      out.push('_no trades_', '')
      return
    }
    out.push(
      table(
        [label, 'Trades', 'Win rate', 'Expectancy', '95% CI', 'Total R'],
        groups.map((g) => [
          String(g.key),
          String(g.trades),
          fmtPct(g.winRate * 100),
          fmtR(g.expectancyR),
          fmtCi(groupCi(result.trades.filter((t) => pick(t, g.key)), initial)),
          fmtR(g.totalR, 1),
        ]),
        ['l', 'r', 'r', 'r', 'r', 'r'],
      ),
    )
    out.push('')
  }
  groupTable('By year (exit year)', 'Year', m.byYear.map((g) => ({ ...g, key: g.year })), (t, y) => new Date(t.exitTime).getUTCFullYear() === y)
  groupTable('By symbol', 'Symbol', m.bySymbol.map((g) => ({ ...g, key: g.symbol })), (t, s) => t.symbol === s)
  groupTable('By side', 'Side', m.bySide.map((g) => ({ ...g, key: g.side })), (t, s: Side) => t.side === s)

  // Exit reasons
  out.push('### By exit reason')
  out.push('')
  const exits = new Map<ExitReason, Trade[]>()
  for (const t of result.trades) exits.set(t.exitReason, [...(exits.get(t.exitReason) ?? []), t])
  if (exits.size === 0) out.push('_no trades_')
  else {
    out.push(
      table(
        ['Exit', 'Trades', 'Avg R', 'Total R'],
        [...exits.entries()]
          .sort((a, b) => b[1].length - a[1].length)
          .map(([reason, ts]) => {
            const total = ts.reduce((s, t) => s + t.rMultiple, 0)
            return [reason, String(ts.length), fmtR(total / ts.length), fmtR(total, 1)]
          }),
        ['l', 'r', 'r', 'r'],
      ),
    )
  }
  out.push('')

  // Tags (setup variants)
  const tags = new Map<string, Trade[]>()
  for (const t of result.trades) tags.set(t.tag ?? '—', [...(tags.get(t.tag ?? '—') ?? []), t])
  if (tags.size > 1) {
    out.push('### By setup tag')
    out.push('')
    out.push(
      table(
        ['Tag', 'Trades', 'Expectancy', '95% CI', 'Total R'],
        [...tags.entries()]
          .sort((a, b) => b[1].length - a[1].length)
          .map(([tag, ts]) => {
            const total = ts.reduce((s, t) => s + t.rMultiple, 0)
            return [tag, String(ts.length), fmtR(total / ts.length), fmtCi(groupCi(ts, initial)), fmtR(total, 1)]
          }),
        ['l', 'r', 'r', 'r', 'r'],
      ),
    )
    out.push('')
  }

  // --- Blocked signals ----------------------------------------------------------
  out.push('## Blocked signals')
  out.push('')
  if (result.blocked.length === 0) out.push('None.')
  else {
    const counts = new Map<BlockReason, { long: number; short: number }>()
    for (const b of result.blocked) {
      const c = counts.get(b.reason) ?? { long: 0, short: 0 }
      c[b.side] += 1
      counts.set(b.reason, c)
    }
    out.push(
      table(
        ['Reason', 'Long', 'Short', 'Total'],
        [...counts.entries()]
          .sort((a, b) => b[1].long + b[1].short - (a[1].long + a[1].short))
          .map(([reason, c]) => [reason, String(c.long), String(c.short), String(c.long + c.short)]),
        ['l', 'r', 'r', 'r'],
      ),
    )
  }
  out.push('')

  // --- Buy & hold ---------------------------------------------------------------
  out.push('## Buy & hold comparison (BASE-1)')
  out.push('')
  const bhRows = buyAndHoldRows(input)
  out.push(
    table(
      ['Symbol', 'B&H from', 'B&H return', 'B&H max DD', 'B&H CAGR', 'Strategy trades', 'Strategy total R', 'Strategy net (% of equity)'],
      bhRows.map((r) => [
        r.symbol,
        r.bh ? day(r.bh.firstOpenTime) : '–',
        r.bh ? fmtSignedPct(r.bh.returnPct) : '–',
        r.bh ? fmtPct(r.bh.maxDrawdownPct) : '–',
        r.bh ? fmtSignedPct(r.bh.cagrPct) : '–',
        String(r.trades),
        fmtR(r.totalR, 1),
        fmtSignedPct(r.netPct, 2),
      ]),
      ['l', 'l', 'r', 'r', 'r', 'r', 'r', 'r'],
    ),
  )
  out.push('')
  const withBh = bhRows.filter((r) => r.bh !== null)
  if (withBh.length) {
    const avg = withBh.reduce((s, r) => s + (r.bh as BuyAndHold).returnPct, 0) / withBh.length
    const avgDd = withBh.reduce((s, r) => s + (r.bh as BuyAndHold).maxDrawdownPct, 0) / withBh.length
    out.push(
      `Equal-weight buy & hold (average of symbols): ${fmtSignedPct(avg)} with ${fmtPct(avgDd)} average max drawdown, ` +
        `vs the strategy's ${fmtSignedPct(m.returnPct)} with ${fmtPct(m.maxDrawdownPct)} max drawdown at ${cfg.risk.riskPct}% risk per trade ` +
        `and ${fmtPct(m.exposure * 100)} exposure. Buy & hold is gross of costs and fully invested; the strategy return scales with the risk %.`,
    )
    out.push('')
  }

  // --- Caveats ------------------------------------------------------------------
  out.push('## Caveats')
  out.push('')
  const caveats: string[] = []
  caveats.push(
    `**Costs assumed:** ${cfg.costs.takerFeePct}% taker / ${cfg.costs.makerFeePct}% maker per side, ${cfg.costs.slippageBps} bps slippage on market and stop entries, ` +
      `${cfg.costs.stopSlippageBps} bps on stop exits. No funding, borrow or spread model beyond that; shorts are simulated as if borrowable at no cost.`,
  )
  caveats.push(
    '**Intrabar assumption:** OHLC bars only. When a stop and a target both fall inside one bar the stop is assumed hit first; ' +
      'on the fill bar of a stop/limit entry only the stop is checked; gaps through a stop fill at the open. Signals use closed bars and fill from the next bar.',
  )
  caveats.push(
    `**Sizing:** ${cfg.risk.riskPct}% of ${cfg.risk.compounding ? 'current' : 'initial'} equity at risk per trade, capped at ${cfg.risk.maxNotionalPct}% notional; ` +
      'returns are not compounded, so % figures are a fixed-account view. R-multiples are the comparable unit.',
  )
  const zeroSize = result.blocked.filter((b) => b.reason === 'zero-size').length
  if (zeroSize > 0) {
    caveats.push(
      `**Notional cap:** ${zeroSize} signal(s) got no size because open positions already used the ${cfg.risk.maxNotionalPct}% notional cap ` +
        `(median stop ${fmtPct(cost.medianStopPct, 2)} of entry means a ${cfg.risk.riskPct}% risk trade needs about ` +
        `${fmtPct(cost.medianStopPct > 0 ? (cfg.risk.riskPct / cost.medianStopPct) * 100 : 0, 0)} notional); fills shrunk by the cap risk less than ${cfg.risk.riskPct}%, so % figures are not R × ${cfg.risk.riskPct}%.`,
    )
  }
  if (wiped) {
    caveats.push(
      `**Ruin: ${wiped}.** Equity first reached zero then in this fixed-size (non-compounding) simulation; % drawdown and return after that are not meaningful (R metrics are). Lowest simulated equity ${fmtPct(ruin.minEquityPct)} of initial.`,
    )
  } else if (m.maxDrawdownPct >= 100 || m.returnPct <= -100) {
    caveats.push(
      '**Equity went below zero** in this fixed-size (non-compounding) simulation: drawdown and return are % of initial equity, so a real account would have been wiped out long before the end.',
    )
  }
  if (cost.avgFeesR > 0.1) {
    caveats.push(
      `**Cost drag:** fees alone cost ${fmtR(-cost.avgFeesR)} per trade (expectancy before fees ${fmtR(cost.grossExpectancyR)}; slippage is in the fill prices on top). ` +
        'Tight stops make fixed % costs large in R.',
    )
  }
  if (cfg.risk.allowShorts && strategy.sides.includes('short')) {
    caveats.push('**Shorts are traded** (research setting). MEXC spot cannot short: rerun with `--no-shorts` for the spot-realistic result.')
  } else if (!cfg.risk.allowShorts && strategy.sides.includes('short')) {
    caveats.push('**Shorts blocked** (`--no-shorts`): short signals are counted under blocked signals, never filled.')
  }
  if (doc) {
    const interp = Object.entries(doc.paramDocs).filter(([, d]) => d.interpretation)
    if (interp.length) {
      caveats.push(
        `**Our-interpretation parameters** (not the source's numbers): ${interp.map(([k]) => `\`${k}=${String(spec.params[k])}\``).join(', ')}.`,
      )
    }
    for (const note of doc.notes) caveats.push(note)
  }
  if (m.trades < STAGE1_MIN_TRADES) {
    caveats.push(`**Small sample:** ${m.trades} trades, below the ${STAGE1_MIN_TRADES}-trade stage-1 bar; the CI ${ci} is the honest read.`)
  }
  if (input.end > OOS_START) {
    caveats.push(
      input.end > HOLDOUT_START
        ? '**The window reaches into the sealed holdout (from 2025-06-01).** Per BACKTEST-PLAN §3 the holdout is touched once per strategy; log this run in REGISTER.md.'
        : '**The window reaches into the out-of-sample segment (2024-01 → 2025-05).** No tuning on these results.',
    )
  }
  caveats.push('**Survivorship:** the basket is today\'s long-lived majors; delisted coins are absent, which flatters long-only results.')
  caveats.push(`Warm-up bars before ${day(input.start)} feed indicators only; no trade opens before the window start.`)
  for (const c of caveats) out.push(`- ${c}`)
  out.push('')
  return out.join('\n')
}

// ---------------------------------------------------------------------------
// stdout summary
// ---------------------------------------------------------------------------

export function renderSummary(input: RunReportInput, outDir?: string): string {
  const { result, strategy } = input
  const { spec, metrics: m } = result
  const lines: string[] = []
  lines.push(
    `${strategy.id} · ${spec.exchange} ${spec.interval} · ${spec.symbols.length} symbol(s) · ${spec.start} → ${spec.end} · shorts ${spec.config.risk.allowShorts ? 'on' : 'off'}`,
  )
  lines.push(
    `trades ${m.trades} · win ${fmtPct(m.winRate * 100)} · expectancy ${fmtR(m.expectancyR)} ${fmtCi(m.expectancyCI95)} · PF ${fmtNum(m.profitFactorR)} · total ${fmtR(m.totalR, 1)}`,
  )
  const cost = costProfile(result.trades)
  lines.push(
    `before fees ${fmtR(cost.grossExpectancyR)}/trade · fees ${fmtR(-cost.avgFeesR)}/trade · median stop ${fmtPct(cost.medianStopPct, 2)} of entry`,
  )
  const wiped = ruinSentence(
    detectRuin(result.equity, spec.config.risk.initialEquity, spec.config.risk.riskPct),
  )
  lines.push(
    `return ${fmtSignedPct(m.returnPct)} · ${wiped ? `${wiped} (max DD ${fmtNum(m.maxDrawdownR, 1)}R)` : `max DD ${fmtPct(m.maxDrawdownPct)} (${fmtNum(m.maxDrawdownR, 1)}R)`} · Sharpe ${fmtNum(m.sharpe)} · exposure ${fmtPct(m.exposure * 100)}`,
  )
  if (result.blocked.length) {
    const counts = new Map<string, number>()
    for (const b of result.blocked) counts.set(b.reason, (counts.get(b.reason) ?? 0) + 1)
    lines.push(`blocked: ${[...counts.entries()].map(([r, c]) => `${r} ${c}`).join(', ')}`)
  }
  const bh = buyAndHoldRows(input).filter((r) => r.bh !== null)
  if (bh.length === 1) {
    const b = bh[0].bh as BuyAndHold
    lines.push(`buy & hold ${bh[0].symbol}: ${fmtSignedPct(b.returnPct)} (max DD ${fmtPct(b.maxDrawdownPct)}, CAGR ${fmtSignedPct(b.cagrPct)})`)
  } else if (bh.length > 1) {
    const avg = bh.reduce((s, r) => s + (r.bh as BuyAndHold).returnPct, 0) / bh.length
    lines.push(`buy & hold (equal-weight avg of ${bh.length}): ${fmtSignedPct(avg)} · per symbol in report.md`)
  }
  if (input.skipped.length) {
    lines.push(`skipped (no data in window): ${input.skipped.map((s) => `${s.symbol} (${s.reason})`).join('; ')}`)
  }
  const bad = result.dataQuality.filter((r) => !r.ok)
  if (bad.length) lines.push(`WARNING: ${bad.length} series failed the data check (ran with --allow-bad-data)`)
  if (outDir) lines.push(`→ ${outDir}`)
  return lines.join('\n')
}
