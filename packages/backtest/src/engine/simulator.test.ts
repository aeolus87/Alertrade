/**
 * Golden scenarios. Costs (TEST_COSTS): taker 0.1%, maker 0.05%, slippage 10 bps, stop slippage
 * 20 bps. Equity 10,000, risk 1% => risk$ = 100, so R = netPnl / 100 whenever qty isn't capped.
 * Bars are 1h starting 2024-01-01T00:00Z (T0); bar i closes at T0 + (i+1)h.
 */
import { describe, expect, it } from 'vitest'
import type { Candle, Trade } from '../types.js'
import { H, T0, at, candles, drive, scripted, testConfig } from './test-helpers.js'
import { Simulator } from './simulator.js'

const SYM = 'TESTUSDT'
const FLAT: [number, number, number, number] = [100, 100, 100, 100]

function onlyTrade(sim: Simulator): Trade {
  expect(sim.trades).toHaveLength(1)
  return sim.trades[0]
}

function expectTrade(t: Trade, expected: Partial<Record<keyof Trade, number | string>>): void {
  for (const [key, value] of Object.entries(expected)) {
    const actual = t[key as keyof Trade]
    if (typeof value === 'number') expect(actual, key).toBeCloseTo(value, 9)
    else expect(actual, key).toBe(value)
  }
}

describe('market entries', () => {
  it('fills at the next open with adverse slippage and pays taker fees both sides', () => {
    const bars = candles([FLAT, [100, 101, 99, 100.5], [100, 100, 95, 96]])
    const strategy = scripted({ signal: at({ 0: { side: 'long', entry: 'market', stop: 95.1 } }) })
    const sim = drive(strategy, bars, testConfig())
    // entry  = 100 × (1 + 0.001)          = 100.1
    // risk/u = 100.1 − 95.1               = 5      -> qty = 100 / 5 = 20
    // entry fee = 20 × 100.1 × 0.1%       = 2.002
    // bar 2 low 95 <= 95.1 -> exit = 95.1 × (1 − 0.002) = 94.9098
    // exit fee  = 20 × 94.9098 × 0.1%     = 1.898196
    // gross = (94.9098 − 100.1) × 20      = −103.804
    // net   = −103.804 − 2.002 − 1.898196 = −107.704196 -> R = −1.07704196
    // MAE: worst price 95.1 -> (100.1 − 95.1) / 5 = 1;  MFE: best 101 -> 0.9 / 5 = 0.18
    expectTrade(onlyTrade(sim), {
      symbol: SYM,
      side: 'long',
      signalTime: T0 + H,
      entryTime: T0 + H,
      entryPrice: 100.1,
      qty: 20,
      riskPerUnit: 5,
      initialStop: 95.1,
      exitTime: T0 + 2 * H,
      exitPrice: 94.9098,
      exitReason: 'stop',
      grossPnl: -103.804,
      fees: 3.900196,
      netPnl: -107.704196,
      rMultiple: -1.07704196,
      barsHeld: 1,
      maeR: 1,
      mfeR: 0.18,
    })
    // Equity: bar 1 close marks (100.5 − 100.1) × 20 − 2.002 = 5.998 ; bar 2 = realized.
    const eq = sim.equity.map((p) => p.equity)
    expect(eq[0]).toBeCloseTo(10_000, 9)
    expect(eq[1]).toBeCloseTo(10_005.998, 9)
    expect(eq[2]).toBeCloseTo(9_892.295804, 9)
    expect(sim.realizedEquity).toBeCloseTo(9_892.295804, 9)
  })

  it('mirrors correctly for shorts (stop exit and target exit)', () => {
    const short = { side: 'short', entry: 'market', stop: 104.9 } as const
    // entry = 100 × (1 − 0.001) = 99.9; risk/u = 104.9 − 99.9 = 5 -> qty 20
    // entry fee = 20 × 99.9 × 0.1% = 1.998
    const stopped = drive(
      scripted({ signal: at({ 0: short }) }),
      candles([FLAT, [100, 101, 99, 100], [100, 105, 99, 104]]),
      testConfig(),
    )
    // high 105 >= 104.9 -> exit = 104.9 × 1.002 = 105.1098; exit fee = 20 × 105.1098 × 0.1% = 2.102196
    // gross = (99.9 − 105.1098) × 20 = −104.196; net = −104.196 − 1.998 − 2.102196 = −108.296196
    expectTrade(onlyTrade(stopped), {
      entryPrice: 99.9,
      qty: 20,
      exitPrice: 105.1098,
      exitReason: 'stop',
      grossPnl: -104.196,
      netPnl: -108.296196,
      rMultiple: -1.08296196,
    })

    const won = drive(
      scripted({ signal: at({ 0: { ...short, target: 90 } }) }),
      candles([FLAT, [100, 101, 99, 100], [99, 99.5, 89, 90]]),
      testConfig(),
    )
    // low 89 <= 90 (stop 104.9 untouched) -> exit 90, maker fee = 20 × 90 × 0.05% = 0.9
    // gross = (99.9 − 90) × 20 = 198; net = 198 − 1.998 − 0.9 = 195.102
    expectTrade(onlyTrade(won), {
      exitPrice: 90,
      exitReason: 'target',
      netPnl: 195.102,
      rMultiple: 1.95102,
    })
  })

  it('a market entry whose open gaps through the stop is cancelled as invalid-stop', () => {
    const strategy = scripted({ signal: at({ 0: { side: 'long', entry: 'market', stop: 98 } }) })
    // fill = 97 × 1.001 = 97.097 <= stop 98 -> cancelled, no position
    const sim = drive(strategy, candles([FLAT, [97, 98, 96, 97.5]]), testConfig())
    expect(sim.trades).toHaveLength(0)
    expect(sim.blocked).toEqual([
      { time: T0 + H, symbol: SYM, side: 'long', reason: 'invalid-stop' },
    ])
  })
})

