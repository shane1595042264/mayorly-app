import { pool } from './db.js'
import { tell } from './live.js'
import { stored } from './stored.js'

/** What a change to an account's document comes to: the document to save, or null to leave it as it is, and what to answer. */
export interface Written<T> { doc: Record<string, unknown> | null; result: T }

/**
 * A write made here, for a person who is not at a device (an agent's, or Siri's behind a locked screen): the document
 * read under the account's lock, the change made by `fn`, and the result saved as the next revision, as a device's PUT
 * does, under `writer`. A device that pushes from the revision before gets 409 and merges this one in, so nothing is
 * lost either way. The devices waiting for news of the account are told at once (live.ts).
 */
export async function writeNext<T>(userId: string, writer: string, fn: (raw: unknown, now: number) => Written<T> | Promise<Written<T>>): Promise<T> {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    await db.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId])
    const { rows } = await db.query<{ revision: number; state: unknown }>('SELECT revision, state FROM states WHERE user_id = $1 FOR UPDATE', [userId])
    const cur = rows[0]
    const revision = (cur?.revision ?? 0) + 1
    const { doc, result } = await fn(cur?.state ?? null, Date.now())
    if (doc) {
      await db.query(
        `INSERT INTO states (user_id, revision, state, device, updated_at) VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (user_id) DO UPDATE SET revision = EXCLUDED.revision, state = EXCLUDED.state, device = EXCLUDED.device, updated_at = now()`,
        [userId, revision, stored(doc), writer],
      )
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
