import { pool } from './db.js'
import { STATE_LIMIT, writeDocument, type Db } from './document.js'
import { keepDay } from './history.js'
import { tell } from './live.js'
import { stored } from './stored.js'
import { ToolError } from '../../src/shared/views'

/** What a change to an account's document comes to: the document to save, or null to leave it as it is, and what to answer. */
export interface Written<T> { doc: Record<string, unknown> | null; result: T }

/**
 * Left free by a write made here. A device signs what it pushes and counts the time on its desk, so one whose account
 * stood right at the limit could say nothing more itself, for an agent's note.
 */
const ROOM = 256 * 1024

/** The account's document has no room for what was asked: nothing was written. Its words are for an agent to read. */
export class AccountFull extends ToolError {
  constructor(bytes: number) {
    super(`This account is full: it is ${(bytes / 1024 / 1024).toFixed(1)} MB and Mayorly's server takes ${STATE_LIMIT / 1024 / 1024} MB. Nothing was changed. Emptying the trash or removing an outside calendar makes room.`)
  }
}

/**
 * A write made here, for a person who is not at a device (an agent's, or Siri's behind a locked screen): the document
 * read under the account's lock, the change made by `fn`, and the result saved as the next revision, as a device's PUT
 * does, under `writer`. A device that pushes from the revision before gets 409 and merges this one in, so nothing is
 * lost either way. The devices waiting for news of the account are told at once (live.ts).
 *
 * One that would leave the account past what a device may push is refused (AccountFull), or every device's next push
 * would be. What does not make the document longer goes through at any size, since that is the way out.
 */
export async function writeNext<T>(userId: string, writer: string, fn: (raw: unknown, now: number, db: Db) => Written<T> | Promise<Written<T>>): Promise<T> {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    await db.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId])
    const { rows } = await db.query<{ revision: number; state: unknown; updated_at: Date }>('SELECT revision, state, updated_at FROM states WHERE user_id = $1 FOR UPDATE', [userId])
    const cur = rows[0]
    const revision = (cur?.revision ?? 0) + 1
    const { doc, result } = await fn(cur?.state ?? null, Date.now(), db)
    if (doc) {
      const json = stored(doc)
      const bytes = Buffer.byteLength(json)
      if (bytes > STATE_LIMIT - ROOM && bytes > (await bytesOf(db, userId))) throw new AccountFull(bytes)
      await keepDay(db, userId, cur?.updated_at)
      await writeDocument(db, userId, revision, json, writer)
    }
    await db.query('COMMIT')
    if (doc) tell(userId, revision, null)
    return result
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    db.release()
  }
}

/** How long the document there is now is, as JSON: of one written before that was noted, worked out from it. */
async function bytesOf(db: Db, userId: string): Promise<number> {
  const { rows } = await db.query<{ bytes: number | null; state: string | null }>('SELECT bytes, CASE WHEN bytes IS NULL THEN state::text END AS state FROM states WHERE user_id = $1', [userId])
  return rows[0]?.bytes ?? Buffer.byteLength(JSON.stringify(JSON.parse(rows[0]?.state ?? 'null')))
}
