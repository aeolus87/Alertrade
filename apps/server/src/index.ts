import { config } from 'dotenv'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import Fastify from 'fastify'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import { parseServerEnv } from '@alertrade/config'
import { apiRoutes } from './api-routes.js'
import { connectMongo, disconnectMongo } from './db.js'
import { shutdownMexcWsEngine } from './exchanges/mexc/ws/index.js'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
config({ path: path.join(repoRoot, '.env') })

let env: ReturnType<typeof parseServerEnv>
try {
  env = parseServerEnv()
} catch (err) {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
}

const fastify = Fastify({ logger: true }).withTypeProvider<TypeBoxTypeProvider>()

async function start() {
  if (env.MONGODB_URI) {
    await connectMongo(env.MONGODB_URI)
    fastify.log.info('MongoDB connected')
  }

  await fastify.register(cors, {
    origin: env.FRONTEND_URL,
    credentials: true,
  })

  await fastify.register(helmet, { contentSecurityPolicy: false })
  await fastify.register(apiRoutes, { prefix: '/api', jwtSecret: env.JWT_SECRET })

  fastify.addHook('onClose', async () => {
    shutdownMexcWsEngine()
    await disconnectMongo()
  })

  await fastify.listen({ port: env.PORT, host: '0.0.0.0' })
  fastify.log.info(`Server running at http://localhost:${env.PORT}`)
}

start().catch((err) => {
  fastify.log.error(err)
  process.exit(1)
})
