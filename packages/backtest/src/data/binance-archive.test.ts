import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INTERVAL_MS, type Candle } from '../types.js'
import {
  ARCHIVE_SOURCE_LABEL,
  ChecksumError,
  compareOverlap,
  downloadArchiveSeries,
  fetchArchiveMonth,
  Limiter,
  listArchiveSymbols,
  listS3,
  mapPool,
  mergeArchiveCandles,
  normalizeArchiveTime,
  OverlapMismatchError,
  parseChecksumFile,
  parseKlineCsv,
  parseMonthlyKey,
  parseS3Listing,
  readLedger,
  readZip,
  repairNegativeVolumes,
  sha256Hex,
  verifyChecksum,
  type ArchiveFile,
} from './binance-archive.js'
import { HttpClient } from './http.js'
import { mergeCandles, readManifest, readStoredRows, type SeriesKey } from './store.js'

const D = INTERVAL_MS['1d']
const noSleep = async () => {}

/** Real archive files (data.binance.vision), base64: LUNAUSDT 1d 2022-05 (ms timestamps, the
 * halted Terra Classic bar of 2022-05-13 and the first Terra 2.0 bar of 2022-05-31) and 2025-03 (µs). */
const LUNA_2022_05_ZIP =
  'UEsDBBQAAAAIAIU1wVTgcGknSwMAALQIAAAXAAAATFVOQVVTRFQtMWQtMjAyMi0wNS5jc3ZtVltu5DAM+9+zBIL1lu5/saUT' +
  'O07RBkWr8cQSTVF0OZw1VMZ8rizi8TxXCUWuOIOsz7roipWru4K01gIjnVl7z+cS94wUKUoe955LmkfzxT5KRchjb5TRYtxO' +
  'mXljuMa/lS1OYd4gnEJ2PD7gjGSDVrXR5tTjA871wQZwme02tEl8PBVVbGTgPbXARtlZwRBbAzphS3/AucansB9wtQkp/oDG' +
  'eTeWuahuVC8BSBci+oDjdIDDUcjrgXHJmMUvHhKKftR7fO80xTG0h3ywIZn9rltF6gfPsB0H8casEqysZN+u5qjcxBVQNzNO' +
  'yU9X1YSlgNqigK3fQ0EKkRkBAciXOGSr34UrqV7JFfmHuBe0DaiklcK+4Nr5AacKWRWSo+29dkBaBsnh1whkPacaZpXGNKTz' +
  'C65dTuGXIaWxQWSSyIl1s6uVSGWU/NZwBktrHnS0awcnoWP27AiTwnuViZZR7MkCc43vCm0dj0YWOGSL34URvy0OPVLEeXmn' +
  'hIZFo8+LM11HrnmwRTGmWVdFt85Cw1uAV8j2kSFFjp6j0+FfzXXUX4VB+mbRm+wFipk581+m+DmN5pnabQ1ECfpmnhDdks7V' +
  '6cp+QedpWH9LI783iGRqjNFBN7PZqbyFFp9B10FjnPiswyCVhck3BTMfwy3WuAb4EVBpsKVHwpcoRMDTTYwLHz7OyjBGg80B' +
  'hH56OxPWW1y3hmycCcFU+gYOGdlLHwC6B9jt1fsbIajZcwEUAZIZiSH2uRFCgZZi/p2NM3RmWRVSx0jrAodTntOlF0RklD/K' +
  'N8WOB8XrmwQ7Xe7lYWAf4znXDkL4zBoOOEfiIkIJjA9eBkpMAUu0KOQhg1t7utJSCGyq4Mnhs5kenf2CRNI4CB6nRPjeUneX' +
  'pd7wvv7gawr7RUlkIvvYyzLlm8ZGzzGR6XMue15qAFnVxVABEAI5YtwGr5Ghd24xTQXMowGZG+YehB8o7jDO6u3QK/Q7n+He' +
  'GdPUvI4BPPn29SGsc3CgOZ3zXVONiem6HLdu4ehISrLpaJAM5vGyDozUgqft2wb5TIX4iT/Ldc7r6LHnNMGXgfDp2qvP8DRc' +
  'FxX498JA5c0gXBjbkHwODW4B21vxuXACdkxedDwt/g9QSwECFAMUAAAACACFNcFU4HBpJ0sDAAC0CAAAFwAAAAAAAAAAAAAA' +
  'pIEAAAAATFVOQVVTRFQtMWQtMjAyMi0wNS5jc3ZQSwUGAAAAAAEAAQBFAAAAgAMAAAAA'
