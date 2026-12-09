/**
 * Deflated Sharpe Ratio (Bailey & López de Prado, "The Deflated Sharpe Ratio: Correcting for
 * Selection Bias, Backtest Overfitting and Non-Normality", Journal of Portfolio Management 2014).
 *
 *   SR*  = sqrt(V[SR_n]) × ((1 − γ) Φ⁻¹(1 − 1/N) + γ Φ⁻¹(1 − 1/(N e)))      expected max of N trials
 *   DSR  = Φ( (SR̂ − SR*) √(T − 1) / sqrt(1 − γ₃ SR̂ + (γ₄ − 1)/4 × SR̂²) )   = PSR(SR*)
 *
 * SR̂, SR* and V[SR_n] are in the same (non-annualised) units as the return series; γ₃ is the
 * skewness, γ₄ the Pearson kurtosis (normal = 3), T the number of returns, N the trial count and
 * γ the Euler–Mascheroni constant. The paper's numerical example (N = 100, V = 1/2 annualised,
 * T = 1250 daily returns, SR̂ = 2.5 annualised, γ₃ = −3, γ₄ = 10) gives SR* ≈ 0.1132 per day and
 * DSR ≈ 0.9004; the unit test reproduces both.
 */
import type { DeflatedSharpeSummary } from '../types.js'
import { mean, moments, normCdf, normInv, sampleSd } from './stats.js'

const EULER_GAMMA = 0.5772156649015329

/** Expected maximum Sharpe of `trials` independent unskilled trials with Sharpe variance `variance`. */
export function expectedMaxSharpe(trials: number, variance: number): number {
  if (!(trials > 1) || !(variance > 0)) return 0
  const z1 = normInv(1 - 1 / trials)
  const z2 = normInv(1 - 1 / (trials * Math.E))
  return Math.sqrt(variance) * ((1 - EULER_GAMMA) * z1 + EULER_GAMMA * z2)
}

/**
 * Probabilistic Sharpe ratio: P(true SR > benchmark) given an observed SR over `observations`
 * returns with the given skewness and Pearson kurtosis. null when not computable (T < 2 or a
 * non-positive variance term from extreme moments).
 */
export function probabilisticSharpe(
  sharpe: number,
  benchmark: number,
  observations: number,
  skewness: number,
  kurtosis: number,
): number | null {
  if (!(observations >= 2) || !Number.isFinite(sharpe) || !Number.isFinite(benchmark)) return null
  const v = 1 - skewness * sharpe + ((kurtosis - 1) / 4) * sharpe * sharpe
  if (!(v > 0)) return null
  return normCdf(((sharpe - benchmark) * Math.sqrt(observations - 1)) / Math.sqrt(v))
}

export interface DeflatedSharpeInput {
  sharpe: number
  observations: number
  skewness: number
  kurtosis: number
  trials: number
  sharpeVariance: number
}

export function deflatedSharpe(input: DeflatedSharpeInput): {
  benchmarkSharpe: number
  dsr: number | null
} {
  const benchmarkSharpe = expectedMaxSharpe(input.trials, input.sharpeVariance)
  return {
    benchmarkSharpe,
    dsr: probabilisticSharpe(
      input.sharpe,
      benchmarkSharpe,
      input.observations,
      input.skewness,
      input.kurtosis,
    ),
  }
}

/** Non-annualised Sharpe of a return series (mean / sample sd); 0 for fewer than two returns or zero sd. */
export function sharpeOf(returns: readonly number[]): number {
  const sd = sampleSd(returns)
  return sd > 0 ? mean(returns) / sd : 0
}

/**
 * DSR of a strategy's per-trade R series. `trialSharpes` are the per-trade Sharpe ratios of the
 * trials actually run (base + robustness neighbours); their sample variance is V[SR_n]. With fewer
 * than three trial Sharpes the variance falls back to the estimator variance of SR̂ itself,
 * (1 − γ₃ SR̂ + (γ₄ − 1)/4 SR̂²) / (T − 1).
 */
export function deflatedSharpeOfTrades(
  rs: readonly number[],
  trials: number,
  trialSharpes: readonly number[],
): DeflatedSharpeSummary {
  const sharpe = sharpeOf(rs)
  const { skewness, kurtosis } = moments(rs)
  const T = rs.length
  let sharpeVariance: number
  let sharpeVarianceSource: string
  const finiteSharpes = trialSharpes.filter((s) => Number.isFinite(s))
  if (finiteSharpes.length >= 3) {
    const sd = sampleSd(finiteSharpes)
    sharpeVariance = sd * sd
    sharpeVarianceSource = `sample variance of per-trade Sharpe across ${finiteSharpes.length} trials run here (base + robustness neighbours)`
  } else {
    const v = 1 - skewness * sharpe + ((kurtosis - 1) / 4) * sharpe * sharpe
    sharpeVariance = T > 1 && v > 0 ? v / (T - 1) : 0
    sharpeVarianceSource = 'estimator variance of SR (fewer than 3 trial Sharpes available)'
  }
  const { benchmarkSharpe, dsr } = deflatedSharpe({
    sharpe,
    observations: T,
    skewness,
    kurtosis,
    trials,
    sharpeVariance,
  })
  return {
    basis: 'per-trade R',
    sharpe,
    observations: T,
    skewness,
    kurtosis,
    trials,
    sharpeVariance,
    sharpeVarianceSource,
    benchmarkSharpe,
    dsr,
  }
}
