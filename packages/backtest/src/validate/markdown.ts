/** validation.md: the gate report in words, every number next to its pass bar. */
import { describeSlotRule, resolveSlotRule } from '../engine/slot-order.js'
import { fmtCi, fmtNum, fmtPct, fmtR } from '../report/markdown.js'
import { ruinSentence } from '../report/ruin.js'
import type { GateResult, JsonValue, ValidationReport, ValidationUniverse } from '../types.js'

function table(header: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
  const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')
  return [header, header.map(() => '---'), ...rows]
    .map((r) => `| ${r.map(cell).join(' | ')} |`)
    .join('\n')
}

const STATUS: Record<GateResult['status'], string> = {
  pass: 'PASS',
  fail: '**FAIL**',
  'not-testable': 'not testable',
  info: 'info',
}

function num(v: JsonValue | undefined, digits = 3): string {
  return typeof v === 'number' ? fmtNum(v, digits) : v === null || v === undefined ? '–' : String(v)
}

function headline(g: GateResult): string {
  const m = g.measured
  switch (g.id) {
    case '1-is':
      return `${num(m.trades, 0)} trades · ${fmtR(m.expectancyR as number)} · PF ${num(m.profitFactorR, 2)} · ${num(m.positiveYears, 0)}/5 years + · top symbol ${m.maxSymbolShare === null ? '–' : fmtPct((m.maxSymbolShare as number) * 100)}`
    case 'ruin':
      return m.wipedOut
        ? `wiped out ${String(m.date)}`
        : `min equity ${fmtPct(m.minEquityPct as number)}`
    case '2a-neighbourhood':
      return `${num(m.neighbours, 0)} neighbours · min ratio ${num(m.minRatio, 2)} · ${num(m.below, 0)} below bar`
    case '2b-costs-x2':
      return `${fmtR(m.expectancyR as number)} over ${num(m.trades, 0)} trades`
    case '2c-direction':
      return String(m.edge)
    case '2d-monte-carlo':
      return `p95 DD ${fmtPct(m.p95MaxDrawdownPct as number)} (${num(m.p95MaxDrawdownR, 1)}R) · p95 streak ${num(m.p95LosingStreak, 0)}`
    case '2e-slot-order': {
      if (m.skipped) return `skipped: ${String(m.reason)}`
      const t = m.trades as Record<string, number>
      const e = m.expectancyR as Record<string, number>
      const sh = m.slotBlockedShare as Record<string, number>
      return `${(m.seeds as number[]).length} seeds: trades ${t.min} / ${t.median} / ${t.max} · expectancy ${fmtR(e.min)} / ${fmtR(e.median)} / ${fmtR(e.max)} · slot/notional-blocked ${fmtPct(sh.median * 100)} (min / median / max)`
    }
    case '3-placebo':
      return m.placeboP95 === undefined
        ? '–'
        : `${fmtR(m.strategyExpectancyR as number)} vs p95 ${fmtR(m.placeboP95 as number)} · rank ${num(m.percentileRank, 1)}`
    case '4-oos':
    case 'sealed':
      return `${num(m.trades, 0)} trades · ${fmtR(m.expectancyR as number)} · PF ${num(m.profitFactorR, 2)} · ${m.ratioToIs === null ? '–' : fmtPct((m.ratioToIs as number) * 100)} of IS`
    case '5-cross-feed':
      return (m.feeds as Array<Record<string, JsonValue>>)
        .map(
          (f) =>
            `${String(f.exchange)}: ${f.status === 'tested' ? `${fmtR(f.feedExpectancyR as number)} vs ${fmtR(f.primaryExpectancyR as number)}` : 'not testable'}`,
        )
        .join(' · ')
    case '6-dsr':
      return `DSR ${num(m.dsr, 3)} (N = ${num(m.trials, 0)})`
    default:
      return ''
  }
}

