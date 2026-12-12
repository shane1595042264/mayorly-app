import { PGlite } from '@electric-sql/pglite'
import { SCHEMA } from '../schema.js'

// Postgres in the test process (PGlite, the real server compiled to WebAssembly) behind the few
// calls of pg's Pool the server makes, so the tests run the server's own SQL. One session: the
// tests run one request at a time, so transactions never interleave.

const db = new PGlite()
await db.exec(SCHEMA)

async function query(sql: string, params?: unknown[]) {
  if (!params || params.length === 0) {
    const results = await db.exec(sql)
    return results.at(-1) ?? { rows: [] }
  }
  return db.query(sql, params)
}

export const pool = { query, connect: async () => ({ query, release() {} }) }
export async function migrate() {}
export async function migrateWithRetry() {}
