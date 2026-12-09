/**
 * Does a strategy add anything on top of a benchmark? OLS of the strategy's daily returns on the
 * benchmark's: y = α + β·x + ε. α is the part of the return the benchmark does not explain.
 *
 * Standard errors are Newey–West (Bartlett kernel), because daily returns of trend strategies are
 * autocorrelated and plain OLS errors would overstate the t-statistic. Default lag:
 * floor(4·(n/100)^(2/9)).
 */
import { DAYS_PER_YEAR } from './stats.js'

export interface AlphaBeta {
  n: number
  lags: number
  beta: number
  /** Daily α × 365, in % (on the y series' basis). */
  alphaAnnualPct: number
  /** α / its Newey–West standard error. */
  alphaT: number
  correlation: number
}

export function neweyWestLags(n: number): number {
  return Math.max(0, Math.floor(4 * Math.pow(n / 100, 2 / 9)))
}

export function alphaBeta(
  y: readonly number[],
  x: readonly number[],
  lags = neweyWestLags(y.length),
): AlphaBeta {
  const n = y.length
  if (x.length !== n) throw new Error(`alphaBeta: series lengths differ (${n} vs ${x.length})`)
  if (n < 3) return { n, lags, beta: 0, alphaAnnualPct: 0, alphaT: 0, correlation: 0 }
  let sx = 0
  let sy = 0
  for (let i = 0; i < n; i++) {
    sx += x[i]
    sy += y[i]
  }
  const mx = sx / n
  const my = sy / n
  let sxx = 0
  let syy = 0
  let sxy = 0
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx
    const dy = y[i] - my
    sxx += dx * dx
    syy += dy * dy
    sxy += dx * dy
  }
  const beta = sxx > 0 ? sxy / sxx : 0
  const alpha = my - beta * mx
  const correlation = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0

  // Newey–West covariance of (α, β): (X'X)⁻¹ S (X'X)⁻¹ with X = [1, x].
  const e = new Float64Array(n)
  for (let i = 0; i < n; i++) e[i] = y[i] - alpha - beta * x[i]
  let s00 = 0
  let s01 = 0
  let s11 = 0
  for (let i = 0; i < n; i++) {
    const g = e[i] * e[i]
    s00 += g
    s01 += g * x[i]
    s11 += g * x[i] * x[i]
  }
  for (let l = 1; l <= Math.min(lags, n - 1); l++) {
    const w = 1 - l / (lags + 1)
    let c00 = 0
    let c01 = 0
    let c11 = 0
    for (let i = l; i < n; i++) {
      const g = e[i] * e[i - l]
      c00 += g
      c01 += g * (x[i] + x[i - l])
      c11 += g * x[i] * x[i - l]
    }
    s00 += 2 * w * c00
    s01 += w * c01
    s11 += 2 * w * c11
  }
  const a = n
  const b = sx
  let c = 0
  for (let i = 0; i < n; i++) c += x[i] * x[i]
  const det = a * c - b * b
  if (!(det > 0))
    return { n, lags, beta, alphaAnnualPct: alpha * DAYS_PER_YEAR * 100, alphaT: 0, correlation }
  // (X'X)⁻¹ = [[c, −b], [−b, a]] / det; we need element (0,0) of inv·S·inv.
  const i00 = c / det
  const i01 = -b / det
  const varAlpha = i00 * i00 * s00 + 2 * i00 * i01 * s01 + i01 * i01 * s11
  const se = varAlpha > 0 ? Math.sqrt(varAlpha) : 0
  return {
    n,
    lags,
    beta,
    alphaAnnualPct: alpha * DAYS_PER_YEAR * 100,
    alphaT: se > 0 ? alpha / se : 0,
    correlation,
  }
}