describe('protective exits', () => {
  const entry = { side: 'long', entry: 'market', stop: 95.1, target: 110 } as const

  it('target exit pays the maker fee and no slippage', () => {
    const sim = drive(
      scripted({ signal: at({ 0: entry }) }),
      candles([FLAT, [100, 103, 99.5, 102], [102, 111, 101, 108]]),
      testConfig(),
    )
    // exit = 110; maker fee = 20 × 110 × 0.05% = 1.1
    // gross = (110 − 100.1) × 20 = 198; net = 198 − 2.002 − 1.1 = 194.898
    // MFE: 110 -> 9.9 / 5 = 1.98; MAE: worst 99.5 (bar 1 low) -> 0.6 / 5 = 0.12
    expectTrade(onlyTrade(sim), {
      exitPrice: 110,
      exitReason: 'target',
      grossPnl: 198,
      fees: 3.102,
      netPnl: 194.898,
      rMultiple: 1.94898,
      mfeR: 1.98,
      maeR: 0.12,
    })
  })

  it('stop and target inside the same bar -> stop (pessimistic)', () => {
    const sim = drive(
      scripted({ signal: at({ 0: entry }) }),
      candles([FLAT, [100, 103, 99.5, 102], [100, 111, 95, 105]]),
      testConfig(),
    )
    // same numbers as the plain stop exit: exit 94.9098, net −107.704196
    expectTrade(onlyTrade(sim), { exitPrice: 94.9098, exitReason: 'stop', netPnl: -107.704196 })
  })

  it('an open gapping through the stop exits at the open minus stop slippage', () => {
    const sim = drive(
      scripted({ signal: at({ 0: entry }) }),
      candles([FLAT, [100, 103, 99.5, 102], [94, 96, 93, 95]]),
      testConfig(),
    )
    // exit = 94 × 0.998 = 93.812; exit fee = 20 × 93.812 × 0.1% = 1.87624
    // gross = (93.812 − 100.1) × 20 = −125.76; net = −125.76 − 2.002 − 1.87624 = −129.63824
    // MAE: worst 94 -> 6.1 / 5 = 1.22
    expectTrade(onlyTrade(sim), {
      exitPrice: 93.812,
      exitReason: 'stop',
      netPnl: -129.63824,
      rMultiple: -1.2963824,
      maeR: 1.22,
    })
  })

  it('an open gapping through the target exits at the open (maker)', () => {
    const sim = drive(
      scripted({ signal: at({ 0: entry }) }),
      candles([FLAT, [100, 103, 99.5, 102], [112, 113, 111, 112]]),
      testConfig(),
    )
    // exit 112; fee = 20 × 112 × 0.05% = 1.12; gross = 11.9 × 20 = 238; net = 238 − 2.002 − 1.12 = 234.878
    expectTrade(onlyTrade(sim), { exitPrice: 112, exitReason: 'target', netPnl: 234.878 })
  })
})

