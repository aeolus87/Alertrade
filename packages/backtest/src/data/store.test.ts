import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INTERVAL_MS, type Candle } from '../types.js'
import { createBinanceSource } from './binance.js'
import { createCoinbaseSource } from './coinbase.js'
import { downloadSeries } from './download.js'
import { binanceResponse, coinbaseResponse, fakeFetch, makeCandles } from './fake-exchange.js'
import { resample } from './resample.js'
import {
  findRepoRoot,
  listSeries,
  loadCandles,
  mergeCandles,
  readManifest,
  readStoredRows,
  resolveDataDir,
  type SeriesKey,
} from './store.js'

const H = INTERVAL_MS['1h']
const D = INTERVAL_MS['1d']
const noSleep = async () => {}
const BTC_1H: SeriesKey = { exchange: 'binance', symbol: 'BTCUSDT', interval: '1h' }

let dataDir: string

beforeEach(async () => {
  dataDir = await mkdtemp(path.join(tmpdir(), 'alertrade-data-'))
  vi.stubEnv('ALERTRADE_DATA_DIR', dataDir)
  vi.stubGlobal('fetch', () => {
    throw new Error('network access is disabled in tests')
  })
})
afterEach(async () => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  await rm(dataDir, { recursive: true, force: true })
})

/** A fake Binance whose history grows as the test clock advances. */
function fakeBinance(listing: number, totalBars: number, intervalMs: number) {
  const all = makeCandles(listing, totalBars, intervalMs)
  const clock = { now: listing }
  const fake = fakeFetch((url) =>
    binanceResponse(
      all.filter((c) => c.openTime < clock.now),
      url,
      intervalMs,
    ),
  )
  const source = createBinanceSource({ fetch: fake.fetch, sleep: noSleep, now: () => clock.now })
  return { all, clock, fake, source }
}

