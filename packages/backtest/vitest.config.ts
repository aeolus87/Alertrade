import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Engine/validate end-to-end tests run full backtests; under load (a validate or paper bot
    // running on the same machine) the 5 s default timeout produces false failures.
    testTimeout: 30_000,
  },
})