describe('stop and limit entries', () => {
  it('stop entry triggers on the high, cannot take the target on the fill bar, then targets', () => {
    const signal = {
      side: 'long',
      entry: 'stop',
      price: 102,
      stop: 98.102,
      target: 110,
      expiryBars: 2,
    } as const
    const pendingAfter: number[] = []
    const sim = drive(
      scripted({ signal: at({ 0: signal }) }),
      candles([
        FLAT,
        [100.5, 101.5, 100, 101], // high 101.5 < 102: not triggered
        [101, 111, 100.5, 108], // triggered; high 111 passes the target but it can't be awarded here
        [108, 110.5, 107, 110], // target
      ]),
      testConfig(),
      (s) => pendingAfter.push(s.pendingOrders.length),
    )
    expect(pendingAfter).toEqual([1, 1, 0, 0])
    // fill = max(102, open 101) × 1.001 = 102.102; risk/u = 102.102 − 98.102 = 4 -> qty 25
    // entry fee (taker) = 25 × 102.102 × 0.1% = 2.55255; exit fee (maker) = 25 × 110 × 0.05% = 1.375
    // gross = (110 − 102.102) × 25 = 197.45; net = 197.45 − 2.55255 − 1.375 = 193.52245
    expectTrade(onlyTrade(sim), {
      entryTime: T0 + 2 * H,
      entryPrice: 102.102,
      qty: 25,
      exitTime: T0 + 3 * H,
      exitPrice: 110,
      exitReason: 'target',
      netPnl: 193.52245,
      rMultiple: 1.9352245,
      barsHeld: 1,
    })
  })

  it('stop entry gapped through fills at the open (+ slippage)', () => {
    const sim = drive(
      scripted({ signal: at({ 0: { side: 'long', entry: 'stop', price: 102, stop: 98.102 } }) }),
      candles([FLAT, [103, 104, 102.5, 103.5]]),
      testConfig(),
    )
    // fill = max(102, 103) × 1.001 = 103.103; risk/u = 5.001 -> qty = 100 / 5.001
    // finish(): exit at last close 103.5 × (1 − 0.001) = 103.3965, reason 'end'
    expectTrade(onlyTrade(sim), {
      entryPrice: 103.103,
      qty: 100 / 5.001,
      riskPerUnit: 5.001,
      exitPrice: 103.3965,
      exitReason: 'end',
      exitTime: T0 + 2 * H,
    })
  })

  it('stop entry: the stop is checked on the fill bar', () => {
    const sim = drive(
      scripted({ signal: at({ 0: { side: 'long', entry: 'stop', price: 102, stop: 98.102 } }) }),
      candles([FLAT, [100, 102.5, 98, 99]]),
      testConfig(),
    )
    // fill 102.102 (qty 25); low 98 <= 98.102 -> exit 98.102 × 0.998 = 97.905796, barsHeld 0
    expectTrade(onlyTrade(sim), { exitPrice: 97.905796, exitReason: 'stop', barsHeld: 0 })
  })

  it('limit entry fills at the limit with no slippage and maker fees', () => {
    const sim = drive(
      scripted({
        signal: at({ 0: { side: 'long', entry: 'limit', price: 99, stop: 97, target: 105 } }),
      }),
      candles([FLAT, [99.8, 100.2, 98.5, 99.5], [99.5, 105.5, 99, 105]]),
      testConfig(),
    )
    // fill = min(99, 99.8) = 99; risk/u = 2 -> qty 50; entry fee = 50 × 99 × 0.05% = 2.475
    // exit 105 (maker) fee = 50 × 105 × 0.05% = 2.625; gross = 6 × 50 = 300; net = 300 − 5.1 = 294.9
    expectTrade(onlyTrade(sim), {
      entryPrice: 99,
      qty: 50,
      exitPrice: 105,
      exitReason: 'target',
      fees: 5.1,
      netPnl: 294.9,
      rMultiple: 2.949,
    })
  })

  it('short limit gapped through fills at the (better) open', () => {
    const sim = drive(
      scripted({ signal: at({ 0: { side: 'short', entry: 'limit', price: 101, stop: 103 } }) }),
      candles([FLAT, [101.5, 102, 100.8, 101.2]]),
      testConfig(),
    )
    // fill = max(101, 101.5) = 101.5; risk/u = 103 − 101.5 = 1.5 -> qty = 100 / 1.5
    expectTrade(onlyTrade(sim), { entryPrice: 101.5, qty: 100 / 1.5, riskPerUnit: 1.5 })
  })

  it('expires unfilled orders after expiryBars (default 1) and records them', () => {
    const barsLeft: number[][] = []
    const sim = drive(
      scripted({
        signal: at({
          0: { side: 'long', entry: 'stop', price: 105, stop: 99, expiryBars: 2, tag: 'a' },
          2: { side: 'long', entry: 'stop', price: 106, stop: 100, tag: 'b' },
        }),
      }),
      candles([FLAT, [100, 104, 99.5, 101], [101, 104.5, 100, 102], [102, 103, 101, 102]]),
      testConfig(),
      (s) => barsLeft.push(s.pendingOrders.map((o) => o.barsLeft)),
    )
    // order a: live on bars 1 and 2, expires at bar 2; flat again, so bar 2's close signals order b,
    // which lives for bar 3 only.
    expect(barsLeft).toEqual([[2], [1], [1], []])
    expect(sim.trades).toHaveLength(0)
    expect(sim.blocked).toEqual([
      { time: T0 + H, symbol: SYM, side: 'long', reason: 'order-expired', tag: 'a' },
      { time: T0 + 3 * H, symbol: SYM, side: 'long', reason: 'order-expired', tag: 'b' },
    ])
  })

  it('cancels a fill that lands beyond the stop, and rejects wrong-side stops at signal time', () => {
    const sim = drive(
      scripted({
        signal: at({
          0: { side: 'long', entry: 'limit', price: 99, stop: 97 },
          1: { side: 'long', entry: 'market', stop: 101 }, // close 96: stop above -> invalid
          2: { side: 'short', entry: 'stop', price: 95, stop: 94 }, // short stop below price -> invalid
        }),
      }),
      // bar 1 opens at 96: limit fill = min(99, 96) = 96 <= stop 97 -> cancelled
      candles([FLAT, [96, 96.5, 95, 96], [96, 96, 96, 96]]),
      testConfig(),
    )
    expect(sim.trades).toHaveLength(0)
    expect(sim.blocked.map((b) => [b.time, b.reason])).toEqual([
      [T0 + H, 'invalid-stop'],
      [T0 + 2 * H, 'invalid-stop'],
      [T0 + 3 * H, 'invalid-stop'],
    ])
  })

  it('rejects a target on the wrong side (at signal time and at the fill) as invalid-stop', () => {
    const sim = drive(
      scripted({
        signal: at({
          0: { side: 'long', entry: 'market', stop: 95, target: 99 }, // close 100: target below -> invalid
          1: { side: 'short', entry: 'limit', price: 100, stop: 102, target: 101 }, // above price -> invalid
          2: { side: 'long', entry: 'stop', price: 102, stop: 98, target: 103 }, // valid at signal time
        }),
      }),
      // bar 3 gaps up: fill = max(102, 104) × 1.001 = 104.104 >= target 103 -> cancelled at the fill
      candles([FLAT, FLAT, FLAT, [104, 105, 103.5, 104.5]]),
      testConfig(),
    )
    expect(sim.trades).toHaveLength(0)
    expect(sim.blocked.map((b) => [(b.time - T0) / H, b.side, b.reason])).toEqual([
      [1, 'long', 'invalid-stop'],
      [2, 'short', 'invalid-stop'],
      [3, 'long', 'invalid-stop'],
    ])
  })
})

