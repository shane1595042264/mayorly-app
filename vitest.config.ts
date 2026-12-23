import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@core': resolve('src/core') } },
  // The limit is for a test that hangs. One that takes a second here can take six on a busy Windows runner, and a
  // release waits for all of them (dist.yml).
  test: { include: ['src/**/*.test.ts'], testTimeout: 20_000 },
})
