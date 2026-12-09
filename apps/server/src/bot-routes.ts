/**
 * READ-ONLY paper-bot API (PAPER trading: simulated fills, no real orders). Serves the files under
 * <dataDir>/paper/<botId>/ through the @alertrade/backtest read API. There is deliberately no
 * endpoint that starts, stops or resets a bot, or writes anything.
 *
 *   GET /bots                   every bot with its status
 *   GET /bots/:id               config, status and closed trades
 *   GET /bots/:id/events?limit  most recent events, newest first (default 100, max 1000)
 */
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import { Type } from '@sinclair/typebox'
import {
  getPaperBot,
  getPaperBotEvents,
  isValidBotId,
  listPaperBots,
  parseEventsLimit,
  publicErrorMessage,
  resolveBotDataDir,
  EVENTS_MAX_LIMIT,
  type PaperBotDetail,
  type PaperBotSummary,
} from './services/backtests/index.js'
import type { BotEvent } from '@alertrade/backtest'

const ErrorSchema = Type.Object({ error: Type.String() })
const IdParams = Type.Object({ id: Type.String() })

export const PAPER_NOTICE = 'PAPER trading: simulated fills, no real orders are ever placed.'

interface PaperEnvelope {
  paperOnly: true
  notice: string
}

// Open 200 schemas (values go through JSON.stringify) so the package's records pass through intact.
const OPEN_OBJECT = { type: 'object', additionalProperties: true }
const BotListResponse = Type.Unsafe<PaperEnvelope & { bots: PaperBotSummary[] }>(OPEN_OBJECT)
const BotDetailResponse = Type.Unsafe<PaperEnvelope & PaperBotDetail>(OPEN_OBJECT)
const BotEventsResponse = Type.Unsafe<
  PaperEnvelope & { botId: string; limit: number; events: BotEvent[] }
>(OPEN_OBJECT)

export interface BotRoutesOptions {
  /** Overrides $ALERTRADE_DATA_DIR / <repo root>/data (tests). */
  dataDir?: string
}

export const botRoutes: FastifyPluginAsyncTypebox<BotRoutesOptions> = async (fastify, opts) => {
  const dataDir = () => opts.dataDir ?? resolveBotDataDir()
  const fail = (err: unknown, dir: string | null, fallback: string) =>
    publicErrorMessage(err, { '<dataDir>': dir }) || fallback

  fastify.get(
    '/bots',
    { schema: { response: { 200: BotListResponse, 500: ErrorSchema } } },
    async (request, reply) => {
      const dir = dataDir()
      try {
        return { paperOnly: true as const, notice: PAPER_NOTICE, bots: await listPaperBots(dir) }
      } catch (err) {
        request.log.error(err)
        return reply.status(500).send({ error: fail(err, dir, 'Failed to list bots') })
      }
    },
  )

  fastify.get(
    '/bots/:id',
    {
      schema: {
        params: IdParams,
        response: { 200: BotDetailResponse, 400: ErrorSchema, 404: ErrorSchema, 500: ErrorSchema },
      },
    },
    async (request, reply) => {
      const { id } = request.params
      if (!isValidBotId(id)) return reply.status(400).send({ error: 'Invalid bot id' })
      const dir = dataDir()
      try {
        const bot = await getPaperBot(dir, id)
        if (!bot) return reply.status(404).send({ error: 'Bot not found' })
        return { paperOnly: true as const, notice: PAPER_NOTICE, ...bot }
      } catch (err) {
        request.log.error(err)
        return reply.status(500).send({ error: fail(err, dir, 'Failed to read bot') })
      }
    },
  )

  fastify.get(
    '/bots/:id/events',
    {
      schema: {
        params: IdParams,
        querystring: Type.Object({ limit: Type.Optional(Type.String()) }),
        response: { 200: BotEventsResponse, 400: ErrorSchema, 404: ErrorSchema, 500: ErrorSchema },
      },
    },
    async (request, reply) => {
      const { id } = request.params
      if (!isValidBotId(id)) return reply.status(400).send({ error: 'Invalid bot id' })
      const limit = parseEventsLimit(request.query.limit)
      if (limit === null) {
        return reply
          .status(400)
          .send({ error: `limit must be a positive integer (capped at ${EVENTS_MAX_LIMIT})` })
      }
      const dir = dataDir()
      try {
        const events = await getPaperBotEvents(dir, id, limit)
        if (!events) return reply.status(404).send({ error: 'Bot not found' })
        return { paperOnly: true as const, notice: PAPER_NOTICE, botId: id, limit, events }
      } catch (err) {
        request.log.error(err)
        return reply.status(500).send({ error: fail(err, dir, 'Failed to read bot events') })
      }
    },
  )
}
