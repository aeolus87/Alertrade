import type { FastifyPluginAsync } from 'fastify'

const WINDOW_MS = 60_000
const MAX_REQUESTS = 120

const buckets = new Map<string, { count: number; resetAt: number }>()

function clientKey(ip: string): string {
  return ip || 'unknown'
}

export function resetMarketApiRateLimit(): void {
  buckets.clear()
}

export const marketApiRateLimit: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('preHandler', async (request, reply) => {
    const key = clientKey(request.ip)
    const now = Date.now()
    let bucket = buckets.get(key)

    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + WINDOW_MS }
      buckets.set(key, bucket)
    }

    bucket.count++
    if (bucket.count > MAX_REQUESTS) {
      reply.header('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)))
      return reply.status(429).send({ error: 'Too many market API requests — try again shortly' })
    }
  })
}
