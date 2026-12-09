/**
 * READ-ONLY backtest results API. Serves files written by `pnpm backtest run`; there is deliberately
 * no endpoint that runs a backtest or writes anything.
 *
 *   GET /backtests                      run summaries, newest first
 *   GET /backtests/:strategyId/:runId   full RunResult (equity downsampled when large) + report.md
 *
 * Both carry the strategy's latest `pnpm backtest validate` verdict (results/<id>/validate-*), or
 * null when it has never been validated; validate-* folders are never listed as runs.
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import { Type } from '@sinclair/typebox'
import {
  isSafeSegment,
  listRuns,
  publicErrorMessage,
  readRun,
  resolveResultsDir,
  RunReadError,
  type RunDetail,
} from './services/backtests/index.js'

const ErrorSchema = Type.Object({ error: Type.String() })

const RunSummarySchema = Type.Object({
  strategyId: Type.String(),
  runId: Type.String(),
  exchange: Type.String(),
  symbols: Type.Array(Type.String()),
  interval: Type.String(),
  start: Type.String(),
  end: Type.String(),
  trades: Type.Number(),
  expectancyR: Type.Number(),
  expectancyCI95: Type.Tuple([Type.Number(), Type.Number()]),
  totalR: Type.Number(),
  maxDrawdownPct: Type.Number(),
  maxDrawdownR: Type.Number(),
  profitFactorR: Type.Number(),
  winRate: Type.Number(),
  startedAt: Type.String(),
  validation: Type.Union([
    Type.Null(),
    Type.Object({
      verdict: Type.String(),
      stage: Type.Union([Type.String(), Type.Null()]),
      folder: Type.String(),
      startedAt: Type.Union([Type.String(), Type.Null()]),
      paramsMatch: Type.Union([Type.Boolean(), Type.Null()]),
    }),
  ]),
})

const RunListSchema = Type.Object({
  runs: Type.Array(RunSummarySchema),
  unreadable: Type.Array(
    Type.Object({ strategyId: Type.String(), runId: Type.String(), error: Type.String() }),
  ),
})

export interface BacktestRoutesOptions {
  /** Overrides $ALERTRADE_RESULTS_DIR / <repo root>/results (tests). */
  resultsDir?: string
}

export const backtestRoutes: FastifyPluginAsyncTypebox<BacktestRoutesOptions> = async (
  fastify,
  opts,
) => {
  const resultsDir = () => opts.resultsDir ?? resolveResultsDir()

  fastify.get(
    '/backtests',
    { schema: { response: { 200: RunListSchema, 500: ErrorSchema } } },
    async (request, reply) => {
      const dir = resultsDir()
      try {
        return await listRuns(dir)
      } catch (err) {
        request.log.error(err)
        return reply
          .status(500)
          .send({ error: publicErrorMessage(err, { '<results>': dir }) || 'Failed to list runs' })
      }
    },
  )

  fastify.get(
    '/backtests/:strategyId/:runId',
    {
      schema: {
        params: Type.Object({ strategyId: Type.String(), runId: Type.String() }),
        // Open 200 schema (values go through JSON.stringify): the RunResult passes through as stored.
        response: {
          200: Type.Unsafe<RunDetail>({ type: 'object', additionalProperties: true }),
          400: ErrorSchema,
          404: ErrorSchema,
          500: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const { strategyId, runId } = request.params
      if (!isSafeSegment(strategyId) || !isSafeSegment(runId)) {
        return reply.status(400).send({ error: 'Invalid strategy or run id' })
      }
      const dir = resultsDir()
      try {
        const run = await readRun(dir, strategyId, runId)
        if (!run) return reply.status(404).send({ error: 'Run not found' })
        return run
      } catch (err) {
        if (err instanceof RunReadError) return reply.status(500).send({ error: err.message })
        request.log.error(err)
        return reply
          .status(500)
          .send({ error: publicErrorMessage(err, { '<results>': dir }) || 'Failed to read run' })
      }
    },
  )
}