const LUNA_2022_05_SHA256 = 'bb63b3c8f27a7c71b10a715f31b13aac8e8d6ed73c1f198d851305671d154bb9'
const LUNA_2025_03_ZIP =
  'UEsDBBQAAAAIAIYtjFod9EVH1wYAAMkSAAAXAAAATFVOQVVTRFQtMWQtMjAyNS0wMy5jc3ZdWFmS5SAM+5+zpCi84OX+Fxs5' +
  'C+b1+0qnElBsSRZNrtPDeb6/aw7mtO9SeN+llP3Aeh7IKcrLx6T3ZcJq4bLy/V08JY1kkKzQ+4lMsUvXEmwzVn4vTg6SHBKT' +
  'yGqXf+9a9oNsre9SU/dd2sg0nmeFQvCyD9IDWm5ggOaLsB4PSfHEa9dSn37RCjKJHPnW5BKAWKx4kIRoY8uN7Nua+tK/yxm8' +
  'C8jPA+wcwbIGeWOjqSYbm+G9CB0mxl5bol6yLmJ3xheNGe+bjAIq8zBny123WkxPbHS0kfO9pOTd5+nPXVk8TYkHn9hI2Ltu' +
  '5LTSh2uiVnjCljnqZmZoSQz7eir4Hp80lMlCNjYsFic20G9js93eKX1XH2xkiv6xH6zBcuAlbWyiKFAK6pasVQ42JwJPTUVt' +
  'TPleBHTshZXQ6rWhYa0fIXw7F8fm5tjUaOwPCQn90eUlmAOazNVKEIFKwHCQCL0taEJLwEKuxg/52FbslyJuka6rhrV+lDB9' +
  'l4rW10ZK32yb6+EgxEFcO0w9oXXR8lIUZ2k1aimY96gnS5N4T2SsjwtYq9ANRXNWl026aj9b16XNjc2aeM8LF6QuE985ZB7Y' +
  '1KOVwALYEUNEQvyujxD04CzVQLfvRVpgYAx030sdLzSsdQph71zQ6Ksg+fqaS/H2Gd1hwJgjT7It0xaCQpLAMhy7FFEuhqoN' +
  'SDjcE+L9sDFcA0oZgCNtbrXYKQRsrRsmf15Sstow5TWQ2lYTUjvZZotaCFqLB0QKrSjdLYVBwEDEPEog20AYhYWjQJSrPODF' +
  'hsVOJWBr3jB9A1oZ+y4/1QRPsaLpeJz6xQYnbiUs+C1oP2C/kcUiUZ0wN0gI7eGxPqLe1rekDGQddMNipxT21ndPd91iC/Yd' +
  'XLWeoCwKbGfd0LSWAsCHkY4ElnXXzcnoguemu/HwXTc4W3igMmGrZRq86faz9c3/XbdYu245H60Qpk+Vs+40tizL2FJIC5B8' +
  'TPeXB5iq8GObieYdDgLnA/wBTupsumGtXynMVqlsKdwd+bTyQpMFalmOOMuWaS0FNow5t4GB8kKb2O7CXJiYzmNuaFCzysS4' +
  'gnipoaX9KCE7gOC37/q2YHoFC/aioZ49ELEcZqccSjC8FwJoYhUGYMSY/KVScAtetrZK6zMXDYNEdXe0FvudCasHeu7x0BXk' +
  'F0p1B0pL9OFIRxhxHUKg0lmjaSBLRJT4kFlSYbwK1qkM/biAIlLREpo2nxsbWf4OhdiXGseQ2o1+UJbiStEUI+eBjXtcFa3A' +
  '9XI35LSKDNeKe8wHyoRuYY69b2KiIxIArE8rxrzYuOfVs3XPUtXmWPRYfXMAZjKjRgg5dmBD0GwlYBoiXCBraJj4PRUmaSgc' +
  'OLG46+CPcQa4YBi8iq1uvuiw3E9AOkMIdVfZ++7biblUoPl20FpOYfndVThtTh5oadyVQ7WtugrXhruM9e2LfIHBi9mfNbs2' +
  'Niz2E5BomxrCW9Ns9qW+SMARfNkafngIF6mPcYpUTAR/S9Hne1AwWDK6N/N4cWYiYUM1Xvnog7Ze9v/d+adsryxeXbyTHvFH' +
  '0OxhfECDWxxHBYd7BuEIgHn0BCRhueB5DGs8sptOEA6iWcgJ20NqrV8tSB9XuLXAPf/V3vU0Ye029OSbdUOR3dA3hr0Bh68n' +
  'VoohuyFdcA2LLXAk4YXpikxu3mSz7ue7c2c36Qh+9HbnI2DimjIn2dz1zEcBq10jIcqbbJhKyReAAIqPb2MshciGDi/J8t4P' +
  'Gtb61UF04j1KtQ7n/aDl7RfDz4aGzWMoIE3e8zzs1lFBA9cMw2o65LFPGKJIH7gBJ5c2EKz1K4PVMjgmwbR+4MlPUeaGyHhO' +
  'eU5YavtHTMif7pCwHgioYQW6ou74IuOF6U23BaZnTwQs9WciHCfR9o4+DtJLRRhlVC3HOtpZVnaIAOEI+bEOflFHODyRC+1E' +
  'asG8Hr5rdlusQCz+tP2GVmv9iICkL62h+QZMT40vQ3Wx9UFlrNZ58vXcAATQca58LIIC0iiL8A67pvcngqKeDazT5Lfv4azf' +
  'ZQWq7/JLwBAI5ie0933XjQznikMCYDrUg6Tud/zAtITrY145vgYjbtMAXxiAhhOYl3G90OrAe0A7s3dqnwva3uLxMExIgTP5' +
  '4LNmGJatAPg7G6ZsHc7vpEsliUvRgFU8+2rmZvhO/F0nnwaW/Hs+OM5Suo8KIX35nv4CigqsR2fJELoPASxZAWlGYb+biSFp' +
  'EIDfo3yPAbgejuvgtd7/K3iBYamfw0F4x8foE8E88u5T0kB0QEY4XMnrXH6ckgldKy9GuE6rXlbsceQizIKpg3bF0Mw6iNqT' +
  'KwDsP1BLAQIUAxQAAAAIAIYtjFod9EVH1wYAAMkSAAAXAAAAAAAAAAAAAACkgQAAAABMVU5BVVNEVC0xZC0yMDI1LTAzLmNz' +
  'dlBLBQYAAAAAAQABAEUAAAAMBwAAAAA='
