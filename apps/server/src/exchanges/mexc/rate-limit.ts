const MAX_CONCURRENT = 3
const MIN_INTERVAL_MS = 150

let inflight = 0
let lastRequestAt = 0
const waiters: Array<() => void> = []

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function acquire(): Promise<void> {
  while (inflight >= MAX_CONCURRENT) {
    await new Promise<void>((resolve) => waiters.push(resolve))
  }
  const gap = MIN_INTERVAL_MS - (Date.now() - lastRequestAt)
  if (gap > 0) {
    await sleep(gap)
  }
  lastRequestAt = Date.now()
  inflight++
}

function release(): void {
  inflight--
  waiters.shift()?.()
}

export async function withMexcRateLimit<T>(fn: () => Promise<T>): Promise<T> {
  await acquire()
  try {
    return await fn()
  } finally {
    release()
  }
}

export function resetMexcRateLimit(): void {
  inflight = 0
  lastRequestAt = 0
  waiters.length = 0
}

export { resetMexcBudget } from './budget.js'
