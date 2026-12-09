/** Leaderboard report (markdown). */
import { fmtNum } from '../report/markdown.js'
import type { LeaderboardEntry } from './compute.js'

export interface LeaderboardReport {
  generatedAt: string
  window: { start: string; end: string }
  engineNote: string
  top: number
  ranked: LeaderboardEntry[]
  skipped: Array<{ strategyId: string; reason: string }>
  command: string
}

const r = (x: number | null, digits = 2) =>
  x === null || !Number.isFinite(x) ? '—' : `${x >= 0 ? '+' : ''}${x.toFixed(digits)}R`
const pct = (x: number | null) =>
  x === null || !Number.isFinite(x) ? '—' : `${Math.round(x * 100)}%`

function row(e: LeaderboardEntry, rank: number): string {
  const market = e.fairUniverse ? 'top-30 PIT' : 'majors ⚠'
  const coin = e.topSymbol ? `${e.topSymbol.replace(/USDT$/, '')} ${pct(e.topSymbolShare)}` : '—'
  const stage1 = e.stage1 === 'pass' ? '**pass**' : `fail (${e.stage1Failures.length})`
  const v = e.isValidation
  const full =
    v === null
      ? '—'
      : v.verdict.startsWith('PASS')
        ? '**pass**'
        : `**FAIL** (${v.failedGates.map((g) => (g === '1-is' ? 'Stage 1' : g.replace(/^\d+[a-z]?-/, ''))).join(', ')})`
  const oos =
    e.oos === null
      ? v !== null && !v.verdict.startsWith('PASS')
        ? 'not run (IS failed)'
        : e.stage1 === 'pass'
          ? 'not run yet'
          : '—'
      : `${e.oos.verdict.startsWith('PASS') ? '**pass**' : '**FAIL**'} ${r(e.oos.expectancyR)} / ${e.oos.trades}`
  return (
    `| ${rank} | ${e.strategyId} | ${e.interval} | ${market} | ${e.trades} | ${pct(e.winRate)} | ` +
    `${r(e.expectancyR)} | [${r(e.ci95[0])}, ${r(e.ci95[1])}] | ${e.profitFactorR === null ? '∞' : fmtNum(e.profitFactorR)} | ` +
    `${e.positiveWindows}/${e.windows.length} | ${pct(e.top3Share)} | ${coin} | ${r(e.longExpectancyR)} | ${stage1} | ${full} | ${oos} |`
  )
}

const HEADER = [
  '| # | Strategy | TF | Market | Trades | Win | Avg R | 95% CI (score = low end) | PF | Positive half-years | Top-3 trades share | Top coin | Long-side avg | Stage 1 | Full IS validation | OOS 2024-01 → 2025-06 |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
]

export function leaderboardMarkdown(rep: LeaderboardReport): string {
  const top = rep.ranked.slice(0, rep.top)
  const rest = rep.ranked.slice(rep.top)
  const windowLabels = rep.ranked[0]?.windows.map((w) => w.label) ?? []
  const lines: string[] = [
    '# Strategy leaderboard',
    '',
    `Generated ${rep.generatedAt} · in-sample window ${rep.window.start} → ${rep.window.end} (exclusive) · ${rep.engineNote}`,
    '',
    '**How to read it**',
    '',
    '- Every strategy that has a pre-registered spec is re-run with exactly its registered parameters and costs. Nothing is tuned here, and a re-run is not a new trial.',
    '- **Score = the low end of the 95% confidence interval of average R per trade.** That is the worst average the results are still consistent with. A strategy carried by a few lucky trades, or with too few trades to tell, ranks low even if its average looks high.',
    '- **Positive half-years** counts the 6-month periods with net R above zero, out of 10. It answers "was it just a few good months?".',
    '- **Top-3 trades share** is the share of net profit made by the three best trades. Near or above 100% means a lottery.',
    "- **Market:** `top-30 PIT` is the survivorship-free universe (coins as they were each quarter, including later delisted ones). `majors ⚠` is 10 of today's surviving coins. That flatters results: on top-30, edges shrank by 60–70%.",
    '- **Stage 1** is the pre-registered in-sample gate (≥ 200 trades, ≥ +0.10R, PF ≥ 1.25, ≥ 3 of 5 years positive, no coin > 40% of profit). Passing it is necessary, not sufficient: robustness, placebo, out-of-sample and the sealed period come after.',
    '- **Full IS validation** is the latest complete in-sample validation: Stage 1 plus the robustness (neighbourhood, costs ×2, Monte Carlo), placebo and cross-feed gates. Stage 1 can pass while a robustness gate fails, and **a FAIL here is final** (the failed gates are listed). `—` means no in-sample validation was found. It shows the latest run, which may predate the latest engine revision (ENGINE-REVISIONS.md found no verdict changes).',
    '- Ranking uses in-sample results only. The **OOS** column shows the one-time out-of-sample check (2024-01 → 2025-06), run only for strategies that passed Stage 1. **An OOS FAIL means the strategy is dead under the protocol**, however high it ranks in-sample. The sealed period (from 2025-06) is never shown here.',
    '',
    `## Top ${top.length}`,
    '',
    ...HEADER,
    ...top.map((e, i) => row(e, i + 1)),
    '',
    '## Net R per half-year (top list)',
    '',
    `| Strategy | ${windowLabels.join(' | ')} |`,
    `|---|${windowLabels.map(() => '---').join('|')}|`,
    ...top.map(
      (e) =>
        `| ${e.strategyId} | ${e.windows.map((w) => (w.trades === 0 ? '·' : `${w.totalR >= 0 ? '+' : ''}${w.totalR.toFixed(1)}`)).join(' | ')} |`,
    ),
    '',
  ]
  if (rest.length) {
    lines.push(
      '## The rest (ranked)',
      '',
      ...HEADER,
      ...rest.map((e, i) => row(e, rep.top + i + 1)),
      '',
    )
  }
  lines.push('## Why each strategy fails Stage 1', '')
  for (const e of rep.ranked) {
    if (e.stage1 === 'pass') lines.push(`- **${e.strategyId}**: passes Stage 1.`)
    else lines.push(`- **${e.strategyId}**: ${e.stage1Failures.join('; ')}`)
  }
  lines.push('')
  if (rep.skipped.length) {
    lines.push('## Not ranked', '')
    for (const s of rep.skipped) lines.push(`- ${s.strategyId}: ${s.reason}`)
    lines.push('')
  }
  lines.push('---', '', `Command: \`${rep.command}\``, '')
  return lines.join('\n')
}
