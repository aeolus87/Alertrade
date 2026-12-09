import { z } from 'zod'

const serverEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(4000),
  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
  MONGODB_URI: z.string().min(1).optional(),
  JWT_SECRET: z.string().min(16).default('alertrade-dev-secret-change-me'),
  FMP_API_KEY: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
})

export type ServerEnv = z.infer<typeof serverEnvSchema>

function formatEnvIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length ? issue.path.join('.') : '(root)'
      return `  • ${path}: ${issue.message}`
    })
    .join('\n')
}

export function parseServerEnv(env: NodeJS.ProcessEnv = process.env): ServerEnv {
  const result = serverEnvSchema.safeParse(env)
  if (!result.success) {
    throw new Error(`Invalid server environment:\n${formatEnvIssues(result.error)}`)
  }
  return result.data
}