const LUNA_2025_03_SHA256 = 'e376dc709b111c056decb625136713b0cbfc172c00d8fb0fffce92691ffeacff'

/** A one-entry zip built by hand (local header + data + central directory + EOCD). */
function makeZip(
  name: string,
  content: Buffer | string,
  method: 0 | 8 = 8,
  badCrc = false,
): Buffer {
  const body = Buffer.isBuffer(content) ? content : Buffer.from(content)
  const data = method === 8 ? deflateRawSync(body) : body
  const crc = (crc32(body) ^ (badCrc ? 1 : 0)) >>> 0
  const nameBuf = Buffer.from(name)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(method, 8)
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(data.length, 18)
  local.writeUInt32LE(body.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(20, 4)
  central.writeUInt16LE(20, 6)
  central.writeUInt16LE(method, 10)
  central.writeUInt32LE(crc, 16)
  central.writeUInt32LE(data.length, 20)
  central.writeUInt32LE(body.length, 24)
  central.writeUInt16LE(nameBuf.length, 28)
  central.writeUInt32LE(0, 42)
  const cdOffset = local.length + nameBuf.length + data.length
  const cdSize = central.length + nameBuf.length
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(1, 8)
  eocd.writeUInt16LE(1, 10)
  eocd.writeUInt32LE(cdSize, 12)
  eocd.writeUInt32LE(cdOffset, 16)
  return Buffer.concat([local, nameBuf, data, central, nameBuf, eocd])
}

/** Archive CSV rows for daily candles (closeTime = openTime + 1d − 1, or µs when asked). */
function csvRows(candles: readonly Candle[], micro = false): string {
  const t = (x: number) => (micro ? `${x}000` : String(x))
  const tc = (x: number) => (micro ? `${x + D - 1}999` : String(x + D - 1))
  return candles
    .map((c) =>
      [
        t(c.openTime),
        c.open,
        c.high,
        c.low,
        c.close,
        c.volume,
        tc(c.openTime),
        c.volume * c.close,
        10,
        1,
        1,
        0,
      ].join(','),
    )
    .join('\n')
}

function dailyCandles(start: number, count: number, base = 100): Candle[] {
  return Array.from({ length: count }, (_, i) => ({
    openTime: start + i * D,
    open: base + i,
    high: base + i + 2,
    low: base + i - 1,
    close: base + i + 1,
    volume: 1000 + i,
  }))
}

interface RawResponse {
  status?: number
  body: string | Buffer
}

/** A fetch fake answering raw text / bytes (the JSON fake in fake-exchange.ts can't). */
function rawFetch(handler: (url: URL) => RawResponse) {
  const urls: URL[] = []
  const impl = async (input: string | URL | Request): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    urls.push(url)
    const r = handler(url)
    const body = typeof r.body === 'string' ? r.body : new Uint8Array(r.body)
    return new Response(body, { status: r.status ?? 200 })
  }
  return { fetch: impl as typeof fetch, urls }
}

function listingXml(opts: {
  prefixes?: string[]
  keys?: Array<{ key: string; size?: number; etag?: string }>
  truncated?: boolean
  nextMarker?: string
}): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' +
    '<Name>data.binance.vision</Name>' +
    (opts.nextMarker ? `<NextMarker>${opts.nextMarker}</NextMarker>` : '') +
    `<IsTruncated>${opts.truncated ? 'true' : 'false'}</IsTruncated>` +
    (opts.prefixes ?? [])
      .map((p) => `<CommonPrefixes><Prefix>${p}</Prefix></CommonPrefixes>`)
      .join('') +
    (opts.keys ?? [])
      .map(
        (k) =>
          `<Contents><Key>${k.key}</Key><LastModified>2024-01-01T00:00:00.000Z</LastModified>` +
          `<ETag>&quot;${k.etag ?? 'e1'}&quot;</ETag><Size>${k.size ?? 100}</Size><StorageClass>STANDARD</StorageClass></Contents>`,
      )
      .join('') +
    '</ListBucketResult>'
  )
}

