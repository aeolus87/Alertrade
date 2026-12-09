import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import websocket from '@fastify/websocket'
import { Type } from '@sinclair/typebox'
import { marketRoutes } from './market-routes.js'
import { authRoutes } from './auth-routes.js'
import { paperTradeRoutes } from './paper-trade-routes.js'
import { backtestRoutes } from './backtest-routes.js'
import { botRoutes } from './bot-routes.js'
import { attachMarketGateway } from './ws/market-gateway.js'

const HealthResponseSchema = Type.Object({
  status: Type.Literal('ok'),
  timestamp: Type.String(),
})

export const apiRoutes: FastifyPluginAsyncTypebox<{ jwtSecret: string }> = async (
  fastify,
  opts,
) => {
  await fastify.register(websocket)

  fastify.get(
    '/health',
    {
      schema: {
        response: {
          200: HealthResponseSchema,
        },
      },
    },
    async () => ({
      status: 'ok' as const,
      timestamp: new Date().toISOString(),
    }),
  )

  await fastify.register(marketRoutes)
  await fastify.register(authRoutes, { jwtSecret: opts.jwtSecret })
  await fastify.register(paperTradeRoutes, { jwtSecret: opts.jwtSecret })
  // Read-only views of local backtest results and paper bots (empty lists when the dirs are absent).
  await fastify.register(backtestRoutes)
  await fastify.register(botRoutes)

  fastify.get('/ws/market', { websocket: true }, (socket) => {
    attachMarketGateway(socket)
  })
}
