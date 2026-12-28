import { serve, type ServerType } from '@hono/node-server'
import { app } from './app.js'
import { dropOldReports } from './ais.js'
import { dropOldCrashes } from './crash.js'
import { migrateWithRetry, pool } from './db.js'
import { watchFaults } from './faults.js'
import { startFeedback } from './feedback.js'
import { dropUnnamedFiles } from './files.js'
import { commitOf } from './health.js'
import { letGo } from './live.js'
import { dropOldSessions } from './sessions.js'
import { startPush } from './push.js'
import { startPocket } from './pocket.js'

let server: ServerType | null = null

// A deploy sends SIGTERM: stop taking requests, answer the devices held waiting, let the rest in flight
// finish, close the pool. An error nothing caught ends the same way, only that it is a failure to whoever looks (`code`).
let stopping = false
const stop = (why: string, code = 0) => {
  if (stopping) return
  stopping = true
  console.log(`[api] ${why}: shutting down`)
  setTimeout(() => process.exit(code), 10_000).unref()
  if (!server) return void process.exit(code)
  const running = server
  letGo()
  running.close(() => {
    void pool.end().finally(() => process.exit(code))
  })
  // A connection answered after close() is kept open for its next request, seconds the server need not wait.
  if ('closeIdleConnections' in running) setInterval(() => running.closeIdleConnections(), 200).unref()
}
watchFaults(process, stop)
process.on('SIGTERM', () => stop('SIGTERM'))
process.on('SIGINT', () => stop('SIGINT'))

const port = Number(process.env.PORT ?? 8080)
await migrateWithRetry()
server = serve({ fetch: app.fetch, port, hostname: '0.0.0.0' }, (info) => {
  console.log(`[api] mayorly-api listening on ${info.port}, commit ${commitOf() ?? 'unknown'}`)
})
void startFeedback()
void startPush()
void startPocket()

const DAY_MS = 86_400_000
const sweep = () => {
  for (const [what, drop] of [['crash', dropOldCrashes], ['auth', dropOldSessions], ['ais', dropOldReports], ['files', dropUnnamedFiles]] as const) drop().catch((err) => console.error(`[${what}] could not drop the old ones:`, err instanceof Error ? err.message : err))
}
sweep()
setInterval(sweep, DAY_MS).unref()
