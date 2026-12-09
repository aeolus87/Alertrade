/**
 * Runs placebo backtests in parallel: a pool of worker_threads, each holding the candles once
 * (shared via SharedArrayBuffer, never copied) and running batches of (seed, probability) jobs.
 * Results are returned in job order, and each run is a pure function of its job, so the
 * distribution does not depend on the worker count or scheduling.
 *
 * With 0 workers, or when the compiled worker script is missing (running the TypeScript sources
 * under vitest), the same `runPlaceboJob` runs in-process.
 */
import { existsSync } from 'node:fs'
import { availableParallelism, totalmem } from 'node:os'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'
import { runBacktest } from '../engine/run.js'
import { detectRuin } from '../report/ruin.js'
import type { Candle, EngineConfig, Interval } from '../types.js'
import { MembershipIndex, withUniverse, type MembershipIntervals } from '../universe/gate.js'
import { placeboParams, placeboStrategy, type PlaceboShape } from './placebo-strategy.js'
import { median } from './stats.js'

export interface PlaceboJob {
  seed: number
  probability: number
}

export interface PlaceboRun {
  seed: number
  probability: number
  trades: number
  expectancyR: number
  profitFactorR: number
  totalR: number
  winRate: number
  longShare: number
  medianBarsHeld: number
  wipedOut: boolean
}

export interface PlaceboWorkload {
  shape: PlaceboShape
  interval: Interval
  config: EngineConfig
  start: number
  end: number
  /** Per symbol: rows of [openTime, open, high, low, close, volume], SharedArrayBuffer-backed. */
  packed: Record<string, Float64Array>
  /**
   * Universe membership: when set, placebo entries are gated exactly like the strategy's
   * (`withUniverse`), so both draw entries from the same member bars.
   */
  universe?: MembershipIntervals
}

const FIELDS = 6

export function packCandles(
  data: Readonly<Record<string, readonly Candle[]>>,
): Record<string, Float64Array> {
  const out: Record<string, Float64Array> = {}
  for (const symbol of Object.keys(data)) {
    const candles = data[symbol]
    const arr = new Float64Array(new SharedArrayBuffer(candles.length * FIELDS * 8))
    for (let i = 0, o = 0; i < candles.length; i++, o += FIELDS) {
      const c = candles[i]
      arr[o] = c.openTime
      arr[o + 1] = c.open
      arr[o + 2] = c.high
      arr[o + 3] = c.low
      arr[o + 4] = c.close
      arr[o + 5] = c.volume
    }
    out[symbol] = arr
  }
  return out
}

export function unpackCandles(
  packed: Readonly<Record<string, Float64Array>>,
): Record<string, Candle[]> {
  const out: Record<string, Candle[]> = {}
  for (const symbol of Object.keys(packed)) {
    const arr = packed[symbol]
    const n = arr.length / FIELDS
    const candles: Candle[] = new Array(n)
    for (let i = 0, o = 0; i < n; i++, o += FIELDS) {
      candles[i] = {
        openTime: arr[o],
        open: arr[o + 1],
        high: arr[o + 2],
        low: arr[o + 3],
        close: arr[o + 4],
        volume: arr[o + 5],
      }
    }
    out[symbol] = candles
  }
  return out
}

/** One placebo backtest. Pure: same workload + job → same summary. */
export function runPlaceboJob(
  workload: PlaceboWorkload,
  candles: Readonly<Record<string, readonly Candle[]>>,
  job: PlaceboJob,
): PlaceboRun {
  const placebo = placeboStrategy(workload.interval, workload.shape)
  const result = runBacktest({
    strategy: workload.universe
      ? withUniverse(placebo, new MembershipIndex(workload.universe))
      : placebo,
    params: placeboParams(workload.shape, job.seed, job.probability),
    config: workload.config,
    data: candles,
    start: workload.start,
    end: workload.end,
    // The placebo's data is the strategy run's (already hashed); skip re-hashing per run.
    dataHash: 'placebo',
  })
  const trades = result.trades
  let longs = 0
  for (const t of trades) if (t.side === 'long') longs += 1
  const ruin = detectRuin(
    result.equity,
    workload.config.risk.initialEquity,
    workload.config.risk.riskPct,
  )
  return {
    seed: job.seed,
    probability: job.probability,
    trades: trades.length,
    expectancyR: result.metrics.expectancyR,
    profitFactorR: result.metrics.profitFactorR,
    totalR: result.metrics.totalR,
    winRate: result.metrics.winRate,
    longShare: trades.length ? longs / trades.length : 0,
    medianBarsHeld: median(trades.map((t) => t.barsHeld)),
    wipedOut: ruin.wipedOut,
  }
}