const http = (f: typeof fetch) =>
  new HttpClient({ name: 'test', minIntervalMs: 0, fetch: f, sleep: noSleep })

describe('S3 listing', () => {
  it('parses prefixes, objects (ETag unquoted, entities decoded) and the next marker', () => {
    const page = parseS3Listing(
      listingXml({
        prefixes: ['data/spot/monthly/klines/BTCUSDT/', 'data/spot/monthly/klines/ETHUSDT/'],
        keys: [{ key: 'a&amp;b.zip', size: 752, etag: 'abc' }],
        truncated: true,
        nextMarker: 'data/spot/monthly/klines/ETHUSDT/',
      }),
    )
    expect(page.prefixes).toEqual([
      'data/spot/monthly/klines/BTCUSDT/',
      'data/spot/monthly/klines/ETHUSDT/',
    ])
    expect(page.objects).toEqual([{ key: 'a&b.zip', size: 752, etag: 'abc' }])
    expect(page.isTruncated).toBe(true)
    expect(page.nextMarker).toBe('data/spot/monthly/klines/ETHUSDT/')
  })

  it('falls back to the last key when a truncated page has no NextMarker, and rejects non-listings', () => {
    const page = parseS3Listing(
      listingXml({ keys: [{ key: 'k/2' }, { key: 'k/1' }], truncated: true }),
    )
    expect(page.nextMarker).toBe('k/2')
    expect(() => parseS3Listing('<Error><Code>AccessDenied</Code></Error>')).toThrow(
      /not a ListBucketResult/,
    )
  })

  it('follows the marker across pages and lists every symbol', async () => {
    const pages: Record<string, string> = {
      '': listingXml({
        prefixes: ['data/spot/monthly/klines/AUSDT/', 'data/spot/monthly/klines/BUSDT/'],
        truncated: true,
        nextMarker: 'data/spot/monthly/klines/BUSDT/',
      }),
      'data/spot/monthly/klines/BUSDT/': listingXml({
        prefixes: ['data/spot/monthly/klines/CBTC/'],
      }),
    }
    const fake = rawFetch((url) => ({ body: pages[url.searchParams.get('marker') ?? ''] }))
    expect(await listArchiveSymbols(http(fake.fetch))).toEqual(['AUSDT', 'BUSDT', 'CBTC'])
    expect(fake.urls.map((u) => u.searchParams.get('marker'))).toEqual([
      null,
      'data/spot/monthly/klines/BUSDT/',
    ])
    expect(fake.urls[0].searchParams.get('delimiter')).toBe('/')
  })

  it('refuses a listing whose marker does not advance', async () => {
    const fake = rawFetch(() => ({
      body: listingXml({ prefixes: ['p/'], truncated: true, nextMarker: '' }),
    }))
    await expect(listS3(http(fake.fetch), 'p/')).rejects.toThrow(/did not advance/)
  })

  it('parses monthly keys and ignores everything else', () => {
    expect(parseMonthlyKey('data/spot/monthly/klines/BTCUSDT/1d/BTCUSDT-1d-2024-01.zip')).toEqual({
      symbol: 'BTCUSDT',
      interval: '1d',
      month: '2024-01',
    })
    expect(
      parseMonthlyKey('data/spot/monthly/klines/BTCUSDT/1d/BTCUSDT-1d-2024-01.zip.CHECKSUM'),
    ).toBeNull()
    expect(parseMonthlyKey('data/spot/monthly/klines/BTCUSDT/1d/ETHUSDT-1d-2024-01.zip')).toBeNull()
  })
})

describe('zip', () => {
  it('reads deflated and stored entries', () => {
    const text = 'hello,archive\n'.repeat(50)
    for (const method of [0, 8] as const) {
      const [entry] = readZip(makeZip('x.csv', text, method))
      expect(entry.name).toBe('x.csv')
      expect(entry.data.toString()).toBe(text)
    }
  })

  it('rejects a CRC mismatch and a truncated file', () => {
    expect(() => readZip(makeZip('x.csv', 'abc', 8, true))).toThrow(/CRC-32/)
    const zip = makeZip('x.csv', 'abc'.repeat(100))
    expect(() => readZip(zip.subarray(0, zip.length - 30))).toThrow(
      /end-of-central-directory|outside/,
    )
  })

  it('reads real archive zips', () => {
    const [entry] = readZip(Buffer.from(LUNA_2022_05_ZIP, 'base64'))
    expect(entry.name).toBe('LUNAUSDT-1d-2022-05.csv')
    expect(entry.data.toString().split('\n')[0]).toMatch(/^1651363200000,78\.1/)
  })
})

