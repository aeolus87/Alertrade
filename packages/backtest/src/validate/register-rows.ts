/**
 * Row builders for REGISTER.md, so every writer (validate, run --unseal, the backfill) fills the
 * columns the same way.
 *
 * Markers in the Notes column (machine-read by the sealed guard, keep them verbatim):
 *  - `UNSEALED` + `paramHash=<8 hex>`: the sealed holdout was opened for these parameters
 *    (validate --stage sealed --unseal, or run --unseal). A second unseal is refused.
 *  - `VIEWED-SEALED` + `paramHash=<8 hex>`: a run that saw the sealed window before the guard
 *    existed. Reported as a warning by the sealed stage, not a refusal.
 */
import { BASKETS } from '../data/presets.js'
import { fmtNum, fmtPct, fmtR } from '../report/markdown.js'
import { ruinSentence } from '../report/ruin.js'
import type { Exchange, Interval, Metrics, RuinInfo } from '../types.js'

export const UNSEALED_MARKER = 'UNSEALED'
export const VIEWED_SEALED_MARKER = 'VIEWED-SEALED'

export interface RunRowInput {
  date: string
  hypothesis: string
  stage: string
  data: string
  trades: number
  expectancyR: number
  profitFactorR: number
  maxDd: string
  verdict: string
  notes: string
}

/** Cells in the Runs table's column order. */
export function runRow(input: RunRowInput): (runId: string) => string[] {
  return (runId) => [
    runId,
    input.date,
    input.hypothesis,
    input.stage,
    input.data,
    String(input.trades),
    fmtR(input.expectancyR),
    fmtNum(input.profitFactorR),
    input.maxDd,
    input.verdict,
    input.notes,
  ]
}

export interface HypothesisRowInput {
  id: string
  registered: string
  specFile: string
  family: string
  hypothesis: string
  passBars: string
  status: string
}

export function hypothesisRow(h: HypothesisRowInput): string[] {
  return [h.id, h.registered, h.specFile, h.family, h.hypothesis, h.passBars, h.status]
}

/** Basket name when the symbols are exactly a known basket, else the symbol list. */
export function universeLabel(symbols: readonly string[]): string {
  const sorted = symbols.slice().sort().join(',')
  for (const [name, basket] of Object.entries(BASKETS)) {
    if (basket.symbols.slice().sort().join(',') === sorted) return name
  }
  return symbols.join(',')
}

export function dataCell(
  exchange: Exchange,
  symbols: readonly string[],
  interval: Interval,
  start: string,
  end: string,
  dataHash: string,
  /** Label instead of the basket / symbol list (a point-in-time universe id). */
  label?: string | null,
): string {
  return `${exchange} ${label ?? universeLabel(symbols)} ${interval} ${start} → ${end} data ${dataHash.slice(0, 12)}`
}

/** 'wiped out 2019-06-03 (1% risk)' or '12.3% / 15.2R'. */
export function maxDdCell(metrics: Metrics, ruin: RuinInfo): string {
  const wiped = ruinSentence(ruin)
  if (wiped)
    return `wiped out ${ruin.date} (${ruin.riskPct}% risk), ${fmtNum(metrics.maxDrawdownR, 1)}R`
  return `${fmtPct(metrics.maxDrawdownPct)} / ${fmtNum(metrics.maxDrawdownR, 1)}R`
}

export function today(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10)
}
