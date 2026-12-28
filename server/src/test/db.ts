import { PGlite } from '@electric-sql/pglite'
import { applySteps } from '../schema.js'

// Postgres in the test process (PGlite, the real server compiled to WebAssembly) behind the few
// calls of pg's Pool the server makes, so the tests run the server's own SQL. One session, so a
// transaction has it to itself from BEGIN to COMMIT or ROLLBACK, and everything else waits meanwhile.

const db = new PGlite()

async function query(sql: string, params?: unknown[]) {
  if (!params || params.length === 0) {
    const results = await db.exec(sql)
    return results.at(-1) ?? { rows: [] }
  }
  return db.query(sql, params)
}

// As the server does on boot.
await applySteps({ query: query as never })

let last: Promise<unknown> = Promise.resolve()
/** The session's turn: what to call when done with it. */
async function turn(): Promise<() => void> {
  const before = last
  let done!: () => void
  last = new Promise<void>((r) => (done = r))
  await before
  return done
}

async function alone(sql: string, params?: unknown[]) {
  const done = await turn()
  try {
    return await query(sql, params)
  } finally {
    done()
  }
}

export const pool = {
  query: alone,
  async connect() {
    /** Held while this connection has a transaction open. */
    let done: (() => void) | null = null
    const end = () => {
      done?.()
      done = null
    }
    return {
      async query(sql: string, params?: unknown[]) {
        if (!done && !/^\s*BEGIN/i.test(sql)) return alone(sql, params)
        done ??= await turn()
        try {
          return await query(sql, params)
        } finally {
          if (/^\s*(COMMIT|ROLLBACK)/i.test(sql)) end()
        }
      },
      release: end,
    }
  },
}
export async function migrate() {}
export async function migrateWithRetry() {}