describe('kline CSV', () => {
  it('normalises microsecond timestamps to milliseconds', () => {
    expect(normalizeArchiveTime(1740787200000000)).toBe(1740787200000)
    expect(normalizeArchiveTime(1740873599999999)).toBe(1740873599999)
    expect(normalizeArchiveTime(1651363200000)).toBe(1651363200000)
  })

  it('parses ms and µs files to the same candles', () => {
    const candles = dailyCandles(Date.UTC(2025, 0, 1), 5)
    const ms = parseKlineCsv(csvRows(candles), '1d', 't')
    const us = parseKlineCsv(csvRows(candles, true), '1d', 't')
    expect(ms.candles).toEqual(candles)
    expect(us.candles).toEqual(candles)
    expect(ms.microseconds).toBe(false)
    expect(us.microseconds).toBe(true)
    expect(ms.partialBars).toEqual([])
  })

  it('skips a header row and blank lines, flags partial bars', () => {
    const [a, b] = dailyCandles(Date.UTC(2022, 4, 12), 2)
    const text =
      'open_time,open,high,low,close,volume,close_time,quote_volume,count,tbbav,tbqav,ignore\r\n' +
      `${a.openTime},${a.open},${a.high},${a.low},${a.close},${a.volume},${a.openTime + D - 1},1,1,1,1,0\r\n\r\n` +
      `${b.openTime},${b.open},${b.high},${b.low},${b.close},${b.volume},${b.openTime + 2_400_000 - 1},1,1,1,1,0\n`
    const parsed = parseKlineCsv(text, '1d', 't')
    expect(parsed.candles).toEqual([a, b])
    expect(parsed.partialBars).toEqual([b.openTime])
  })

  it('drops a row repeated verbatim (AXSUSDT 2026-02-10) but rejects a conflicting repeat', () => {
    const t = Date.UTC(2026, 1, 10)
    const row = `${t}000,1.479,1.654,1.44,1.574,18935177.03,${t + D - 1}999,29141814.8,128555,1,1,0`
    const next = `${t + D}000,1.573,1.632,1.454,1.547,7306107.8,${t + 2 * D - 1}999,1,1,1,1,0`
    const parsed = parseKlineCsv([row, row, next].join('\n'), '1d', 't')
    expect(parsed.candles.map((c) => c.openTime)).toEqual([t, t + D])
    expect(parsed.duplicateRows).toEqual([t])
    const conflicting = row.replace('1.574', '1.575')
    expect(() => parseKlineCsv([row, conflicting].join('\n'), '1d', 't')).toThrow(/ascend/)
  })

  it('keeps the zero-volume phantom bars after a halt (KLAYUSDT 2024-10, ms and µs in one file)', () => {
    const text = [
      '1730073600000,0.125,0.126,0.125,0.1255,3788005.6,1730084399999,474751.98,2002,1,1,0',
      '1730160000000000,0.1255,0.1255,0.1255,0.1255,0.0,1730246399999999,0.0,0,0.0,0.0,0',
      '1730246400000000,0.1255,0.1255,0.1255,0.1255,0.0,1730084399999000,0.0,0,0.0,0.0,0',
    ].join('\n')
    const parsed = parseKlineCsv(text, '1d', 'klay')
    expect(parsed.candles.map((c) => c.openTime)).toEqual([
      1730073600000, 1730160000000, 1730246400000,
    ])
    expect(parsed.partialBars).toEqual([1730073600000])
    expect(parsed.phantomBars).toEqual([1730246400000])
    expect(parsed.candles[2]).toMatchObject({ open: 0.1255, close: 0.1255, volume: 0 })
    // A traded bar with closeTime before openTime is still an error.
    expect(() =>
      parseKlineCsv(text.replace(/,0\.0,1730084399999000/, ',5,1730084399999000'), '1d', 'klay'),
    ).toThrow(/outside the bar/)
  })

  it('rejects off-grid, out-of-bar, non-ascending and non-numeric rows', () => {
    const t = Date.UTC(2022, 0, 1)
    expect(() => parseKlineCsv(`${t + 1},1,1,1,1,1,${t + D - 1}`, '1d', 't')).toThrow(/grid/)
    expect(() => parseKlineCsv(`${t},1,1,1,1,1,${t + D}`, '1d', 't')).toThrow(/outside the bar/)
    expect(() =>
      parseKlineCsv(`${t + D},1,1,1,1,1,${t + 2 * D - 1}\n${t},1,1,1,1,1,${t + D - 1}`, '1d', 't'),
    ).toThrow(/ascend/)
    expect(() => parseKlineCsv(`${t},1,x,1,1,1,${t + D - 1}`, '1d', 't')).toThrow(
      /high is not a number/,
    )
    expect(() => parseKlineCsv(`${t},1,1,1,1`, '1d', 't')).toThrow(/7 columns/)
  })

  it('parses the real files: the Terra Classic halt bar, the reused ticker, and µs timestamps', () => {
    const may = parseKlineCsv(
      readZip(Buffer.from(LUNA_2022_05_ZIP, 'base64'))[0].data.toString(),
      '1d',
      'luna',
    )
    const days = may.candles.map((c) => new Date(c.openTime).toISOString().slice(0, 10))
    expect(days.slice(-3)).toEqual(['2022-05-12', '2022-05-13', '2022-05-31'])
    expect(may.candles.at(-2)?.close).toBe(0.00005) // Terra Classic, last bar
    expect(may.candles.at(-1)?.open).toBe(1) // Terra 2.0, same ticker
    expect(may.partialBars).toEqual([Date.UTC(2022, 4, 13)]) // closed at 00:39:59.999
    const mar = parseKlineCsv(
      readZip(Buffer.from(LUNA_2025_03_ZIP, 'base64'))[0].data.toString(),
      '1d',
      'luna',
    )
    expect(mar.microseconds).toBe(true)
    expect(mar.candles).toHaveLength(31)
    expect(mar.candles[0]).toEqual({
      openTime: Date.UTC(2025, 2, 1),
      open: 0.2296,
      high: 0.232,
      low: 0.2193,
      close: 0.2256,
      volume: 9034257.01,
    })
  })
})

