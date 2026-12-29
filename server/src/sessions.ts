import { pool } from './db.js'

// Who is signed in: one row for each session, so a person can see their devices and end one of them. A session's id is
// in its token and goes on through every renewal (auth.ts); the row is made when the session is first heard of. A
// token from before there were ids has none, is on no list, and gets one as it is renewed, within twenty days.
//
// What ends a session is a row that says so, never one that is missing: a database put back from a backup has forgotten
// the newest sessions, and must not sign those devices out.

export interface Named { name: string | null; system: string | null }

const SYSTEMS: Record<string, string> = { darwin: 'mac', win32: 'windows', linux: 'linux', ios: 'ios', android: 'android', watchos: 'watchos', visionos: 'visionos' }

/** What a device says of itself in `X-Mayorly-Device`: `darwin;Kitchen%20Mac`, the name only where it has one to give. */
export function deviceOf(header: string | undefined): Named {
  const [system, name] = (header ?? '').split(';')
  let called = ''
  try {
    called = [...decodeURIComponent(name ?? '').replace(/\p{C}/gu, '').trim()].slice(0, 80).join('')
  } catch { /* not a name */ }
  return { name: called || null, system: SYSTEMS[system] ?? null }
}

/** The row of a session as requireAuth finds it. */
export interface SessionRow { name: string | null; system: string | null; seen_at: Date | null }

/** Seen this recently is recent enough: a device asks once a minute, and that is no reason to write once a minute. */
const SEEN_MS = 3_600_000

/** A session was used. Written down when it is new, was not for an hour, or its device goes by another name. */
export async function seen(id: string, userId: string, named: Named, row: SessionRow): Promise<void> {
  if (row.seen_at && Date.now() - row.seen_at.getTime() < SEEN_MS && (named.name ?? row.name) === row.name && (named.system ?? row.system) === row.system) return
  try {
    await pool.query(
      `INSERT INTO sessions (id, user_id, name, system) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET seen_at = now(), name = COALESCE(EXCLUDED.name, sessions.name), system = COALESCE(EXCLUDED.system, sessions.system)`,
      [id, userId, named.name, named.system],
    )
  } catch (err) {
    // The list is a moment behind, or the account went just now. Neither is a reason to refuse what was asked.
    console.error('[auth] could not note a session:', err instanceof Error ? err.message : err)
  }
}

export interface SignedIn { id: string; name: string | null; system: string | null; since: Date; seen: Date; here: boolean }
/** An assistant that may read and change the account (connector/oauth.ts). */
export interface Connected { id: string; name: string; since: Date; seen: Date; readOnly: boolean }

/** The devices signed in and the assistants connected, whoever was there last first. `here` is the one that asks. */
export async function signedIn(userId: string, here: string | null): Promise<{ devices: SignedIn[]; assistants: Connected[] }> {
  const { rows: devices } = await pool.query<Omit<SignedIn, 'here'>>(
    `SELECT id, name, system, created_at AS since, seen_at AS seen FROM sessions
     WHERE user_id = $1 AND ended_at IS NULL AND seen_at > now() - interval '31 days' ORDER BY seen_at DESC`,
    [userId],
  )
  const { rows: assistants } = await pool.query<Connected>(
    `SELECT g.id, c.name, g.created_at AS since, COALESCE(g.used_at, g.created_at) AS seen, NOT 'mayorly' = ANY(string_to_array(g.scope, ' ')) AS "readOnly"
     FROM oauth_grants g JOIN oauth_clients c ON c.id = g.client_id JOIN users u ON u.id = g.user_id
     WHERE g.user_id = $1 AND g.revoked_at IS NULL AND g.token_version = u.token_version
       AND EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.grant_id = g.id AND t.used_at IS NULL AND t.expires_at > now())
     ORDER BY seen DESC`,
    [userId],
  )
  return { devices: devices.map((d) => ({ ...d, here: d.id === here })), assistants }
}

/** Ends a session: its device is signed out at its next request, a minute at most. False when there is no such one. */
export async function endSession(userId: string, id: string): Promise<boolean> {
  const { rows } = await pool.query('UPDATE sessions SET ended_at = now() WHERE id = $1 AND user_id = $2 AND ended_at IS NULL RETURNING id', [id, userId])
  return rows.length > 0
}

/** Past this no token of a session is good any more, ended or not: a token lasts thirty days, and is renewed only by one that is seen. */
export async function dropOldSessions(): Promise<void> {
  await pool.query(`DELETE FROM sessions WHERE seen_at < now() - interval '31 days'`)
}