function renderUniverseSection(u: ValidationUniverse, listings: readonly string[]): string[] {
  const out: string[] = ['## Universe', '']
  out.push(
    `**${u.id}** · ${u.file} (sha256 \`${u.fileSha256.slice(0, 16)}\`) · built ${u.builtAt} from stored data \`${u.inputsDataHash.slice(0, 16)}\``,
  )
  out.push('')
  out.push(
    table(
      ['Rule', ''],
      Object.entries(u.rule).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]),
    ),
  )
  out.push('')
  out.push('Excluded from the candidates (bases):')
  out.push('')
  for (const [group, list] of Object.entries(u.exclusions))
    out.push(`- ${group}: ${list.length ? list.join(', ') : '–'}`)
  out.push('')
  out.push(`Gate: ${u.gate}.`)
  out.push('')
  out.push(
    table(
      ['Quarter', 'Eligible', 'Members'],
      u.quarters.map((q) => [q.label, String(q.eligible), String(q.members)]),
    ),
  )
  out.push('')
  out.push(
    `${listings.length} member listings ran (${u.distinctSymbols} distinct tickers; \`SYMBOL#n\` = a later listing of a reused ticker): ${listings.join(', ')}`,
  )
  out.push('')
  if (u.endedInWindow.length) {
    out.push(
      'Listings whose data ends inside the window (delisted or halted > 3 days). The engine stops feeding them; ' +
        'an open position stays open at the last close (holding its slot) and is closed at that close, with exit slippage and fee, when the run ends:',
    )
    out.push('')
    for (const e of u.endedInWindow) out.push(`- ${e.key}: last bar ${e.lastBar}`)
    out.push('')
  }
  return out
}

