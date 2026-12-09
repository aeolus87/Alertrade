import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { INTERVAL_MS } from '../types.js'
import { makeCandles } from './fake-exchange.js'
import { dataHash } from './hash.js'

const H = INTERVAL_MS['1h']
const T0 = Date.UTC(2020, 0, 1)

describe('dataHash', () => {
  const btc = makeCandles(T0, 2, H)
  const eth = makeCandles(T0, 1, H).map((c) => ({ ...c, close: 0.1 + 0.2 }))

  it('hashes the documented canonical text, keys sorted', () => {
    const text =
      '#BTCUSDT\n' +
      `${T0},100,102,99,101,10\n` +
      `${T0 + H},101,103,100,102,11\n` +
      '#ETHUSDT\n' +
      `${T0},100,102,99,0.30000000000000004,10\n`
    const expected = createHash('sha256').update(text).digest('hex')
    expect(dataHash({ ETHUSDT: eth, BTCUSDT: btc })).toBe(expected)
    expect(expected).toBe('4f9c7254b94a2989fdc6b2d207f0c205cbe131721f2357f19e30a01913be89d3')
  })

  it('is independent of key insertion order and stable across calls', () => {
    const a = dataHash({ BTCUSDT: btc, ETHUSDT: eth })
    expect(dataHash({ ETHUSDT: eth, BTCUSDT: btc })).toBe(a)
    expect(dataHash({ BTCUSDT: btc.map((c) => ({ ...c })), ETHUSDT: eth })).toBe(a)
  })

  it('changes when any value, row order or symbol changes', () => {
    const a = dataHash({ BTCUSDT: btc })
    expect(dataHash({ BTCUSDT: [btc[0], { ...btc[1], volume: 11.000001 }] })).not.toBe(a)
    expect(dataHash({ BTCUSDT: [btc[1], btc[0]] })).not.toBe(a)
    expect(dataHash({ BTCUSD: btc })).not.toBe(a)
    expect(dataHash({})).toBe(createHash('sha256').digest('hex'))
  })
})
