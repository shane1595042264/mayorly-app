import { serve } from '@hono/node-server'
import { app } from './app.js'
import { migrateWithRetry, pool } from './db.js'
import { startFeedback } from './feedback.js'
import { letGo } from './live.js'

const port = Number(process.env.PORT ?? 8080)
await migrateWithRetry()
const server = serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`[api] mayorly-api listening on ${info.port}`)
})
void startFeedback()

// A deploy sends SIGTERM: stop taking requests, answer the devices held waiting, let the rest in flight
// finish, close the pool.
let stopping = false
const stop = (signal: string) => {
  if (stopping) return
  stopping = true
  console.log(`[api] ${signal}: shutting down`)
  letGo()
  server.close(() => {
    void pool.end().finally(() => process.exit(0))
  })
  // A connection answered after close() is kept open for its next request, seconds the server need not wait.
  if ('closeIdleConnections' in server) setInterval(() => server.closeIdleConnections(), 200).unref()
  setTimeout(() => process.exit(0), 10_000).unref()
}
process.on('SIGTERM', () => stop('SIGTERM'))
process.on('SIGINT', () => stop('SIGINT'))