describe('CHECKSUM', () => {
  it('verifies the real files and parses the CHECKSUM format', () => {
    const zip = Buffer.from(LUNA_2022_05_ZIP, 'base64')
    expect(sha256Hex(zip)).toBe(LUNA_2022_05_SHA256)
    expect(sha256Hex(Buffer.from(LUNA_2025_03_ZIP, 'base64'))).toBe(LUNA_2025_03_SHA256)
    const text = `${LUNA_2022_05_SHA256}  LUNAUSDT-1d-2022-05.zip\n`
    expect(parseChecksumFile(text, 'LUNAUSDT-1d-2022-05.zip')).toBe(LUNA_2022_05_SHA256)
    expect(verifyChecksum(zip, text, 'LUNAUSDT-1d-2022-05.zip')).toBe(LUNA_2022_05_SHA256)
  })

  it('rejects a mismatching hash, a wrong file name and a malformed file', () => {
    const zip = Buffer.from(LUNA_2022_05_ZIP, 'base64')
    const wrong = `${'0'.repeat(64)}  LUNAUSDT-1d-2022-05.zip`
    expect(() => verifyChecksum(zip, wrong, 'LUNAUSDT-1d-2022-05.zip')).toThrow(ChecksumError)
    expect(() =>
      parseChecksumFile(`${LUNA_2022_05_SHA256}  OTHER.zip`, 'LUNAUSDT-1d-2022-05.zip'),
    ).toThrow(/OTHER/)
    expect(() => parseChecksumFile('not a checksum')).toThrow(ChecksumError)
  })
})

describe('concurrency helpers', () => {
  it('Limiter never runs more than max at once; mapPool keeps input order', async () => {
    const limiter = new Limiter(3)
    let active = 0
    let peak = 0
    const out = await mapPool([...Array(20).keys()], 10, (i) =>
      limiter.run(async () => {
        active++
        peak = Math.max(peak, active)
        await new Promise((r) => setTimeout(r, 1 + (i % 3)))
        active--
        return i * 2
      }),
    )
    expect(peak).toBe(3)
    expect(out).toEqual([...Array(20).keys()].map((i) => i * 2))
  })
})