describe('position management', () => {
  it('ATR trailing stop only tightens and exits as trail', () => {
    const stops: number[] = []
    const sim = drive(
      scripted({
        signal: at({
          0: {
            side: 'long',
            entry: 'market',
            stop: 95.1,
            trailing: { type: 'atr', multiple: 2, period: 2 },
          },
        }),
      }),
      candles([
        [100, 101, 99, 100], // TR0 = 2
        [100, 102, 99, 101], // TR1 = 3   ATR1 = (2 + 3) / 2 = 2.5  -> 101 − 5 = 96
        [101, 104, 100.5, 103.5], // TR2 = 3.5 ATR2 = (2.5 + 3.5) / 2 = 3 -> 103.5 − 6 = 97.5
        [103.5, 104, 100, 100.5], // TR3 = 4   ATR3 = (3 + 4) / 2 = 3.5 -> 100.5 − 7 = 93.5 (looser: ignored)
        [99, 99.5, 97, 98], // low 97 <= 97.5 -> trail exit
      ]),
      testConfig(),
      (s) => stops.push(s.openPositions[0]?.stop ?? Number.NaN),
    )
    expect(stops.slice(1, 4)).toEqual([96, 97.5, 97.5])
    // exit = 97.5 × 0.998 = 97.305; fee = 20 × 97.305 × 0.1% = 1.9461
    // gross = (97.305 − 100.1) × 20 = −55.9; net = −55.9 − 2.002 − 1.9461 = −59.8481
    expectTrade(onlyTrade(sim), {
      initialStop: 95.1,
      exitPrice: 97.305,
      exitReason: 'trail',
      netPnl: -59.8481,
      rMultiple: -0.598481,
      barsHeld: 3,
    })
  })

  it('percent trailing tightens from the close', () => {
    const stops: number[] = []
    drive(
      scripted({
        signal: at({
          0: { side: 'short', entry: 'market', stop: 104.9, trailing: { type: 'percent', pct: 2 } },
        }),
      }),
      candles([FLAT, [100, 100.5, 98, 98], [98, 99, 97, 99]]),
      testConfig(),
      (s) => stops.push(s.openPositions[0]?.stop ?? Number.NaN),
    )
    // bar 1: 98 × 1.02 = 99.96 (< 104.9, tighter); bar 2: 99 × 1.02 = 100.98 (looser, ignored)
    expect(stops[1]).toBeCloseTo(99.96, 9)
    expect(stops[2]).toBeCloseTo(99.96, 9)
  })

  it('time stop exits at the close of the bar where barsHeld reaches timeStopBars', () => {
    const sim = drive(
      scripted({
        signal: at({ 0: { side: 'long', entry: 'market', stop: 95.1, timeStopBars: 2 } }),
      }),
      candles([FLAT, [100, 101, 99, 100.5], [100.5, 102.5, 100, 102], [102, 103, 101, 102]]),
      testConfig(),
    )
    // exit = 102 × (1 − 0.001) = 101.898; fee = 20 × 101.898 × 0.1% = 2.03796
    // gross = (101.898 − 100.1) × 20 = 35.96; net = 35.96 − 2.002 − 2.03796 = 31.92004
    expectTrade(onlyTrade(sim), {
      exitTime: T0 + 3 * H,
      exitPrice: 101.898,
      exitReason: 'time',
      netPnl: 31.92004,
      rMultiple: 0.3192004,
      barsHeld: 2,
    })
  })

  it('manage close exits at the next open as a market order', () => {
    const sim = drive(
      scripted({
        signal: at({ 0: { side: 'long', entry: 'market', stop: 95.1 } }),
        manage: (ctx) => (ctx.index === 2 ? { action: 'close', reason: 'done' } : null),
      }),
      candles([FLAT, [100, 101, 99, 100.5], [100.5, 102.5, 100, 102], [103, 104, 102, 103.5]]),
      testConfig(),
    )
    // exit = 103 × 0.999 = 102.897; fee = 20 × 102.897 × 0.1% = 2.05794
    // gross = (102.897 − 100.1) × 20 = 55.94; net = 55.94 − 2.002 − 2.05794 = 51.88006
    expectTrade(onlyTrade(sim), {
      exitTime: T0 + 3 * H,
      exitPrice: 102.897,
      exitReason: 'signal',
      netPnl: 51.88006,
      rMultiple: 0.5188006,
      barsHeld: 2,
    })
  })

  it('moveStop that widens risk is ignored; tightening is applied', () => {
    const stops: number[] = []
    const sim = drive(
      scripted({
        signal: at({ 0: { side: 'long', entry: 'market', stop: 95.1 } }),
        manage: (ctx) =>
          ctx.index === 1
            ? { action: 'moveStop', stop: 90 }
            : ctx.index === 2
              ? { action: 'moveStop', stop: 98 }
              : null,
      }),
      candles([FLAT, [100, 101, 99, 100.5], [100.5, 102.5, 100, 102], [101, 101.5, 97.9, 98.5]]),
      testConfig(),
      (s) => stops.push(s.openPositions[0]?.stop ?? Number.NaN),
    )
    expect(stops.slice(1, 3)).toEqual([95.1, 98])
    // exit = 98 × 0.998 = 97.804; fee = 20 × 97.804 × 0.1% = 1.95608
    // gross = (97.804 − 100.1) × 20 = −45.92; net = −45.92 − 2.002 − 1.95608 = −49.87808
    expectTrade(onlyTrade(sim), { exitPrice: 97.804, exitReason: 'stop', netPnl: -49.87808 })
  })
})

