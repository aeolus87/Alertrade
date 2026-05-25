import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import { Type } from '@sinclair/typebox'
import type { FastifyRequest } from 'fastify'
import {
  addToWatchlist,
  createUser,
  getPreferences,
  getUserById,
  getWatchlist,
  removeFromWatchlist,
  signToken,
  updatePreferences,
  verifyToken,
  verifyUser,
  type UserPreferences,
} from './auth.js'
import { getDb } from './db.js'

const UserSchema = Type.Object({
  id: Type.String(),
  email: Type.String(),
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

export function extractUserId(request: FastifyRequest, jwtSecret: string): string | null {
  const auth = request.headers.authorization
  if (!auth?.startsWith('Bearer ')) return null
  const payload = verifyToken(auth.slice(7), jwtSecret)
  return payload?.sub ?? null
}

export const authRoutes: FastifyPluginAsyncTypebox<{ jwtSecret: string }> = async (fastify, opts) => {
  fastify.post(
    '/auth/register',
    {
      schema: {
        body: Type.Object({
          email: Type.String({ format: 'email' }),
          password: Type.String({ minLength: 6 }),
        }),
        response: {
          200: Type.Object({ user: UserSchema, token: Type.String() }),
          400: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!mongoAvailable()) {
        return reply.status(503).send({ error: 'Auth requires MongoDB — set MONGODB_URI' })
      }
      try {
        const user = await createUser(request.body.email, request.body.password)
        const token = signToken({ sub: user.id, email: user.email }, opts.jwtSecret)
        return { user, token }
      } catch (err) {
        return reply.status(400).send({
          error: err instanceof Error ? err.message : 'Registration failed',
        })
      }
    },
  )

  fastify.post(
    '/auth/login',
    {
      schema: {
        body: Type.Object({
          email: Type.String({ format: 'email' }),
          password: Type.String(),
        }),
        response: {
          200: Type.Object({ user: UserSchema, token: Type.String() }),
          401: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!mongoAvailable()) {
        return reply.status(503).send({ error: 'Auth requires MongoDB — set MONGODB_URI' })
      }
      const user = await verifyUser(request.body.email, request.body.password)
      if (!user) return reply.status(401).send({ error: 'Invalid credentials' })
      const token = signToken({ sub: user.id, email: user.email }, opts.jwtSecret)
      return { user, token }
    },
  )

  fastify.get(
    '/auth/me',
    {
      schema: {
        response: {
          200: UserSchema,
          401: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!mongoAvailable()) {
        return reply.status(503).send({ error: 'Auth requires MongoDB' })
      }
      const userId = extractUserId(request, opts.jwtSecret)
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' })
      const user = await getUserById(userId)
      if (!user) return reply.status(401).send({ error: 'Unauthorized' })
      return user
    },
  )

  fastify.get(
    '/watchlist',
    {
      schema: {
        response: {
          200: Type.Object({ symbols: Type.Array(Type.String()) }),
          401: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!mongoAvailable()) {
        return reply.status(503).send({ error: 'Watchlist requires MongoDB' })
      }
      const userId = extractUserId(request, opts.jwtSecret)
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' })
      const symbols = await getWatchlist(userId)
      return { symbols }
    },
  )

  fastify.post(
    '/watchlist/:symbol',
    {
      schema: {
        params: Type.Object({ symbol: Type.String() }),
        response: {
          200: Type.Object({ symbols: Type.Array(Type.String()) }),
          401: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!mongoAvailable()) {
        return reply.status(503).send({ error: 'Watchlist requires MongoDB' })
      }
      const userId = extractUserId(request, opts.jwtSecret)
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' })
      const symbols = await addToWatchlist(userId, request.params.symbol)
      return { symbols }
    },
  )

  fastify.delete(
    '/watchlist/:symbol',
    {
      schema: {
        params: Type.Object({ symbol: Type.String() }),
        response: {
          200: Type.Object({ symbols: Type.Array(Type.String()) }),
          401: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!mongoAvailable()) {
        return reply.status(503).send({ error: 'Watchlist requires MongoDB' })
      }
      const userId = extractUserId(request, opts.jwtSecret)
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' })
      const symbols = await removeFromWatchlist(userId, request.params.symbol)
      return { symbols }
    },
  )

  const PrefsSchema = Type.Object({
    defaultChartInterval: Type.String(),
    showFvgs: Type.Boolean(),
    unmitigatedOnly: Type.Boolean(),
    showSr: Type.Boolean(),
    showHtfFvgs: Type.Boolean(),
    useTouchSpan: Type.Boolean(),
    pageLimit: Type.Number(),
    defaultLadderEntries: Type.Union([
      Type.Literal(2),
      Type.Literal(3),
      Type.Literal(4),
      Type.Literal(5),
    ]),
    defaultRiskBudget: Type.Number(),
    defaultLeverage: Type.Number(),
    showOrderBlocks: Type.Boolean(),
    fvgMitigationMode: Type.Union([Type.Literal('wick'), Type.Literal('ce50')]),
  })

  fastify.get(
    '/preferences',
    {
      schema: {
        response: {
          200: PrefsSchema,
          401: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!mongoAvailable()) {
        return reply.status(503).send({ error: 'Preferences require MongoDB' })
      }
      const userId = extractUserId(request, opts.jwtSecret)
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' })
      return await getPreferences(userId)
    },
  )

  fastify.patch(
    '/preferences',
    {
      schema: {
        body: Type.Partial(PrefsSchema),
        response: {
          200: PrefsSchema,
          401: ErrorSchema,
          503: ErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!mongoAvailable()) {
        return reply.status(503).send({ error: 'Preferences require MongoDB' })
      }
      const userId = extractUserId(request, opts.jwtSecret)
      if (!userId) return reply.status(401).send({ error: 'Unauthorized' })
      return await updatePreferences(userId, request.body as Partial<UserPreferences>)
    },
  )
}
