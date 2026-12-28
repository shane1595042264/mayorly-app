import pg from 'pg'
import { SCHEMA } from './schema.js'

// One Postgres pool. The schema is tiny and created on boot; there is no migration
// tool to run. Railway's public proxy presents a self-signed certificate; the private
// network (railway.internal) is already encrypted.

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is required')

export const pool = new pg.Pool({
  connectionString: url,
  max: 5,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  ssl: url.includes('railway.internal') || url.includes('localhost') || url.includes('127.0.0.1') ? undefined : { rejectUnauthorized: false },
})

// A connection that drops while idle is the pool's to replace. Unheard, this event takes the whole API down.
pool.on('error', (err) => console.error('[db] lost an idle connection:', err.message))

/** The schema, created and brought up to date on boot; every statement is safe to run again. */
export async function migrate() {
  await pool.query(SCHEMA)
}

/**
 * Postgres may come up after the app does, or be away for an hour: tried again, further apart each time, for as long as
 * it takes. A server that gave up here would be started again by Railway a few times and then left for dead, and
 * nobody would hear of the database coming back. It takes no request meanwhile, so a deploy whose schema the database
 * refuses never goes live, and the one before it stays.
 */
export async function migrateWithRetry(firstMs = 1_000, mostMs = 60_000) {
  for (let i = 1, wait = firstMs; ; i++, wait = Math.min(wait * 2, mostMs)) {
    try {
      await migrate()
      if (i > 1) console.log(`[db] ready, at the ${i}th try`)
      return
    } catch (err) {
      console.error(`[db] not ready (try ${i}, again in ${wait / 1000} s):`, err instanceof Error ? err.message : err)
      await new Promise((r) => setTimeout(r, wait))
    }
  }
}