describe('sizing', () => {
  it('caps quantity so notional <= maxNotionalPct of equity', () => {
    const sim = drive(
      scripted({ signal: at({ 0: { side: 'long', entry: 'market', stop: 99.1 } }) }),
      candles([FLAT, [100, 100.5, 99.5, 100], [100, 100.5, 99, 99.5]]),
      testConfig({ maxNotionalPct: 10 }),
    )
    // risk/u = 100.1 − 99.1 = 1 -> uncapped qty 100 (notional 10,010)
    // cap: 10% × 10,000 = 1,000 notional -> qty = 1000 / 100.1
    // exit = 99.1 × 0.998 = 98.9018
    // R = (98.9018 − 100.1)/1 − (100.1 + 98.9018) × 0.1% / 1 = −1.1982 − 0.1001 − 0.0989018 = −1.3972018
    const t = onlyTrade(sim)
    expectTrade(t, { qty: 1000 / 100.1, exitPrice: 98.9018, rMultiple: -1.3972018 })
    expect(t.qty * t.entryPrice).toBeCloseTo(1000, 9)
  })

  it('compounding sizes from realized equity', () => {
    const sim = drive(
      scripted({
        signal: at({
          0: { side: 'long', entry: 'market', stop: 95.1, target: 110 },
          2: { side: 'long', entry: 'market', stop: 102.002 },
        }),
      }),
      candles([FLAT, [100, 103, 99.5, 102], [102, 111, 101, 108], [107, 108, 106.5, 107]]),
      testConfig({ compounding: true }),
    )
    // trade 1 nets +194.898 (see the target test) -> realized 10,194.898
    // trade 2: fill = 107 × 1.001 = 107.107; risk/u = 5.105; risk$ = 101.94898 -> qty = 101.94898 / 5.105
    expect(sim.trades).toHaveLength(2)
    expect(sim.trades[1].qty).toBeCloseTo(101.94898 / 5.105, 9)
  })

  it('records zero-size when the risk budget is 0', () => {
    const sim = drive(
      scripted({ signal: at({ 0: { side: 'long', entry: 'market', stop: 95 } }) }),
      candles([FLAT, FLAT]),
      testConfig({ riskPct: 0 }),
    )
    expect(sim.trades).toHaveLength(0)
    expect(sim.blocked.map((b) => b.reason)).toEqual(['zero-size'])
  })
})

