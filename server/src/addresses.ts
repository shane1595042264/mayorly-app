import { createHash, randomBytes } from 'node:crypto'
import { pool } from './db.js'
import { box } from './secrets.js'

// The secret address an account's plan is read at (app.ts, /cal). It is looked up by its hash, and kept sealed beside
// that for whoever is signed in to the account to see it again, so a copy of the database opens nobody's calendar.
//
// An address from before this was kept as it is. It goes on working: as the server starts it gets its hash and its seal
// (`sealAddresses`), and a day later the plain one goes. Until then a server put back to the one before still knows it.

/** What a person is shown again, or the server signs with: calendar addresses, and the secrets of webhooks (hooks.ts). */
export const kept = box('SEAL_SECRET', 'kept v1')

/** 192 bits, so a hash of it alone is as good as a slow one. */
const newToken = () => randomBytes(24).toString('base64url')
export const hashOf = (token: string) => createHash('sha256').update(token).digest('hex')

interface Row { token: string | null; sealed: string | null }
const plain = (row: Row | undefined) => (row ? row.token ?? (row.sealed && kept.open(row.sealed)) : null) || null

/** The account's address, null when it has none, or none that can be read any more: then a new one can be made. */
export async function feedOf(userId: string): Promise<string | null> {
  const { rows } = await pool.query<Row>('SELECT token, sealed FROM feed_tokens WHERE user_id = $1', [userId])
  return plain(rows[0])
}

/** The address there is, or one made now; with `anew` always one made now, and the one before ends. */
export async function makeFeed(userId: string, anew: boolean): Promise<string> {
  const token = newToken()
  const write = async (conflict: string) =>
    (await pool.query(`INSERT INTO feed_tokens (user_id, hash, sealed, sealed_at) VALUES ($1, $2, $3, now()) ON CONFLICT (user_id) ${conflict} RETURNING user_id`, [userId, hashOf(token), kept.seal(token)])).rows.length > 0
  if (!anew) {
    const have = await feedOf(userId)
    if (have) return have
    // Two devices asking at once get the one the first of them made.
    if (await write('DO NOTHING')) return token
    const theirs = await feedOf(userId)
    if (theirs) return theirs
  }
  await write('DO UPDATE SET token = NULL, hash = EXCLUDED.hash, sealed = EXCLUDED.sealed, sealed_at = now(), created_at = now()')
  return token
}

export const dropFeed = async (userId: string): Promise<void> => void (await pool.query('DELETE FROM feed_tokens WHERE user_id = $1', [userId]))

/** The document of the account an address is of, or undefined. */
export async function planAt(token: string): Promise<{ state: unknown } | undefined> {
  const { rows } = await pool.query<{ state: unknown }>(
    'SELECT s.state FROM feed_tokens f JOIN states s ON s.user_id = f.user_id WHERE f.hash = $1 OR f.token = $2', [hashOf(token), token])
  return rows[0]
}

/** Addresses that are only kept as they are get their hash and their seal, and those that have had them for a day lose the plain one. */
export async function sealAddresses(): Promise<void> {
  const { rows } = await pool.query<{ user_id: string; token: string; hash: string | null }>('SELECT user_id, token, hash FROM feed_tokens WHERE token IS NOT NULL')
  let sealed = 0
  for (const r of rows) {
    const hash = hashOf(r.token)
    // An older server, put back for a while, may have made another one beside the hash of the last.
    if (r.hash === hash) continue
    await pool.query('UPDATE feed_tokens SET hash = $3, sealed = $4, sealed_at = now() WHERE user_id = $1 AND token = $2', [r.user_id, r.token, hash, kept.seal(r.token)])
    sealed++
  }
  if (sealed) console.log(`[secrets] ${sealed} calendar ${sealed === 1 ? 'address is' : 'addresses are'} sealed`)
  await pool.query("UPDATE feed_tokens SET token = NULL WHERE token IS NOT NULL AND hash IS NOT NULL AND sealed_at < now() - interval '1 day'")
}
