import { constants } from 'node:buffer'
import type { Hono } from 'hono'
import { requireAuth, type AuthVars } from './auth.js'
import { pool } from './db.js'
import { answerWith, inTurn, pack, unpack, writeDocument, type Db } from './document.js'

// The last days of an account's document. Every device holds a whole copy, so a server that loses one is filled again
// by the next push; what no device can undo is a document that went wrong and was taken in by all of them. So the first
// write of a day keeps what the day before left, packed, in the same transaction, and one can be put back
// (scripts/history.ts): as a new revision, which the devices hear of like any other, never over anything.
//
// Whoever runs it sees days, revisions and sizes, and nothing of what is in them. The person whose account it is sees
// all of it: Settings, Your data lists the copies and opens one, and puts it back from there as a restored file goes in.

/** So many copies an account has. The oldest goes as one more is kept. */
export const KEPT = 30

/** The day of a moment, by the server's clock in UTC: the same for every account, wherever it is. */
export const dayOf = (at: Date) => at.toISOString().slice(0, 10)

export type Why = 'day' | 'before-restore'

/** Keeps the account's document as it is now, inside the caller's transaction and its lock. */
export async function keepCopy(db: Db, userId: string, why: Why): Promise<void> {
  const { rows } = await db.query<{ revision: number; state: string; updated_at: Date; device: string | null; bytes: number | null }>(
    'SELECT revision, state::text AS state, updated_at, device, bytes FROM states WHERE user_id = $1',
    [userId],
  )
  const cur = rows[0]
  if (!cur) return
  await db.query(
    `INSERT INTO state_history (user_id, revision, day, why, device, bytes, doc, written_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (user_id, revision) DO NOTHING`,
    [userId, cur.revision, dayOf(cur.updated_at), why, cur.device, cur.bytes ?? Buffer.byteLength(cur.state), await pack(cur.state), cur.updated_at],
  )
  await db.query(
    `DELETE FROM state_history WHERE user_id = $1 AND revision NOT IN
       (SELECT revision FROM state_history WHERE user_id = $1 ORDER BY saved_at DESC, revision DESC LIMIT ${KEPT})`,
    [userId],
  )
}

/** Before a write: what the last day left is kept when this one is the first of a new one. */
export async function keepDay(db: Db, userId: string, written: Date | undefined, now = new Date()): Promise<void> {
  if (written && dayOf(written) !== dayOf(now)) await keepCopy(db, userId, 'day')
}

export interface Copy { revision: number; day: string; why: Why; bytes: number; packed: number; device: string | null; writtenAt: Date }

/** What there is of an account, the newest first. */
export async function copiesOf(db: Db, userId: string): Promise<Copy[]> {
  const { rows } = await db.query<{ revision: number; day: string; why: Why; bytes: number; packed: number; device: string | null; written_at: Date }>(
    `SELECT revision, day::text AS day, why, bytes, octet_length(doc) AS packed, device, written_at FROM state_history
     WHERE user_id = $1 ORDER BY saved_at DESC, revision DESC`,
    [userId],
  )
  return rows.map(({ written_at, ...r }) => ({ ...r, writtenAt: written_at }))
}

/** What a copy was, whole: null when there is none of that revision. */
async function docOf(db: Db, userId: string, revision: number): Promise<{ json: string; writtenAt: Date } | null> {
  const { rows } = await db.query<{ doc: Uint8Array; written_at: Date }>('SELECT doc, written_at FROM state_history WHERE user_id = $1 AND revision = $2', [userId, revision])
  // No limit on what comes out: it went in here, and the limit may have been another then.
  return rows[0] ? { json: await unpack(Buffer.from(rows[0].doc), constants.MAX_LENGTH), writtenAt: rows[0].written_at } : null
}

/** The account's own copies for whoever is signed in to it: which there are, and one of them. Neither changes anything. */
export function mountHistory(app: Hono<{ Variables: AuthVars }>) {
  app.get('/sync/history', requireAuth, async (c) => {
    c.header('Cache-Control', 'no-store')
    return c.json({ copies: (await copiesOf(pool, c.get('userId'))).map(({ revision, why, bytes, writtenAt }) => ({ revision, why, bytes, writtenAt })) })
  })
  app.get('/sync/history/:revision', requireAuth, async (c) => {
    const revision = Number(c.req.param('revision'))
    if (!Number.isSafeInteger(revision) || revision < 1) return c.json({ error: 'No such copy' }, 404)
    // As many documents at a time as are written: each may be megabytes once unpacked.
    return inTurn(async () => {
      const copy = await docOf(pool, c.get('userId'), revision)
      if (!copy) return c.json({ error: 'No such copy' }, 404)
      c.header('Cache-Control', 'no-store')
      return answerWith(c, 200, { revision, writtenAt: copy.writtenAt }, copy.json)
    })
  })
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The accounts an id or an email address means: one, none, or two that signed up with the same address. */
export async function accountsOf(db: Db, who: string): Promise<{ id: string; revision: number | null; bytes: number | null; written_at: Date | null }[]> {
  const { rows } = await db.query<{ id: string; revision: number | null; bytes: number | null; written_at: Date | null }>(
    `SELECT u.id, s.revision, s.bytes, s.updated_at AS written_at FROM users u LEFT JOIN states s ON s.user_id = u.id
     WHERE ${UUID.test(who) ? 'u.id = $1' : 'lower(u.email) = lower($1)'} ORDER BY u.created_at`,
    [who.trim()],
  )
  return rows
}

/** Who a document that was put back is written by, where a device or an agent stands otherwise. */
export const PUT_BACK_BY = 'mayorly-history'

/**
 * A copy is the account's document again, as its next revision; what was there is kept first. The devices take it at
 * their next look at the server (a minute at most). What a device did and has not sent yet is merged into it, and the
 * time on the desk stays as the devices have it; a task cleared since is open again, its coins still to be earned.
 * Null when there is no such copy.
 */
export async function putBack(pool: { connect(): Promise<Db & { release(): void }> }, userId: string, revision: number): Promise<{ revision: number } | null> {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    await db.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId])
    const copy = await docOf(db, userId, revision)
    if (!copy) {
      await db.query('ROLLBACK')
      return null
    }
    const { rows: now } = await db.query<{ revision: number }>('SELECT revision FROM states WHERE user_id = $1 FOR UPDATE', [userId])
    const json = JSON.stringify(JSON.parse(copy.json))
    await keepCopy(db, userId, 'before-restore')
    const next = Math.max(now[0]?.revision ?? 0, revision) + 1
    await writeDocument(db, userId, next, json, PUT_BACK_BY)
    await db.query('COMMIT')
    return { revision: next }
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    db.release()
  }
}