describe('portfolio-wide notional cap', () => {
  const QUIET: [number, number, number, number] = [100, 100.5, 99.5, 100]

  /** Feed the same bars to every symbol, timestamp by timestamp (symbols in the given order). */
  function feedAll(sim: Simulator, symbols: string[], bars: Candle[], after?: (i: number) => void) {
    for (let i = 0; i < bars.length; i++) {
      for (const symbol of symbols) sim.onBar(symbol, { candles: bars, index: i })
      sim.markToMarket(bars[i].openTime + H)
      after?.(i)
    }
  }

  it('5 positions can never exceed 100% total notional (spot)', () => {
    const symbols = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE']
    const sim = new Simulator({
      strategy: scripted({ signal: at({ 0: { side: 'long', entry: 'market', stop: 95.1 } }) }),
      config: testConfig({ riskPct: 1.5, maxNotionalPct: 100 }),
    })
    let notionalAfterFills = 0
    let qtys: Record<string, number> = {}
    feedAll(sim, symbols, candles([FLAT, QUIET, QUIET]), (i) => {
      if (i !== 1) return
      const open = sim.openPositions
      notionalAfterFills = open.reduce((s, p) => s + p.qty * p.entryPrice, 0)
      qtys = Object.fromEntries(open.map((p) => [p.symbol, p.qty]))
    })
    // Each fill: 100 × 1.001 = 100.1, risk/u = 5, risk$ = 1.5% × 10,000 = 150 -> wants qty 30
    // (notional 3,003). Cap = 100% × 10,000 = 10,000.
    // AAA, BBB, CCC: 30 each -> 9,009. DDD: headroom 991 -> qty 991 / 100.1. EEE: no headroom.
    expect(qtys.AAA).toBeCloseTo(30, 9)
    expect(qtys.BBB).toBeCloseTo(30, 9)
    expect(qtys.CCC).toBeCloseTo(30, 9)
    expect(qtys.DDD).toBeCloseTo(991 / 100.1, 9)
    expect(qtys.EEE).toBeUndefined()
    expect(notionalAfterFills).toBeCloseTo(10_000, 6)
    expect(notionalAfterFills).toBeLessThanOrEqual(10_000 + 1e-6)
    expect(sim.blocked).toEqual([
      { time: T0 + H, symbol: 'EEE', side: 'long', reason: 'zero-size' },
    ])
  })

  it('partial headroom shrinks qty; headroom frees up again after exits', () => {
    const symbols = ['AAA', 'BBB']
    const sim = new Simulator({
      strategy: scripted({
        signal: (ctx) => {
          if (ctx.symbol === 'AAA' && ctx.index === 0)
            return { side: 'long', entry: 'market', stop: 95.1 }
          if (ctx.symbol === 'BBB' && ctx.index === 1)
            return { side: 'long', entry: 'market', stop: 95.1 }
          if (ctx.symbol === 'AAA' && ctx.index === 3)
            return { side: 'long', entry: 'market', stop: 91.096 }
          return null
        },
      }),
      config: testConfig({ riskPct: 3.5 }),
    })
    feedAll(sim, symbols, candles([FLAT, QUIET, QUIET, [100, 100.5, 95, 96], [96, 96.5, 95.5, 96]]))
    sim.finish()
    // risk$ = 3.5% × 10,000 = 350; every fill here has risk/u = 5 -> wants qty 70.
    // AAA fills on bar 1: qty 70, notional 70 × 100.1 = 7,007.
    // BBB fills on bar 2: headroom 10,000 − 7,007 = 2,993 -> qty = 2,993 / 100.1 ≈ 29.9001
    // Both stopped on bar 3 at 95.1 × 0.998 = 94.9098: R per trade (independent of qty) =
    //   (94.9098 − 100.1) / 5 − (100.1 + 94.9098) × 0.1% / 5 = −1.03804 − 0.03900196 = −1.07704196
    // AAA re-enters on bar 4: fill 96 × 1.001 = 96.096, risk/u 5 -> full qty 70 again (6,726.72 notional).
    const [aaa1, bbb, aaa2] = sim.trades
    expect(aaa1.symbol).toBe('AAA')
    expect(aaa1.qty).toBeCloseTo(70, 9)
    expect(bbb.symbol).toBe('BBB')
    expect(bbb.qty).toBeCloseTo(2993 / 100.1, 9)
    expect(bbb.rMultiple).toBeCloseTo(-1.07704196, 9)
    expect(bbb.netPnl).toBeCloseTo(-1.07704196 * 5 * (2993 / 100.1), 9) // ≈ −161.018
    expect(aaa2.symbol).toBe('AAA')
    expect(aaa2.entryPrice).toBeCloseTo(96.096, 9)
    expect(aaa2.qty).toBeCloseTo(70, 9)
    expect(sim.blocked).toEqual([])
  })
})

