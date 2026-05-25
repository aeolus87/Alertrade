const WINDOW_MS = 10_000
const MAX_WEIGHT = 250

const ledger: { at: number; weight: number }[] = []

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function pruneLedger(now: number): void {
  const cutoff = now - WINDOW_MS
  while (ledger.length > 0 && ledger[0]!.at <= cutoff) {
    ledger.shift()
  }
}

function currentWeight(now: number): number {
  pruneLedger(now)
  return ledger.reduce((sum, entry) => sum + entry.weight, 0)
}

export function mexcPathWeight(path: string): number {
  if (path.includes('/exchangeInfo')) return 10
  if (path.endsWith('/ticker/24hr') && !path.includes('symbol=')) return 40
  return 1
}

export async function acquireMexcBudget(weight: number): Promise<void> {
  for (;;) {
    const now = Date.now()
    const used = currentWeight(now)
    if (used + weight <= MAX_WEIGHT) {
      ledger.push({ at: now, weight })
      return
    }
    const oldest = ledger[0]
    const waitMs = oldest ? Math.max(25, oldest.at + WINDOW_MS - now + 1) : WINDOW_MS
    await sleep(Math.min(waitMs, 500))
  }
}

export function resetMexcBudget(): void {
  ledger.length = 0
}
