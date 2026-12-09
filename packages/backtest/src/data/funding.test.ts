import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { sha256Hex } from './binance-archive.js'
import {
  fetchFundingMonth,
  mergeFunding,
  parseFundingCsv,
  parseFundingKey,
  perpCandidates,
  readFunding,
  writeFunding,
  type FundingFile,
} from './funding.js'
import { HttpClient } from './http.js'

/** A one-entry deflate zip (local header + data + central directory + EOCD). */
function makeZip(name: string, content: string): Buffer {
  const body = Buffer.from(content)
  const data = deflateRawSync(body)
  const crc = crc32(body) >>> 0
  const nameBuf = Buffer.from(name)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(8, 8)
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(data.length, 18)
  local.writeUInt32LE(body.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(20, 4)
  central.writeUInt16LE(20, 6)
  central.writeUInt16LE(8, 10)
  central.writeUInt32LE(crc, 16)
  central.writeUInt32LE(data.length, 20)
  central.writeUInt32LE(body.length, 24)
  central.writeUInt16LE(nameBuf.length, 28)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(1, 8)
  eocd.writeUInt16LE(1, 10)
  eocd.writeUInt32LE(central.length + nameBuf.length, 12)
  eocd.writeUInt32LE(local.length + nameBuf.length + data.length, 16)
  return Buffer.concat([local, nameBuf, data, central, nameBuf, eocd])
}

const JAN = Date.UTC(2020, 0, 1)
const CSV = `calc_time,funding_interval_hours,last_funding_rate
${JAN},8,-0.00012359
${JAN + 8 * 3600_000},8,0.0001
`
const file: FundingFile = {
  symbol: 'BTCUSDT',
  month: '2020-01',
  key: 'data/futures/um/monthly/fundingRate/BTCUSDT/BTCUSDT-fundingRate-2020-01.zip',
  url: 'https://x/z.zip',
  checksumUrl: 'https://x/z.zip.CHECKSUM',
  size: 1,
}

function fakeHttp(zip: Buffer, checksum: string): HttpClient {
  const f = (async (url: string | URL) => {
    const u = String(url)
    if (u.endsWith('.CHECKSUM')) return new Response(checksum, { status: 200 })
    return new Response(zip, { status: 200 })
  }) as typeof fetch
  return new HttpClient({ name: 'test', minIntervalMs: 0, fetch: f, sleep: async () => {} })
}

describe('funding archive', () => {
  it('parses keys and the CSV (header skipped)', () => {
    expect(parseFundingKey(file.key)).toStrictEqual({ symbol: 'BTCUSDT', month: '2020-01' })
    expect(
      parseFundingKey(
        'data/futures/um/monthly/fundingRate/BTCUSDT/ETHUSDT-fundingRate-2020-01.zip',
      ),
    ).toBeNull()
    expect(parseFundingCsv(CSV, 'csv')).toStrictEqual([
      { time: JAN, rate: -0.00012359, intervalHours: 8 },
      { time: JAN + 8 * 3600_000, rate: 0.0001, intervalHours: 8 },
    ])
  })

  it('rejects malformed rows and absurd rates', () => {
    expect(() => parseFundingCsv(`${JAN},8,abc`, 'csv')).toThrow(/not a number/)
    expect(() => parseFundingCsv(`${JAN},0,0.0001`, 'csv')).toThrow(/interval/)
    expect(() => parseFundingCsv(`${JAN},8,0.2`, 'csv')).toThrow(/refusing/)
  })

  it('verifies the checksum and that every point is inside the month', async () => {
    const zip = makeZip('BTCUSDT-fundingRate-2020-01.csv', CSV)
    const good = `${sha256Hex(zip)}  BTCUSDT-fundingRate-2020-01.zip\n`
    const m = await fetchFundingMonth(fakeHttp(zip, good), file)
    expect(m.points).toHaveLength(2)
    const bad = `${'0'.repeat(64)}  BTCUSDT-fundingRate-2020-01.zip\n`
    await expect(fetchFundingMonth(fakeHttp(zip, bad), file)).rejects.toThrow()
    const feb = makeZip('x.csv', `${Date.UTC(2020, 1, 1)},8,0.0001\n`)
    await expect(
      fetchFundingMonth(
        fakeHttp(feb, `${sha256Hex(feb)}  BTCUSDT-fundingRate-2020-01.zip\n`),
        file,
      ),
    ).rejects.toThrow(/outside 2020-01/)
  })

  it('merges months, de-duplicates, and refuses a changed archive month', () => {
    const pts = parseFundingCsv(CSV, 'csv')
    const a = mergeFunding(null, 'BTCUSDT', [{ month: '2020-01', sha256: 'aa', points: pts }])
    const again = mergeFunding(a, 'BTCUSDT', [{ month: '2020-01', sha256: 'aa', points: pts }])
    expect(again.points).toHaveLength(2)
    expect(() =>
      mergeFunding(a, 'BTCUSDT', [{ month: '2020-01', sha256: 'bb', points: pts }]),
    ).toThrow(/checksum changed/)
  })

  it('round-trips through the store', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'funding-'))
    try {
      const doc = mergeFunding(null, 'BTCUSDT', [
        { month: '2020-01', sha256: 'aa', points: parseFundingCsv(CSV, 'csv') },
      ])
      await writeFunding(doc, dir)
      expect(await readFunding('BTCUSDT', dir)).toStrictEqual(doc)
      expect(await readFunding('ETHUSDT', dir)).toBeNull()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('maps spot symbols to their perpetual candidates', () => {
    expect(perpCandidates('SHIBUSDT')).toStrictEqual(['SHIBUSDT', '1000SHIBUSDT', '1MSHIBUSDT'])
  })
})

describe('perp klines archive', () => {
  it('parses keys, merges months and refuses a changed month or a conflicting bar', async () => {
    const { parsePerpKlineKey, mergePerpKlines } = await import('./perp-klines.js')
    expect(
      parsePerpKlineKey('data/futures/um/monthly/klines/BTCUSDT/1d/BTCUSDT-1d-2020-01.zip'),
    ).toStrictEqual({ symbol: 'BTCUSDT', month: '2020-01' })
    expect(
      parsePerpKlineKey('data/futures/um/monthly/klines/BTCUSDT/1h/BTCUSDT-1h-2020-01.zip'),
    ).toBeNull()
    const bar = { openTime: JAN, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 }
    const a = mergePerpKlines(null, 'BTCUSDT', [{ month: '2020-01', sha256: 'aa', candles: [bar] }])
    expect(
      mergePerpKlines(a, 'BTCUSDT', [{ month: '2020-01', sha256: 'aa', candles: [bar] }]).candles,
    ).toHaveLength(1)
    expect(() =>
      mergePerpKlines(a, 'BTCUSDT', [{ month: '2020-01', sha256: 'bb', candles: [bar] }]),
    ).toThrow(/checksum changed/)
    expect(() =>
      mergePerpKlines(a, 'BTCUSDT', [
        { month: '2020-02', sha256: 'cc', candles: [{ ...bar, close: 9 }] },
      ]),
    ).toThrow(/two different bars/)
  })
})