describe('candle store', () => {
  it('resolves the data dir from ALERTRADE_DATA_DIR and finds the repo root', () => {
    expect(resolveDataDir()).toBe(dataDir)
    expect(resolveDataDir('relative/dir')).toBe(path.resolve('relative/dir'))
    const here = path.dirname(fileURLToPath(import.meta.url)) // packages/backtest/src/data
    expect(findRepoRoot(here)).toBe(path.resolve(here, '../../../..'))
    expect(findRepoRoot(path.parse(here).root)).toBeNull()
  })

  it('round-trips candles across year files with compact rows and a manifest', async () => {
    const start = Date.UTC(2019, 11, 31, 20)
    const bars = makeCandles(start, 9, H) // 2019-12-31 20:00 … 2020-01-01 04:00
    const { added, manifest } = await mergeCandles(BTC_1H, bars, {
      source: 'test',
      coveredFrom: start - D,
    })
    expect(added).toBe(9)
    expect(manifest).toMatchObject({
      exchange: 'binance',
      symbol: 'BTCUSDT',
      interval: '1h',
      first: start,
      last: start + 8 * H,
      bars: 9,
      source: 'test',
      coveredFrom: start - D,
    })

    const dir = path.join(dataDir, 'candles', 'binance', 'BTCUSDT', '1h')
    expect((await readdir(dir)).sort()).toEqual(['2019.json', '2020.json', 'manifest.json'])
    expect(JSON.parse(await readFile(path.join(dir, '2019.json'), 'utf8'))).toEqual(
      bars.slice(0, 4).map((c) => [c.openTime, c.open, c.high, c.low, c.close, c.volume]),
    )
    expect(await readManifest(BTC_1H)).toEqual(manifest)

    expect(await loadCandles(BTC_1H)).toEqual(bars)
    expect(await loadCandles({ ...BTC_1H, start: '2020-01-01', end: start + 7 * H })).toEqual(
      bars.slice(4, 7),
    )
    expect(
      await loadCandles({ ...BTC_1H, start: '2019-12-31T22:00', end: '2020-01-01T01:00Z' }),
    ).toEqual(bars.slice(2, 5))

    // Re-merging overlapping bars de-duplicates; the incoming bar wins.
    const again = await mergeCandles(
      BTC_1H,
      [{ ...bars[8], close: 999 }, ...makeCandles(start + 9 * H, 1, H)],
      { source: 'test' },
    )
    expect(again.added).toBe(1)
    expect(again.manifest.bars).toBe(10)
    const loaded = await loadCandles(BTC_1H)
    expect(loaded).toHaveLength(10)
    expect(loaded[8].close).toBe(999)
    expect(await listSeries()).toEqual([{ key: BTC_1H, manifest: again.manifest }])
  })

  it('downloads incrementally: resumes after the last stored bar', async () => {
    const listing = Date.UTC(2020, 7, 11)
    const ex = fakeBinance(listing, 3000, H)
    ex.clock.now = listing + 2000 * H + 10 * 60_000

    const first = await downloadSeries({
      ...BTC_1H,
      start: '2020-01-01',
      source: ex.source,
      now: () => ex.clock.now,
    })
    expect(first.added).toBe(2000)
    expect(first.manifest).toMatchObject({
      first: listing,
      last: listing + 1999 * H,
      bars: 2000,
      coveredFrom: Date.UTC(2020, 0, 1),
    })
    expect(first.manifest?.source).toBe('binance:data-api.binance.vision/api/v3/klines')
    expect(ex.fake.urls).toHaveLength(3)

    ex.clock.now += 10 * H
    const second = await downloadSeries({
      ...BTC_1H,
      start: '2020-01-01',
      source: ex.source,
      now: () => ex.clock.now,
    })
    expect(second.added).toBe(10)
    expect(second.requests).toBe(1)
    expect(Number(ex.fake.urls[3].searchParams.get('startTime'))).toBe(listing + 2000 * H)
    expect(second.manifest).toMatchObject({ first: listing, last: listing + 2009 * H, bars: 2010 })

    // Nothing new has closed: one request, nothing written, and no backfill probe before the listing.
    const third = await downloadSeries({
      ...BTC_1H,
      start: '2020-01-01',
      source: ex.source,
      now: () => ex.clock.now,
    })
    expect(third.added).toBe(0)
    expect(third.requests).toBe(1)
    expect(await loadCandles(BTC_1H)).toEqual(ex.all.slice(0, 2010))
  })

  it('backfills once when asked for an earlier start, keeping the store contiguous', async () => {
    const listing = Date.UTC(2021, 0, 1)
    const ex = fakeBinance(listing, 500, D)
    ex.clock.now = listing + 400 * D
    await downloadSeries({
      ...BTC_1H,
      interval: '1d',
      start: listing + 300 * D,
      source: ex.source,
      now: () => ex.clock.now,
    })
    const key = { ...BTC_1H, interval: '1d' as const }
    expect((await readManifest(key))?.first).toBe(listing + 300 * D)

    const back = await downloadSeries({
      ...key,
      start: '2020-06-01',
      end: listing + 10 * D,
      source: ex.source,
      now: () => ex.clock.now,
    })
    expect(back.added).toBe(300)
    const backfillUrl = ex.fake.urls[1]
    expect(Number(backfillUrl.searchParams.get('startTime'))).toBe(Date.UTC(2020, 5, 1))
    expect(Number(backfillUrl.searchParams.get('endTime'))).toBe(listing + 300 * D - 1)
    expect(back.manifest).toMatchObject({
      first: listing,
      last: listing + 399 * D,
      bars: 400,
      coveredFrom: Date.UTC(2020, 5, 1),
    })

    const requestsBefore = ex.fake.urls.length
    const again = await downloadSeries({
      ...key,
      start: '2020-06-01',
      source: ex.source,
      now: () => ex.clock.now,
    })
    // coveredFrom remembers the backfill, and no new bar has closed: no request at all.
    expect(ex.fake.urls.length - requestsBefore).toBe(0)
    expect(again.added).toBe(0)
    expect(await loadCandles(key)).toEqual(ex.all.slice(0, 400))
  })

  it('keeps flushed pages when a download fails midway, and resumes from them', async () => {
    const listing = Date.UTC(2022, 0, 1)
    const all = makeCandles(listing, 2500, H)
    const now = listing + 2500 * H
    let failThirdPage = true
    const fake = fakeFetch((url, call) =>
      failThirdPage && call === 3
        ? { status: 400, body: { msg: 'boom' } }
        : binanceResponse(all, url, H),
    )
    const source = createBinanceSource({ fetch: fake.fetch, sleep: noSleep, now: () => now })
    const opts = { ...BTC_1H, start: listing, source, now: () => now, flushEveryBars: 1000 }

    await expect(downloadSeries(opts)).rejects.toThrow(/HTTP 400/)
    expect(await readManifest(BTC_1H)).toMatchObject({
      first: listing,
      last: listing + 1999 * H,
      bars: 2000,
    })

    failThirdPage = false
    const resumed = await downloadSeries(opts)
    expect(resumed.added).toBe(500)
    expect(Number(fake.urls[3].searchParams.get('startTime'))).toBe(listing + 2000 * H)
    expect(await loadCandles(BTC_1H)).toEqual(all)
  })

  it('builds coinbase 4h by downloading 1h and resampling complete buckets', async () => {
    const t0 = Date.UTC(2016, 11, 1)
    const hours = makeCandles(t0, 30, H).filter((_, i) => i !== 13) // 13:00 missing → 12:00 bucket incomplete
    const now = t0 + 30 * H + 5 * 60_000
    const fake = fakeFetch((url) => coinbaseResponse(hours, url))
    const source = createCoinbaseSource({ fetch: fake.fetch, sleep: noSleep, now: () => now })

    const result = await downloadSeries({
      exchange: 'coinbase',
      symbol: 'BTC-USD',
      interval: '4h',
      start: '2016-12-01',
      source,
      now: () => now,
    })

    expect(result.derivedFrom).toBe('1h')
    expect(result.droppedBuckets).toBe(1)
    expect(fake.urls.every((u) => u.searchParams.get('granularity') === '3600')).toBe(true)
    const stored1h = await loadCandles({ exchange: 'coinbase', symbol: 'BTCUSD', interval: '1h' })
    expect(stored1h).toEqual(hours)
    const stored4h = await loadCandles({ exchange: 'coinbase', symbol: 'BTCUSD', interval: '4h' })
    expect(stored4h.map((c) => (c.openTime - t0) / H)).toEqual([0, 4, 8, 16, 20, 24])
    expect(stored4h).toEqual(resample(hours, '1h', '4h'))
    expect(result.manifest).toMatchObject({ source: 'resampled:coinbase:1h', bars: 6 })
  })

  it('resamples on the fly when only a finer interval is stored', async () => {
    const t0 = Date.UTC(2024, 0, 1) // a Monday
    const hours = makeCandles(t0, 24 * 15, H)
    await mergeCandles(BTC_1H, hours, { source: 'test' })

    const fourH = await loadCandles({
      ...BTC_1H,
      interval: '4h',
      start: t0 + 6 * H,
      end: t0 + 24 * H,
    })
    expect(fourH.map((c) => (c.openTime - t0) / H)).toEqual([8, 12, 16, 20])
    expect(fourH[0]).toEqual({
      openTime: t0 + 8 * H,
      open: 108,
      high: 113,
      low: 107,
      close: 112,
      volume: 18 + 19 + 20 + 21,
    })

    const daily = await loadCandles({ ...BTC_1H, interval: '1d' })
    expect(daily).toHaveLength(15)
    const weekly = await loadCandles({ ...BTC_1H, interval: '1w' })
    expect(weekly.map((c) => new Date(c.openTime).toISOString())).toEqual([
      '2024-01-01T00:00:00.000Z',
      '2024-01-08T00:00:00.000Z',
    ])
    expect(weekly[1].volume).toBe(daily.slice(7, 14).reduce((sum, c) => sum + c.volume, 0))

    await expect(loadCandles({ ...BTC_1H, interval: '1h', symbol: 'ETHUSDT' })).rejects.toThrow(
      /No stored candles for binance ETHUSDT 1h/,
    )
    await expect(loadCandles({ ...BTC_1H, interval: '4h', allowResample: false })).rejects.toThrow(
      /No stored candles/,
    )
  })

  it('fails loudly on a corrupt year file and exposes raw rows to the checker', async () => {
    await mergeCandles(BTC_1H, makeCandles(Date.UTC(2024, 0, 1), 3, H), { source: 'test' })
    const file = path.join(dataDir, 'candles', 'binance', 'BTCUSDT', '1h', '2024.json')
    const rows = JSON.parse(await readFile(file, 'utf8')) as number[][]
    await writeFile(file, JSON.stringify([...rows, rows[1]]))
    const raw = await readStoredRows(BTC_1H)
    expect(raw.map((c: Candle) => c.openTime)).toEqual([
      rows[0][0],
      rows[1][0],
      rows[2][0],
      rows[1][0],
    ])
    expect(await loadCandles(BTC_1H)).toHaveLength(3)

    await writeFile(file, JSON.stringify([[1, 2, 3]]))
    await expect(loadCandles(BTC_1H)).rejects.toThrow(/Corrupt candle file .*2024\.json: row 0/)
  })
})