describe('risk guards', () => {
  // Every bar: open 100, low 94. A market long with stop 95.1 fills at 100.1 and is stopped on
  // its own fill bar, so each signal becomes a loss one bar later.
  const LOSER: [number, number, number, number] = [100, 100.5, 94, 100]
  const always = scripted({ signal: () => ({ side: 'long', entry: 'market', stop: 95.1 }) })

  it('daily loss breaker: 3 losses in a UTC day block entries until the next UTC day', () => {
    const bars = candles(Array.from({ length: 27 }, () => LOSER))
    const sim = drive(always, bars, testConfig({ maxLossesPerDay: 3 }))
    // Losses exit on bars 1, 2, 3 (day 1). Signals at the closes of bars 3..22 (04:00..23:00)
    // are blocked: 20. Bar 23 closes at 00:00 on day 2 -> allowed; losses on bars 24, 25, 26;
    // the signal at bar 26's close is blocked again. 6 trades, 21 blocks.
    expect(sim.trades.map((t) => (t.exitTime - T0) / H)).toEqual([1, 2, 3, 24, 25, 26])
    const blocked = sim.blocked.filter((b) => b.reason === 'daily-loss-limit')
    expect(blocked).toHaveLength(21)
    expect(blocked[0].time).toBe(T0 + 4 * H)
    expect(blocked[19].time).toBe(T0 + 23 * H)
    expect(blocked[20].time).toBe(T0 + 27 * H)
    expect(sim.blocked).toHaveLength(21)
  })

  it('cooldown blocks a symbol for N bars after a losing exit', () => {
    const sim = drive(
      always,
      candles(Array.from({ length: 8 }, () => LOSER)),
      testConfig({ cooldownBarsAfterLoss: 2 }),
    )
    // loss on bar 1 -> signals at bars 1, 2 blocked; bar 3 signals -> loss on bar 4 -> 4, 5 blocked;
    // bar 6 signals -> loss on bar 7 -> 7 blocked.
    expect(sim.trades.map((t) => (t.exitTime - T0) / H)).toEqual([1, 4, 7])
    expect(sim.blocked.map((b) => [(b.time - T0) / H - 1, b.reason])).toEqual([
      [1, 'cooldown'],
      [2, 'cooldown'],
      [4, 'cooldown'],
      [5, 'cooldown'],
      [7, 'cooldown'],
    ])
  })

  it('shorts disabled: recorded as blocked, never filled (stop validation runs first)', () => {
    const sim = drive(
      scripted({
        signal: at({
          0: { side: 'short', entry: 'market', stop: 105, tag: 'x' },
          1: { side: 'short', entry: 'market', stop: 95 },
        }),
      }),
      candles([FLAT, FLAT, FLAT]),
      testConfig({ allowShorts: false }),
    )
    expect(sim.trades).toHaveLength(0)
    expect(sim.blocked).toEqual([
      { time: T0 + H, symbol: SYM, side: 'short', reason: 'shorts-disabled', tag: 'x' },
      { time: T0 + 2 * H, symbol: SYM, side: 'short', reason: 'invalid-stop' },
    ])
  })
})

