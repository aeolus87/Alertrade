import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import { Type } from '@sinclair/typebox'
import { randomUUID } from 'node:crypto'
import { cancelPaperTrade, type PaperTradePlan } from '@alertrade/core'
import { extractUserId } from './auth-routes.js'
import { getDb } from './db.js'

const EntrySchema = Type.Object({
  index: Type.Number(),
  price: Type.Number(),
  weight: Type.Number(),
  filled: Type.Boolean(),
  filledAt: Type.Optional(Type.String()),
})

const PlanSchema = Type.Object({
  id: Type.String(),
  symbol: Type.String(),
  exchange: Type.Literal('mexc'),
  mode: Type.Union([Type.Literal('long'), Type.Literal('short')]),
  createdAt: Type.String(),
  chartInterval: Type.String(),
  rangeStart: Type.Number(),
  rangeEnd: Type.Number(),
  stopLoss: Type.Number(),
  takeProfit: Type.Number(),
  entries: Type.Array(EntrySchema),
  riskBudget: Type.Number(),
  leverage: Type.Number(),
  status: Type.String(),
  exitReason: Type.Optional(Type.String()),
  closedAt: Type.Optional(Type.String()),
  bridgeSnapshot: Type.Optional(
    Type.Object({
      confidence: Type.Number(),
      suggestedMode: Type.Optional(Type.Union([Type.Literal('long'), Type.Literal('short')])),
    }),
  ),
})

const CreateSchema = Type.Object({
  symbol: Type.String(),
  exchange: Type.Literal('mexc'),
  mode: Type.Union([Type.Literal('long'), Type.Literal('short')]),
  createdAt: Type.String(),
  chartInterval: Type.String(),
  rangeStart: Type.Number(),
  rangeEnd: Type.Number(),
  stopLoss: Type.Number(),
  takeProfit: Type.Number(),
  entries: Type.Array(EntrySchema),
  riskBudget: Type.Number(),
  leverage: Type.Number(),
  status: Type.String(),
  exitReason: Type.Optional(Type.String()),
  closedAt: Type.Optional(Type.String()),
  bridgeSnapshot: Type.Optional(
    Type.Object({
      confidence: Type.Number(),
      suggestedMode: Type.Optional(Type.Union([Type.Literal('long'), Type.Literal('short')])),
    }),
  ),
})

const ErrorSchema = Type.Object({ error: Type.String() })

function mongoAvailable(): boolean {
  try {
    getDb()
    return true
  } catch {
    return false
  }
}

function collection() {
  return getDb().collection<PaperTradePlan & { userId: string }>('paper_trades')
}

export const paperTradeRoutes: FastifyPluginAsyncTypebox<{ jwtSecret: string }> = async (
  fastify,
  opts,
) => {
  fastify.get(
    '/paper-trades',
    {
      schema: {
        response: {
          200: Type.Object({ trades: Type.Array(PlanSchema) }),
          401: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!mongoAvailable()) {
        return reply.status(503).send({ error: 'Paper trades require MongoDB' })
      }
      const userId = extractUserId(request, opts.jwtSecret)
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' })
      const docs = await collection()
        .find({ userId })
        .sort({ createdAt: -1 })
        .toArray()
      return {
        trades: docs.map(({ userId: _, ...t }) => t),
      }
    },
  )

  fastify.post(
    '/paper-trades',
    {
      schema: {
        body: CreateSchema,
        response: {
          200: PlanSchema,
          401: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!mongoAvailable()) {
        return reply.status(503).send({ error: 'Paper trades require MongoDB' })
      }
      const userId = extractUserId(request, opts.jwtSecret)
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' })
      const id = randomUUID()
      const plan = { ...request.body, id } as PaperTradePlan
      await collection().insertOne({ ...plan, userId })
      return plan
    },
  )

  fastify.get(
    '/paper-trades/:id',
    {
      schema: {
        params: Type.Object({ id: Type.String() }),
        response: {
          200: PlanSchema,
          401: ErrorSchema,
          404: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!mongoAvailable()) {
        return reply.status(503).send({ error: 'Paper trades require MongoDB' })
      }
      const userId = extractUserId(request, opts.jwtSecret)
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' })
      const doc = await collection().findOne({ userId, id: request.params.id })
      if (!doc) return reply.status(404).send({ error: 'Not found' })
      const { userId: _, ...plan } = doc
      return plan
    },
  )

  fastify.patch(
    '/paper-trades/:id',
    {
      schema: {
        params: Type.Object({ id: Type.String() }),
        body: Type.Object({
          status: Type.Optional(Type.String()),
          entries: Type.Optional(Type.Array(EntrySchema)),
          exitReason: Type.Optional(Type.String()),
          closedAt: Type.Optional(Type.String()),
          cancel: Type.Optional(Type.Boolean()),
        }),
        response: {
          200: PlanSchema,
          401: ErrorSchema,
          404: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!mongoAvailable()) {
        return reply.status(503).send({ error: 'Paper trades require MongoDB' })
      }
      const userId = extractUserId(request, opts.jwtSecret)
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' })
      const doc = await collection().findOne({ userId, id: request.params.id })
      if (!doc) return reply.status(404).send({ error: 'Not found' })

      let plan = doc as PaperTradePlan
      if (request.body.cancel) {
        plan = cancelPaperTrade(plan)
      } else {
        plan = { ...plan, ...request.body } as PaperTradePlan
      }

      await collection().updateOne({ userId, id: request.params.id }, { $set: { ...plan, userId } })
      return plan
    },
  )
}
