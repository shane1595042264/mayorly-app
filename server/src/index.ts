import { serve, type ServerType } from '@hono/node-server'
import { app } from './app.js'
import { sealAddresses } from './addresses.js'
import { dropOldReports } from './ais.js'
import { dropUnusedClients } from './connector/oauth.js'
import { dropOldCrashes } from './crash.js'
import { migrateWithRetry, pool } from './db.js'
import { startDownloads } from './download.js'
import { watchFaults } from './faults.js'
import { startFeedback } from './feedback.js'
import { dropUnnamedFiles } from './files.js'
import { commitOf } from './health.js'
import { settleHooks, startHooks } from './hooks.js'
import { letGo } from './live.js'
import { sealAnew } from './reseal.js'
import { startHouse } from './house.js'
import { startSale } from './sale.js'
import { dropOldSessions } from './sessions.js'
import { goDown } from './stop.js'
import { startPush } from './push.js'
import { startPocket } from './pocket.js'

let server: ServerType | null = null

// A deploy sends SIGTERM (stop.ts). An error nothing caught ends the same way, only that it is a failure to whoever
// looks (`code`).
let stopping = false
const stop = (why: string, code = 0) => {
  if (stopping) return
  stopping = true
  console.log(`[api] ${why}: shutting down`)
  goDown({ server, letGo, settle: settleHooks, pool, exit: (n) => process.exit(n) }, code)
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
void startHooks()
startSale()
startHouse()
void startDownloads()

const DAY_MS = 86_400_000
const sweep = () => {
  for (const [what, drop] of [['crash', dropOldCrashes], ['auth', dropOldSessions], ['ais', dropOldReports], ['files', dropUnnamedFiles], ['oauth', dropUnusedClients]] as const) drop().catch((err) => console.error(`[${what}] could not drop the old ones:`, err instanceof Error ? err.message : err))
  sealAddresses().then(sealAnew).catch((err) => console.error('[secrets] could not seal what is kept:', err instanceof Error ? err.message : err))
}
sweep()
setInterval(sweep, DAY_MS).unref()