export function renderValidationMarkdown(r: ValidationReport): string {
  const s = r.spec
  const m = r.metrics
  const out: string[] = []
  const wiped = ruinSentence(r.ruin)
  out.push(`# Validation: ${s.strategyId} — ${s.strategyName} (${r.stage.toUpperCase()})`)
  out.push('')
  out.push(
    `**Verdict: ${r.verdict}**${r.forced ? ' (FORCED)' : ''}${r.unsealed ? ' · sealed holdout opened (one shot)' : ''}`,
  )
  out.push('')
  out.push(
    `${s.exchange} ${s.basket ?? s.symbols.join(',')} · ${s.interval}${s.htfIntervals.length ? ` (+${s.htfIntervals.join(', ')})` : ''} · ` +
      `${s.window.start} → ${s.window.end} (end exclusive) · ${m.trades} trades · expectancy ${fmtR(m.expectancyR)} (95% CI ${fmtCi(m.expectancyCI95)}) · ` +
      `PF ${fmtNum(m.profitFactorR)} · ${wiped ?? `max DD ${fmtPct(m.maxDrawdownPct)} (${fmtNum(m.maxDrawdownR, 1)}R)`}`,
  )
  out.push('')
  if (r.verdictReasons.length) {
    out.push('Failed or blocking gates:')
    out.push('')
    for (const reason of r.verdictReasons) out.push(`- ${reason}`)
    out.push('')
  }
  out.push(
    'This verdict is a step in the protocol (BACKTEST-PLAN §3), not a claim that the strategy makes money.',
  )
  out.push('')

  out.push('## Gates')
  out.push('')
  out.push(
    table(
      ['Gate', 'Status', 'Measured', 'Pass bar'],
      r.gates.map((g) => [`${g.id} ${g.name}`, STATUS[g.status], headline(g), g.threshold]),
    ),
  )
  out.push('')
  for (const g of r.gates) {
    out.push(`### ${g.id} ${g.name}: ${STATUS[g.status]}`)
    out.push('')
    for (const n of g.notes) out.push(`- ${n}`)
    out.push('')
    if (g.id === '1-is') {
      const years = g.measured.years as Array<Record<string, number>>
      out.push(
        table(
          ['Year', 'Trades', 'Total R'],
          years.map((y) => [String(y.year), String(y.trades), fmtR(y.totalR, 1)]),
        ),
      )
      out.push('')
      out.push(
        table(
          ['Symbol', 'Trades', 'Expectancy', 'Total R', 'Share of net R'],
          m.bySymbol.map((b) => [
            b.symbol,
            String(b.trades),
            fmtR(b.expectancyR),
            fmtR(b.totalR, 1),
            m.totalR > 0 ? fmtPct((b.totalR / m.totalR) * 100) : '–',
          ]),
        ),
      )
      out.push('')
    }
    if (g.id === '2e-slot-order') {
      const row = (label: string, r: Record<string, JsonValue>) => [
        label,
        num(r.trades, 0),
        fmtR(r.expectancyR as number),
        r.profitFactorR === null ? '∞' : num(r.profitFactorR, 2),
        `${num(r.maxConcurrent, 0)} + ${num(r.zeroSize, 0)} of ${num(r.signals, 0)}`,
        fmtPct((r.slotBlockedShare as number) * 100),
      ]
      const baseRow = g.measured.base as Record<string, JsonValue>
      const runs = (g.measured.runs ?? []) as Array<Record<string, JsonValue>>
      out.push(
        table(
          ['Run', 'Trades', 'Expectancy', 'PF', 'Blocked: max-concurrent + zero-size', 'Share'],
          [
            row(
              `base (${String(g.measured.baseSlotOrder)}${g.measured.baseSeed === null ? '' : ` seed ${String(g.measured.baseSeed)}`})`,
              baseRow,
            ),
            ...runs.map((r) => row(`random seed ${String(r.seed)}`, r)),
          ],
        ),
      )
      out.push('')
    }
    if (g.id === '2a-neighbourhood') {
      const rows = g.measured.rows as Array<Record<string, JsonValue>>
      const baseExp = g.measured.baseExpectancyR as number
      if (rows.length) {
        out.push(
          table(
            ['Param', 'Base', 'Value', 'Rounding', 'Trades', 'Expectancy', 'vs base'],
            rows.map((row) => [
              String(row.key),
              String(row.base),
              String(row.value),
              row.integer ? 'to int' : '–',
              row.trades === null ? '–' : String(row.trades),
              row.expectancyR === null
                ? `invalid: ${String(row.error)}`
                : fmtR(row.expectancyR as number),
              row.expectancyR === null || baseExp === 0
                ? '–'
                : fmtPct(((row.expectancyR as number) / baseExp) * 100, 0),
            ]),
          ),
        )
        out.push('')
      }
    }
  }

  if (r.placebo) {
    const p = r.placebo
    out.push('## Placebo')
    out.push('')
    out.push(
      `${p.runs} runs, seeds ${p.seeds[0]}–${p.seeds[1]}, ${p.workers || 'in-process (0)'} worker thread(s), ${fmtNum(p.durationMs / 1000, 1)} s (${fmtNum(p.msPerRun, 1)} ms per run, wall).`,
    )
    out.push('')
    out.push('Matching choices:')
    out.push('')
    for (const c of p.match.choices) out.push(`- ${c}`)
    out.push('')
    const row = (name: string, d: typeof p.expectancyR, f: (v: number) => string) => [
      name,
      f(d.mean),
      f(d.sd),
      f(d.min),
      f(d.p5),
      f(d.p50),
      f(d.p95),
      f(d.max),
    ]
    out.push(
      table(
        ['Placebo distribution', 'Mean', 'SD', 'Min', 'p5', 'p50', 'p95', 'Max'],
        [
          row('Expectancy (R)', p.expectancyR, (v) => fmtR(v)),
          row('Trades', p.trades, (v) => fmtNum(v, 0)),
          row('Median bars held', p.medianBarsHeld, (v) => fmtNum(v, 1)),
          row('Long share', p.longShare, (v) => fmtNum(v, 3)),
        ],
      ),
    )
    out.push('')
    out.push(
      `Strategy expectancy ${fmtR(p.strategyExpectancyR)} sits at percentile rank ${fmtNum(p.percentileRank, 1)} of the placebo distribution; ` +
        `${fmtPct(p.withinTradeTolerance * 100)} of placebo runs have a trade count within ±10% of the strategy's ${p.match.targetTrades}.`,
    )
    out.push('')
    out.push(
      `Calibration steps: ${p.calibration.map((c) => `p=${c.probability.toPrecision(4)} → ${fmtNum(c.meanTrades, 1)} trades`).join('; ')}.`,
    )
    out.push('')
  }

  if (r.monteCarlo) {
    const mc = r.monteCarlo
    out.push('## Monte Carlo reshuffle')
    out.push('')
    out.push(
      `${mc.runs} reshuffles of ${mc.trades} trades (seed ${mc.seed}); drawdown in % of initial equity on the fixed-size account at ${s.config.risk.riskPct}% risk/trade.`,
    )
    out.push('')
    const q = (name: string, v: typeof mc.maxDrawdownPct, f: (x: number) => string) => [
      name,
      f(v.observed),
      f(v.p50),
      f(v.p95),
      f(v.p99),
      f(v.max),
    ]
    out.push(
      table(
        ['Metric', 'Original order', 'p50', 'p95', 'p99', 'Max'],
        [
          q('Max drawdown %', mc.maxDrawdownPct, (x) => fmtPct(x)),
          q('Max drawdown R', mc.maxDrawdownR, (x) => fmtNum(x, 1)),
          q('Longest losing streak', mc.longestLosingStreak, (x) => fmtNum(x, 0)),
        ],
      ),
    )
    out.push('')
    out.push(
      `Pass bar: p95 max drawdown < ${mc.thresholdPct}%. Equity reached zero in ${fmtPct(mc.ruinShare * 100)} of reshuffles.`,
    )
    out.push('')
  }

  if (r.dsr) {
    const d = r.dsr
    out.push('## Deflated Sharpe ratio (informational)')
    out.push('')
    out.push(
      `Bailey & López de Prado (2014) on per-trade R: SR̂ = ${fmtNum(d.sharpe, 4)} per trade over T = ${d.observations}, skewness ${fmtNum(d.skewness)}, ` +
        `kurtosis ${fmtNum(d.kurtosis)}; N = ${d.trials} trials (REGISTER rows ${r.trialCount.registerRows} + neighbours ${r.trialCount.neighbours} + this run), ` +
        `V[SR] = ${d.sharpeVariance.toExponential(3)} (${d.sharpeVarianceSource}); SR* = ${fmtNum(d.benchmarkSharpe, 4)}; ` +
        `**DSR = ${d.dsr === null ? 'not computable' : fmtNum(d.dsr, 3)}**. Gated at the portfolio stage, not here.`,
    )
    out.push('')
  }

  out.push('## Spec')
  out.push('')
  out.push(
    table(
      ['', ''],
      [
        [
          'Strategy',
          `${s.strategyId} (${s.family ?? '–'}) ${s.source ? `docs/research/${s.source}` : ''}`,
        ],
        [
          'Stage / window',
          `${r.stage} · ${s.window.start} → ${s.window.end} (earlier bars: indicator warm-up only)`,
        ],
        [
          'Universe',
          s.universe
            ? `${s.exchange} · point-in-time universe ${s.universe.id} (${s.symbols.length} member listings; see Universe below)`
            : `${s.exchange} · ${s.symbols.join(', ')}`,
        ],
        [
          'Params',
          Object.entries(s.params)
            .map(([k, v]) => `${k}=${String(v)}${k in s.overrides ? '*' : ''}`)
            .join(', '),
        ],
        ['paramHash / configHash', `${s.paramHash} / ${s.configHash}`],
        [
          'Costs / risk',
          `taker ${s.config.costs.takerFeePct}% · maker ${s.config.costs.makerFeePct}% · slip ${s.config.costs.slippageBps} bps · stop slip ${s.config.costs.stopSlippageBps} bps · ` +
            `${s.config.risk.riskPct}% risk of ${s.config.risk.compounding ? 'current' : 'initial'} equity · max ${s.config.risk.maxConcurrentPositions} open · ` +
            `${s.config.risk.maxLossesPerDay} losses/day · cooldown ${s.config.risk.cooldownBarsAfterLoss} · shorts ${s.config.risk.allowShorts ? 'on' : 'off'} · ` +
            `slot order ${describeSlotRule(resolveSlotRule(s.config.risk))}`,
        ],
        [
          'Pre-registration',
          s.preRegistration.found
            ? `${s.preRegistration.specPath}: ${s.preRegistration.matches ? 'matches' : `differs (${s.preRegistration.differences.join('; ')})`}`
            : `none (${s.preRegistration.differences.join('; ')})`,
        ],
        ['Command', r.command ? `\`${r.command}\`` : '–'],
        ['REGISTER run', r.registerRunId ?? '–'],
      ],
    ),
  )
  out.push('')
  if (s.universe) out.push(...renderUniverseSection(s.universe, s.symbols))
  out.push('## Data')
  out.push('')
  out.push(
    table(
      ['Run', 'Data hash'],
      Object.entries(r.dataHashes).map(([k, v]) => [k, `\`${v}\``]),
    ),
  )
  out.push('')
  if (r.skipped.length) {
    out.push('Skipped symbols:')
    out.push('')
    for (const sk of r.skipped) out.push(`- ${sk.exchange} ${sk.symbol}: ${sk.reason}`)
    out.push('')
  }
  out.push('## Timings')
  out.push('')
  out.push(
    table(
      ['Phase', 'Seconds'],
      Object.entries(r.timings).map(([k, v]) => [k, fmtNum(v / 1000, 2)]),
    ),
  )
  out.push('')
  if (r.notes.length) {
    out.push('## Notes')
    out.push('')
    for (const n of r.notes) out.push(`- ${n}`)
    out.push('')
  }
  return out.join('\n')
}