describe('context', () => {
  it('memo caches per (symbol, key) and invalidates when the series grows', () => {
    let computed = 0
    const strategy = scripted({
      signal: (ctx) => {
        ctx.memo('n', () => ++computed)
        ctx.memo('n', () => ++computed)
        return null
      },
    })
    // Backtest: the full-length array never changes -> computed once per symbol.
    const full = candles([FLAT, FLAT, FLAT])
    const batch = new Simulator({ strategy, config: testConfig() })
    for (let i = 0; i < full.length; i++) {
      batch.onBar('AAA', { candles: full, index: i })
      batch.onBar('BBB', { candles: full, index: i })
    }
    expect(computed).toBe(2)

    // Live: the array grows every bar -> recomputed every bar.
    computed = 0
    const live: Candle[] = []
    const sim = new Simulator({ strategy, config: testConfig() })
    for (const c of full) {
      live.push(c)
      sim.onBar('AAA', { candles: live, index: live.length - 1 })
    }
    expect(computed).toBe(3)
  })

  it('rejects bars fed out of order', () => {
    const sim = new Simulator({ strategy: scripted({}), config: testConfig() })
    const bars = candles([FLAT, FLAT])
    sim.onBar('AAA', { candles: bars, index: 1 })
    expect(() => sim.onBar('AAA', { candles: bars, index: 0 })).toThrow(
      /not after the previous bar/,
    )
  })

  it('exposes a read-only position view and throws on undeclared HTF intervals', () => {
    const seen: Array<number | null> = []
    let htfError = ''
    drive(
      scripted({
        signal: (ctx) => {
          try {
            ctx.htf('4h')
          } catch (e) {
            htfError = (e as Error).message
          }
          return ctx.index === 0 ? { side: 'long', entry: 'market', stop: 95.1 } : null
        },
        manage: (ctx) => {
          seen.push(ctx.position?.barsHeld ?? null)
          expect(Object.isFrozen(ctx.position)).toBe(true)
          return null
        },
      }),
      candles([FLAT, [100, 101, 99, 100], [100, 101, 99, 100]]),
      testConfig(),
    )
    expect(seen).toEqual([1, 2])
    expect(htfError).toMatch(/not declared in strategy.htfIntervals/)
  })
})
