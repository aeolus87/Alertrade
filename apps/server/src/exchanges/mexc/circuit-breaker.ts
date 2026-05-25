const FAILURE_THRESHOLD = 3
const OPEN_MS = 5 * 60 * 1000
const HALF_OPEN_PROBE_MS = 30 * 1000

type State = 'closed' | 'open' | 'half-open'

let state: State = 'closed'
let consecutiveFailures = 0
let openedAt = 0
let lastFailureAt = 0

function isBlockStatus(status: number): boolean {
  return status === 403 || status === 429
}

export class MexcCircuitOpenError extends Error {
  constructor() {
    super('MEXC circuit open — serving cached data only')
    this.name = 'MexcCircuitOpenError'
  }
}

export function isMexcCircuitOpenError(err: unknown): boolean {
  return err instanceof MexcCircuitOpenError
}

export function mexcCircuitIsOpen(): boolean {
  if (state === 'closed') return false
  if (state === 'open') {
    if (Date.now() - openedAt >= OPEN_MS) {
      state = 'half-open'
      return false
    }
    return true
  }
  return false
}

export function mexcCircuitRecordSuccess(): void {
  consecutiveFailures = 0
  state = 'closed'
}

export function mexcCircuitRecordHttpFailure(status: number): void {
  if (!isBlockStatus(status)) return
  consecutiveFailures++
  lastFailureAt = Date.now()
  if (consecutiveFailures >= FAILURE_THRESHOLD) {
    state = 'open'
    openedAt = Date.now()
  }
}

export function mexcCircuitRecordError(err: unknown): void {
  if (err && typeof err === 'object' && 'status' in err) {
    const status = Number((err as { status: unknown }).status)
    if (Number.isFinite(status)) {
      mexcCircuitRecordHttpFailure(status)
    }
  }
}

export function resetMexcCircuitBreaker(): void {
  state = 'closed'
  consecutiveFailures = 0
  openedAt = 0
  lastFailureAt = 0
}

export function mexcCircuitSnapshot(): {
  state: State
  consecutiveFailures: number
  openedAt: number
} {
  return { state, consecutiveFailures, openedAt }
}
