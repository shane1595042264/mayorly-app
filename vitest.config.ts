import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@core': resolve('src/core') } },
  // The limit is for a test that hangs. One that takes a second here can take six on a busy Windows runner, and a
  // release waits for all of them (dist.yml).
  // Every state that goes into reduce() is frozen, since it shares what is over with the one before (reducer.ts, draft).
  test: { include: ['src/**/*.test.ts'], testTimeout: 20_000, setupFiles: ['./src/core/frozen.setup.ts'] },
})
