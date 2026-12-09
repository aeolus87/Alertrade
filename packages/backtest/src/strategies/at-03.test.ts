import { describe, expect, it } from 'vitest'
import type { Candle } from '@alertrade/core'
import { at01RegimeBreakout } from './at-01-regime-breakout.js'
import { at03BtcRegime as strategy } from './at-03-btc-regime.js'
import { bars, legRows, makeContext } from './test-utils.js'

// A coin in a clean uptrend: at bar 259 AT-01 fires (see at-01.test.ts).
const coin = bars(legRows(100, [[260, 1]]))
const I = 259

const ctxAt = (peers: Record<string, Candle[]>, truncate = false, index = I) =>
  makeContext({
    strategy,
    market: { base: coin, htf: {} },
    index,
    truncate,
    peers,
    symbol: 'ALTUSDT',
  })

describe('AT-03 (AT-01 + BTC above its 200-day SMA)', () => {
  it('fires like AT-01 when BTC is above its 200-day average', () => {
    const btcUp = bars(legRows(10_000, [[260, 10]]))
    const a = at01RegimeBreakout.onBar(
      makeContext({
        strategy: at01RegimeBreakout,
        market: { base: coin, htf: {} },
        index: I,
        truncate: false,
      }),
    )
    const b = strategy.onBar(ctxAt({ BTCUSDT: btcUp }))
    expect(a).not.toBeNull()
    expect(b).toStrictEqual({ ...a, tag: 'regime-breakout-btc-on' })
  })

  it('no entry while BTC is below its 200-day average', () => {
    const btcDown = bars(legRows(20_000, [[260, -10]]))
    expect(strategy.onBar(ctxAt({ BTCUSDT: btcDown }))).toBeNull()
  })

  it('no entry when BTC is not in the run', () => {
    expect(strategy.onBar(ctxAt({}))).toBeNull()
  })

  it("uses BTC's previous close, never the same-day bar", () => {
    // BTC below its SMA all along, then one huge up bar on the signal day itself (index 259).
    const rows = legRows(20_000, [[259, -10]])
    const last = rows[rows.length - 1][3]
    rows.push([last, last + 30_000, last, last + 30_000])
    const btc = bars(rows)
    // With the same-day bar BTC would be far above its SMA; AT-03 must not see it.
    expect(strategy.onBar(ctxAt({ BTCUSDT: btc }))).toBeNull()
  })

  it('no entry when BTC missed the previous bar (stale data)', () => {
    const btcUp = bars(legRows(10_000, [[260, 10]])).slice(0, 258) // last BTC bar is index 257
    expect(strategy.onBar(ctxAt({ BTCUSDT: btcUp }))).toBeNull()
  })

  it('falls back to BTCUSD (Coinbase cross-feed)', () => {
    const btcUp = bars(legRows(10_000, [[260, 10]]))
    expect(strategy.onBar(ctxAt({ BTCUSD: btcUp }))).not.toBeNull()
  })

  it('gives the same answer with truncated arrays (no lookahead)', () => {
    const btcUp = bars(legRows(10_000, [[260, 10]]))
    const btcDown = bars(legRows(20_000, [[260, -10]]))
    for (const btc of [btcUp, btcDown]) {
      for (const i of [230, 245, 259]) {
        expect(strategy.onBar(ctxAt({ BTCUSDT: btc }, true, i))).toStrictEqual(
          strategy.onBar(ctxAt({ BTCUSDT: btc }, false, i)),
        )
      }
    }
  })

  it("keeps AT-01's exits and parameters", () => {
    expect(strategy.defaultParams).toStrictEqual({
      ...at01RegimeBreakout.defaultParams,
      btcSma: 200,
    })
    const down = bars(legRows(400, [[260, -1]]))
    const position = {
      side: 'long' as const,
      entryTime: down[250].openTime,
      entryPrice: 160,
      qty: 1,
      initialStop: 150,
      stop: 150,
      barsHeld: 9,
    }
    expect(
      strategy.manage?.(
        makeContext({
          strategy,
          market: { base: down, htf: {} },
          index: 259,
          truncate: false,
          position,
        }),
      ),
    ).toStrictEqual({ action: 'close', reason: 'regime-off' })
  })
})
