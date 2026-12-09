/**
 * Small statistics helpers for the validation gates: quantiles, percentile ranks, moments and the
 * standard normal CDF / inverse. Pure functions, no NaN leaks: empty inputs give 0 unless noted.
 */
import type { DistributionSummary } from '../types.js'

export function mean(xs: readonly number[]): number {
  if (xs.length === 0) return 0
  let sum = 0
  for (const x of xs) sum += x
  return sum / xs.length
}

/** Sample standard deviation (n − 1); 0 for fewer than two values. */
export function sampleSd(xs: readonly number[]): number {
  const n = xs.length
  if (n < 2) return 0
  const m = mean(xs)
  let ss = 0
  for (const x of xs) ss += (x - m) * (x - m)
  return Math.sqrt(ss / (n - 1))
}

/** Linear-interpolation quantile (R type 7) of an ASCENDING array; 0 when empty. */
export function quantileSorted(sorted: ArrayLike<number>, p: number): number {
  const n = sorted.length
  if (n === 0) return 0
  if (p <= 0) return sorted[0]
  if (p >= 1) return sorted[n - 1]
  const h = (n - 1) * p
  const lo = Math.floor(h)
  const hi = Math.ceil(h)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (h - lo)
}

export function quantile(xs: readonly number[], p: number): number {
  return quantileSorted(
    xs.slice().sort((a, b) => a - b),
    p,
  )
}

export function median(xs: readonly number[]): number {
  return quantile(xs, 0.5)
}

/**
 * Percentile rank of `value` among `samples`: % of samples strictly below it, ties counting half.
 * 0..100; 0 when there are no samples.
 */
export function percentileRank(value: number, samples: readonly number[]): number {
  if (samples.length === 0) return 0
  let below = 0
  let ties = 0
  for (const s of samples) {
    if (s < value) below += 1
    else if (s === value) ties += 1
  }
  return ((below + ties / 2) / samples.length) * 100
}

export function summarize(xs: readonly number[]): DistributionSummary {
  const sorted = xs.slice().sort((a, b) => a - b)
  return {
    n: sorted.length,
    mean: mean(sorted),
    sd: sampleSd(sorted),
    min: sorted.length ? sorted[0] : 0,
    p5: quantileSorted(sorted, 0.05),
    p50: quantileSorted(sorted, 0.5),
    p95: quantileSorted(sorted, 0.95),
    max: sorted.length ? sorted[sorted.length - 1] : 0,
  }
}

/**
 * Population skewness and Pearson kurtosis (normal = 3) from central moments, as in Bailey &
 * López de Prado. Zero variance gives skewness 0 and kurtosis 3.
 */
export function moments(xs: readonly number[]): {
  mean: number
  skewness: number
  kurtosis: number
} {
  const n = xs.length
  const m = mean(xs)
  if (n === 0) return { mean: 0, skewness: 0, kurtosis: 3 }
  let m2 = 0
  let m3 = 0
  let m4 = 0
  for (const x of xs) {
    const d = x - m
    const d2 = d * d
    m2 += d2
    m3 += d2 * d
    m4 += d2 * d2
  }
  m2 /= n
  m3 /= n
  m4 /= n
  if (m2 <= 0) return { mean: m, skewness: 0, kurtosis: 3 }
  return { mean: m, skewness: m3 / m2 ** 1.5, kurtosis: m4 / (m2 * m2) }
}

/** Complementary error function (Numerical Recipes erfcc, fractional error < 1.2e-7). */
function erfc(x: number): number {
  const z = Math.abs(x)
  const t = 1 / (1 + 0.5 * z)
  const r =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    )
  return x >= 0 ? r : 2 - r
}

/** Standard normal CDF Φ(x). */
export function normCdf(x: number): number {
  if (x === Number.POSITIVE_INFINITY) return 1
  if (x === Number.NEGATIVE_INFINITY) return 0
  return 0.5 * erfc(-x / Math.SQRT2)
}

/**
 * Inverse standard normal CDF Φ⁻¹(p) (Acklam's rational approximation, relative error < 1.2e-9).
 * ±Infinity at p = 0 / 1; NaN outside [0, 1].
 */
export function normInv(p: number): number {
  if (!(p >= 0 && p <= 1)) return Number.NaN
  if (p === 0) return Number.NEGATIVE_INFINITY
  if (p === 1) return Number.POSITIVE_INFINITY
  const a = [
    -39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716,
    2.506628277459239,
  ]
  const b = [
    -54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972,
    -13.28068155288572,
  ]
  const c = [
    -0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734,
    4.374664141464968, 2.938163982698783,
  ]
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416]
  const low = 0.02425
  if (p < low) {
    const q = Math.sqrt(-2 * Math.log(p))
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    )
  }
  if (p <= 1 - low) {
    const q = p - 0.5
    const r = q * q
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    )
  }
  const q = Math.sqrt(-2 * Math.log(1 - p))
  return (
    -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  )
}
