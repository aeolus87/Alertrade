import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'
import { acquireMexcBudget, mexcPathWeight, resetMexcBudget } from './budget.js'

describe('mexc budget', () => {
  beforeEach(() => {
    resetMexcBudget()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('assigns endpoint weights', () => {
    expect(mexcPathWeight('/api/v3/klines?symbol=BTCUSDT')).toBe(1)
    expect(mexcPathWeight('/api/v3/ticker/24hr?symbol=BTCUSDT')).toBe(1)
    expect(mexcPathWeight('/api/v3/ticker/24hr')).toBe(40)
    expect(mexcPathWeight('/api/v3/exchangeInfo')).toBe(10)
  })

  it('delays when window weight would exceed limit', async () => {
    const p1 = acquireMexcBudget(200)
    await vi.runAllTimersAsync()
    await p1

    const p2 = acquireMexcBudget(60)
    let settled = false
    void p2.then(() => {
      settled = true
    })

    await vi.advanceTimersByTimeAsync(100)
    expect(settled).toBe(false)

    await vi.advanceTimersByTimeAsync(WINDOW_MS)
    await p2
    expect(settled).toBe(true)
  })
})

const WINDOW_MS = 10_000
