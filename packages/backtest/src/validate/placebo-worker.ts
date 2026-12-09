/**
 * worker_threads entry for placebo batches (see placebo-pool.ts). Receives the workload once via
 * workerData (candles in SharedArrayBuffers), then answers { id, jobs } messages with { id, runs }.
 */
import { parentPort, workerData } from 'node:worker_threads'
import {
  runPlaceboJob,
  unpackCandles,
  type PlaceboJob,
  type PlaceboWorkload,
} from './placebo-pool.js'

const workload = workerData as PlaceboWorkload
const candles = unpackCandles(workload.packed)

parentPort?.on('message', (message: { id: number; jobs: PlaceboJob[] }) => {
  try {
    const runs = message.jobs.map((job) => runPlaceboJob(workload, candles, job))
    parentPort?.postMessage({ id: message.id, runs })
  } catch (err) {
    parentPort?.postMessage({
      id: message.id,
      error: err instanceof Error ? (err.stack ?? err.message) : String(err),
    })
  }
})
