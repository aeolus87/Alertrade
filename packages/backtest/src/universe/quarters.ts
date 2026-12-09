/** Calendar-quarter helpers (UTC): rebalance times are Jan 1, Apr 1, Jul 1 and Oct 1 at 00:00. */

/** Start (ms) of the quarter containing t. */
export function quarterStart(t: number): number {
  const d = new Date(t)
  return Date.UTC(d.getUTCFullYear(), Math.floor(d.getUTCMonth() / 3) * 3, 1)
}

/** Start of the quarter after the one starting at (or containing) t. */
export function nextQuarterStart(t: number): number {
  const d = new Date(quarterStart(t))
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 3, 1)
}

/** Every quarter start q with from <= q <= to (both ms). */
export function quarterStarts(from: number, to: number): number[] {
  const out: number[] = []
  let q = quarterStart(from)
  if (q < from) q = nextQuarterStart(q)
  for (; q <= to; q = nextQuarterStart(q)) out.push(q)
  return out
}

/** '2019-Q1'. */
export function quarterLabel(t: number): string {
  const d = new Date(quarterStart(t))
  return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`
}
