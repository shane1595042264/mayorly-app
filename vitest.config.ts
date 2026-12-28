import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@core': resolve('src/core') } },
  // The limit is for a test that hangs. CI's Windows machine is several times slower than a desk's: what takes four
  // seconds here ran past twenty there on 2026-12-28, and a release waits for all of them (dist.yml).
  // Every state that goes into reduce() is frozen, since it shares what is over with the one before (reducer.ts, draft).
  test: { include: ['src/**/*.test.ts'], testTimeout: process.env.CI ? 90_000 : 60_000, setupFiles: ['./src/core/frozen.setup.ts'] },
})