export interface PlaceboRunner {
  /** Worker threads in use (0 = in-process). */
  readonly workers: number
  run(jobs: readonly PlaceboJob[]): Promise<PlaceboRun[]>
  close(): Promise<void>
}

/**
 * Worker count when none is given: one CPU left for the main thread, and at most one worker per
 * 2 GiB of RAM. Placebo runs are memory-bound (each worker holds every candle as JS objects and a
 * run allocates heavily): on an 8 GB, 4P+4E-core Mac, 8 workers swapped and ran 3–4× slower per
 * run than 4 (measured 2026-12-08, TEAM-01 majors 1h).
 */
export function defaultWorkerCount(): number {
  const byMemory = Math.floor(totalmem() / 2 ** 31)
  return Math.max(1, Math.min(availableParallelism() - 1, byMemory))
}

/**
 * Old-generation heap cap per worker. The live set is the candles (~4× their packed size as JS
 * objects) plus one run's state; a run also creates a lot of short-lived garbage, and an uncapped
 * V8 heap lets every worker grow to several hundred MB before collecting, which swaps on an 8 GB
 * machine with 8 workers. The cap makes V8 collect early instead.
 */
export function workerHeapLimitMb(workload: Pick<PlaceboWorkload, 'packed'>): number {
  let bytes = 0
  for (const arr of Object.values(workload.packed)) bytes += arr.byteLength
  return Math.max(256, Math.round((bytes / 1e6) * 8 + 256))
}

const WORKER_URL = new URL('./placebo-worker.js', import.meta.url)

/** True when the compiled worker script exists next to this module (dist/, not src/ under vitest). */
export function workerScriptAvailable(): boolean {
  return existsSync(fileURLToPath(WORKER_URL))
}

export async function createPlaceboRunner(
  workload: PlaceboWorkload,
  workers: number,
): Promise<PlaceboRunner> {
  if (workers <= 0 || !workerScriptAvailable()) return inProcessRunner(workload)
  return WorkerPool.start(workload, workers)
}

function inProcessRunner(workload: PlaceboWorkload): PlaceboRunner {
  const candles = unpackCandles(workload.packed)
  return {
    workers: 0,
    async run(jobs) {
      return jobs.map((job) => runPlaceboJob(workload, candles, job))
    },
    async close() {},
  }
}

interface WorkerReply {
  id: number
  runs?: PlaceboRun[]
  error?: string
}

class WorkerPool implements PlaceboRunner {
  private nextId = 0

  private constructor(private readonly pool: Worker[]) {}

  get workers(): number {
    return this.pool.length
  }

  static async start(workload: PlaceboWorkload, count: number): Promise<WorkerPool> {
    const pool: Worker[] = []
    const resourceLimits = { maxOldGenerationSizeMb: workerHeapLimitMb(workload) }
    for (let i = 0; i < count; i++)
      pool.push(new Worker(WORKER_URL, { workerData: workload, resourceLimits }))
    return new WorkerPool(pool)
  }

  async run(jobs: readonly PlaceboJob[]): Promise<PlaceboRun[]> {
    const out: PlaceboRun[] = new Array(jobs.length)
    if (jobs.length === 0) return out
    // Small chunks keep every worker busy until the end (runs differ in length).
    const chunk = Math.max(1, Math.ceil(jobs.length / (this.pool.length * 6)))
    const queue: Array<{ from: number; jobs: PlaceboJob[] }> = []
    for (let i = 0; i < jobs.length; i += chunk)
      queue.push({ from: i, jobs: jobs.slice(i, i + chunk) })
    await Promise.all(
      this.pool.map(async (worker) => {
        for (let task = queue.shift(); task !== undefined; task = queue.shift()) {
          const runs = await this.send(worker, task.jobs)
          for (let k = 0; k < runs.length; k++) out[task.from + k] = runs[k]
        }
      }),
    )
    return out
  }

  private send(worker: Worker, jobs: PlaceboJob[]): Promise<PlaceboRun[]> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const onMessage = (reply: WorkerReply) => {
        if (reply.id !== id) return
        cleanup()
        if (reply.error !== undefined || reply.runs === undefined)
          reject(new Error(`placebo worker: ${reply.error ?? 'no result'}`))
        else resolve(reply.runs)
      }
      const onError = (err: Error) => {
        cleanup()
        reject(err)
      }
      const onExit = (code: number) => {
        cleanup()
        reject(new Error(`placebo worker exited with code ${code}`))
      }
      const cleanup = () => {
        worker.off('message', onMessage)
        worker.off('error', onError)
        worker.off('exit', onExit)
      }
      worker.on('message', onMessage)
      worker.on('error', onError)
      worker.on('exit', onExit)
      worker.postMessage({ id, jobs })
    })
  }

  async close(): Promise<void> {
    await Promise.all(this.pool.map((w) => w.terminate()))
  }
}