describe('archive into the store', () => {
  let dataDir: string
  const key: SeriesKey = { exchange: 'binance', symbol: 'TESTUSDT', interval: '1d' }

  beforeEach(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'alertrade-archive-'))
    vi.stubGlobal('fetch', () => {
      throw new Error('network access is disabled in tests')
    })
  })
  afterEach(async () => {
    vi.unstubAllGlobals()
    await rm(dataDir, { recursive: true, force: true })
  })

  it('compareOverlap splits incoming bars into identical, other prices, other volume and new', () => {
    const stored = dailyCandles(Date.UTC(2020, 0, 1), 3)
    const incoming = [
      { ...stored[0], high: stored[0].high + 0.01 },
      stored[1],
      { ...stored[2], volume: stored[2].volume + 1e-9 },
      ...dailyCandles(Date.UTC(2020, 0, 4), 2),
    ]
    const r = compareOverlap(stored, incoming)
    expect(r.overlap).toBe(3)
    expect(r.mismatches.map((m) => m.openTime)).toEqual([stored[0].openTime])
    expect(r.volumeMismatches.map((m) => m.openTime)).toEqual([stored[2].openTime])
    expect(r.fresh).toHaveLength(2)
  })

  it('keeps the stored bar when only the volume differs (REST vs archive) and reports it', async () => {
    const archive = dailyCandles(Date.UTC(2021, 0, 1), 31)
    // The REST store has a higher volume on 2021-01-11, as Binance's API does for BTCUSDT.
    const rest = archive.map((c, i) => (i === 10 ? { ...c, volume: c.volume * 1.008 } : c))
    await mergeCandles(key, rest.slice(0, 20), { source: 'binance:rest' }, dataDir)
    const result = await mergeArchiveCandles(key, archive, {}, dataDir)
    expect(result.volumeMismatches).toEqual([Date.UTC(2021, 0, 11)])
    expect(result.added).toBe(11)
    const after = await readStoredRows(key, undefined, dataDir)
    expect(after.slice(0, 20)).toEqual(rest.slice(0, 20)) // stored bars untouched
    expect(after.slice(20)).toEqual(archive.slice(20))
  })

  it('merges identical overlaps without touching stored bars and adds only new bars', async () => {
    const archive = dailyCandles(Date.UTC(2019, 11, 1), 80) // Dec 2019 → mid-Feb 2020
    const rest = archive.slice(31, 71) // the REST store already holds 2020-01-01 … 2020-02-09
    await mergeCandles(key, rest, { source: 'binance:rest' }, dataDir)
    const before = await readStoredRows(key, undefined, dataDir)
    const result = await mergeArchiveCandles(
      key,
      archive,
      { coveredFrom: Date.UTC(2017, 7, 1) },
      dataDir,
    )
    const after = await readStoredRows(key, undefined, dataDir)
    expect(result.overlap).toBe(40)
    expect(result.added).toBe(40)
    // Every bar that was stored before is still there, unchanged.
    const byTime = new Map(after.map((c) => [c.openTime, c]))
    for (const c of before) expect(byTime.get(c.openTime)).toEqual(c)
    expect(after).toHaveLength(80)
    const m = await readManifest(key, dataDir)
    expect(m?.source).toBe(`binance:rest + ${ARCHIVE_SOURCE_LABEL}`)
    expect(m?.coveredFrom).toBe(Date.UTC(2017, 7, 1))
  })

  it('refuses to merge when an overlapping bar has other prices, and writes nothing', async () => {
    const rest = dailyCandles(Date.UTC(2020, 0, 1), 10)
    await mergeCandles(key, rest, { source: 'binance:rest' }, dataDir)
    const archive = dailyCandles(Date.UTC(2020, 0, 1), 20)
    archive[5] = { ...archive[5], close: archive[5].close + 0.01 }
    await expect(mergeArchiveCandles(key, archive, {}, dataDir)).rejects.toThrow(
      OverlapMismatchError,
    )
    expect(await readStoredRows(key, undefined, dataDir)).toEqual(rest)
  })

  function fakeArchive(
    months: Record<string, Candle[]>,
    opts: { micro?: string[]; badChecksum?: string } = {},
  ) {
    const etags: Record<string, string> = Object.fromEntries(
      Object.keys(months).map((m) => [m, 'e1']),
    )
    const zips: Record<string, Buffer> = {}
    const build = () => {
      for (const [month, candles] of Object.entries(months)) {
        zips[month] = makeZip(
          `TESTUSDT-1d-${month}.csv`,
          csvRows(candles, opts.micro?.includes(month)),
        )
      }
    }
    build()
    const fake = rawFetch((url) => {
      if (url.hostname.startsWith('s3')) {
        return {
          body: listingXml({
            keys: Object.keys(months).flatMap((m) => [
              {
                key: `data/spot/monthly/klines/TESTUSDT/1d/TESTUSDT-1d-${m}.zip`,
                size: zips[m].length,
                etag: etags[m],
              },
              {
                key: `data/spot/monthly/klines/TESTUSDT/1d/TESTUSDT-1d-${m}.zip.CHECKSUM`,
                size: 89,
              },
            ]),
          }),
        }
      }
      const m = /TESTUSDT-1d-(\d{4}-\d{2})\.zip(\.CHECKSUM)?$/.exec(url.pathname)
      if (!m || !zips[m[1]]) return { status: 404, body: 'not found' }
      if (m[2]) {
        const hash = m[1] === opts.badChecksum ? 'f'.repeat(64) : sha256Hex(zips[m[1]])
        return { body: `${hash}  TESTUSDT-1d-${m[1]}.zip\n` }
      }
      return { body: zips[m[1]] }
    })
    return { fake, etags, months, rebuild: build }
  }

  it('downloads every month once, verifies it, and resumes from the ledger', async () => {
    const jan = dailyCandles(Date.UTC(2025, 0, 1), 31)
    const feb = dailyCandles(Date.UTC(2025, 1, 1), 28, 200)
    const arch = fakeArchive({ '2025-01': jan, '2025-02': feb }, { micro: ['2025-02'] })
    const client = http(arch.fake.fetch)
    const first = await downloadArchiveSeries({
      symbol: 'TESTUSDT',
      interval: '1d',
      start: Date.UTC(2017, 7, 1),
      http: client,
      dataDir,
    })
    expect(first).toMatchObject({
      listed: 2,
      downloaded: 2,
      skipped: 0,
      added: 59,
      microsecondFiles: 1,
    })
    expect(await readStoredRows(key, undefined, dataDir)).toEqual([...jan, ...feb])
    const ledger = await readLedger(key, dataDir)
    expect(Object.keys(ledger.months)).toEqual(['2025-01', '2025-02'])
    expect(
      JSON.parse(
        await readFile(
          path.join(dataDir, 'candles/binance/TESTUSDT/1d/archive-ledger.json'),
          'utf8',
        ),
      ).version,
    ).toBe(1)

    // Second run: one listing request, no file requests.
    const n = arch.fake.urls.length
    const second = await downloadArchiveSeries({
      symbol: 'TESTUSDT',
      interval: '1d',
      start: Date.UTC(2017, 7, 1),
      http: client,
      dataDir,
    })
    expect(second).toMatchObject({ listed: 2, downloaded: 0, skipped: 2, added: 0 })
    expect(arch.fake.urls.length - n).toBe(1)

    // A re-published month (new ETag) is fetched again; identical bars merge as a no-op.
    arch.etags['2025-02'] = 'e2'
    const third = await downloadArchiveSeries({
      symbol: 'TESTUSDT',
      interval: '1d',
      start: Date.UTC(2017, 7, 1),
      http: client,
      dataDir,
    })
    expect(third).toMatchObject({ downloaded: 1, skipped: 1, added: 0, overlap: 28 })
  })

  it('fails the whole symbol on a bad CHECKSUM and stores nothing', async () => {
    const arch = fakeArchive(
      {
        '2025-01': dailyCandles(Date.UTC(2025, 0, 1), 31),
        '2025-02': dailyCandles(Date.UTC(2025, 1, 1), 28),
      },
      { badChecksum: '2025-02' },
    )
    await expect(
      downloadArchiveSeries({
        symbol: 'TESTUSDT',
        interval: '1d',
        start: 0,
        http: http(arch.fake.fetch),
        dataDir,
      }),
    ).rejects.toThrow(ChecksumError)
    expect(await readManifest(key, dataDir)).toBeNull()
  })

  it('replaces negative (wrapped) archive volumes by the REST bar when its prices are identical', async () => {
    const bars = dailyCandles(Date.UTC(2019, 0, 30), 5)
    // BTTUSDT 2019-01-31: the archive's signed 1e-8 count wrapped; REST has the true volume.
    const wrapped = -61596941261.09551
    const stored = bars.map((c, i) =>
      i === 1 ? { ...c, volume: wrapped } : i === 3 ? { ...c, volume: -1 } : c,
    )
    await mergeCandles(key, stored, { source: ARCHIVE_SOURCE_LABEL }, dataDir)
    const rest = bars.map((c, i) =>
      i === 1 ? { ...c, volume: 122870499476 } : i === 3 ? { ...c, close: c.close + 1 } : c,
    )
    const requests: Array<[number, number]> = []
    const source = {
      exchange: 'binance' as const,
      nativeIntervals: ['1d' as const],
      http: new HttpClient({ name: 'test' }),
      async *pages(req: { start: number; end: number }) {
        requests.push([req.start, req.end])
        const candles = rest.filter((c) => c.openTime >= req.start && c.openTime < req.end)
        yield {
          candles,
          windowStart: req.start,
          windowEnd: req.end,
          received: candles.length,
          outOfWindow: 0,
          unclosed: 0,
        }
      },
    }
    const r = await repairNegativeVolumes({ symbol: key.symbol, interval: '1d', source, dataDir })
    expect(r.repaired).toStrictEqual([bars[1].openTime])
    expect(r.failed).toStrictEqual([
      { openTime: bars[3].openTime, reason: 'the REST bar has different prices' },
    ])
    expect(requests).toHaveLength(2)
    const after = await readStoredRows(key, undefined, dataDir)
    expect(after[1]).toStrictEqual({ ...bars[1], volume: 122870499476 })
    expect(after[3].volume).toBe(-1) // left as it was
    expect([after[0], after[2], after[4]]).toStrictEqual([stored[0], stored[2], stored[4]])
    expect((await readManifest(key, dataDir))?.source).toContain(
      'negative archive volumes replaced by the REST bar',
    )
    // Nothing negative → no request.
    const clean = { ...key, symbol: 'CLEANUSDT' }
    await mergeCandles(clean, bars, { source: ARCHIVE_SOURCE_LABEL }, dataDir)
    requests.length = 0
    expect(
      await repairNegativeVolumes({ symbol: 'CLEANUSDT', interval: '1d', source, dataDir }),
    ).toStrictEqual({ repaired: [], failed: [] })
    expect(requests).toHaveLength(0)
  })

  it('fetchArchiveMonth refuses bars outside the file month', async () => {
    const arch = fakeArchive({ '2025-01': dailyCandles(Date.UTC(2025, 1, 1), 3) })
    const file: ArchiveFile = {
      symbol: 'TESTUSDT',
      interval: '1d',
      month: '2025-01',
      key: 'data/spot/monthly/klines/TESTUSDT/1d/TESTUSDT-1d-2025-01.zip',
      url: 'https://data.binance.vision/data/spot/monthly/klines/TESTUSDT/1d/TESTUSDT-1d-2025-01.zip',
      checksumUrl:
        'https://data.binance.vision/data/spot/monthly/klines/TESTUSDT/1d/TESTUSDT-1d-2025-01.zip.CHECKSUM',
      size: 1,
      etag: 'e1',
    }
    await expect(fetchArchiveMonth(http(arch.fake.fetch), file)).rejects.toThrow(/outside 2025-01/)
  })
})
