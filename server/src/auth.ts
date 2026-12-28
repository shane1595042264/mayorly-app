import { createHash, randomUUID } from 'node:crypto'
import { createMiddleware } from 'hono/factory'
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTPayload } from 'jose'
import { pool } from './db.js'
import { checkSecrets, readSigned, secretsOf } from './secrets.js'
import { deviceOf, seen, type SessionRow } from './sessions.js'

// The same shape as shanejli.com: the client brings a Google ID token, the server
// verifies it against Google's live key set, finds or creates the user, and hands
// back its own 30-day JWT. Every other route takes that JWT as a bearer.

checkSecrets()
/** What a session may be signed with: today's first, then the one before it while there is one (secrets.ts). */
const SESSION_KEYS = secretsOf('JWT_SECRET').map((x) => new TextEncoder().encode(x))
export const JWT_SECRET = SESSION_KEYS[0]
const ISSUER = 'mayorly-api'
const SESSION_DAYS = 30

/** Comma-separated: the desktop app's OAuth client, and any other client that may sign in. */
const AUDIENCES = (process.env.GOOGLE_CLIENT_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
const GOOGLE_JWKS = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'))

/** jose codes that mean the credential itself is bad; anything else is Google being unreachable. */
const INVALID = new Set([
  'ERR_JWS_SIGNATURE_VERIFICATION_FAILED', 'ERR_JWT_EXPIRED', 'ERR_JWT_CLAIM_VALIDATION_FAILED', 'ERR_JWT_INVALID',
  'ERR_JWS_INVALID', 'ERR_JWKS_NO_MATCHING_KEY', 'ERR_JWKS_MULTIPLE_MATCHING_KEYS', 'ERR_JOSE_ALG_NOT_ALLOWED',
  'ERR_JOSE_NOT_SUPPORTED', 'ERR_JWK_INVALID',
])

export interface User {
  id: string
  email: string
  name: string | null
  avatarUrl: string | null
}

export type GoogleResult = { ok: true; user: User; token: string } | { ok: false; status: 400 | 401 | 503; error: string }
export type GoogleAccount = { ok: true; user: User; tokenVersion: number } | { ok: false; status: 400 | 401 | 503; error: string }

export async function signInWithGoogle(credential: string): Promise<GoogleResult> {
  const r = await googleAccount(credential)
  return r.ok ? { ok: true, user: r.user, token: await issueToken(r.user.id, r.tokenVersion) } : r
}

/**
 * The account behind a Google ID token, made on first sight. `audiences` are the OAuth clients the
 * token may be for; the connector's web client signs in through here too (connector/oauth.ts).
 * With `nonce`, the token must carry it: the connector's sign-in sends one through Google.
 */
export async function googleAccount(credential: string, audiences = AUDIENCES, nonce?: string): Promise<GoogleAccount> {
  if (audiences.length === 0) return { ok: false, status: 503, error: 'Sign-in is not configured on this server' }
  let payload: Record<string, unknown>
  try {
    const r = await jwtVerify(credential, GOOGLE_JWKS, { issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: audiences, clockTolerance: '60s' })
    payload = r.payload as Record<string, unknown>
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code && INVALID.has(code)) return { ok: false, status: 401, error: 'Invalid Google token' }
    console.error(`[auth] could not verify against Google's key set (code=${code ?? 'none'}):`, err)
    return { ok: false, status: 503, error: 'Could not reach Google to verify the sign-in. Try again.' }
  }
  if (nonce !== undefined && payload.nonce !== nonce) return { ok: false, status: 401, error: 'The sign-in did not match this request' }
  const googleId = payload.sub as string | undefined
  const email = payload.email as string | undefined
  if (!googleId || !email) return { ok: false, status: 400, error: 'Invalid token payload' }
  if (payload.email_verified !== true) return { ok: false, status: 401, error: 'The Google account\'s email is not verified' }
  const name = (payload.name as string | undefined) ?? null
  const avatarUrl = (payload.picture as string | undefined) ?? null

  // An account made with Sign in with Apple under the same verified email is the same person:
  // Google joins it rather than starting a second account.
  await pool.query(
    `UPDATE users SET google_id = $1, updated_at = now() WHERE id = (SELECT id FROM users WHERE lower(email) = lower($2) AND google_id IS NULL ORDER BY created_at LIMIT 1)
     AND NOT EXISTS (SELECT 1 FROM users WHERE google_id = $1)`,
    [googleId, email],
  )
  const { rows } = await pool.query<{ id: string; email: string; name: string | null; avatar_url: string | null; token_version: number }>(
    `INSERT INTO users (google_id, email, name, avatar_url) VALUES ($1, $2, $3, $4)
     ON CONFLICT (google_id) DO UPDATE SET email = EXCLUDED.email, name = EXCLUDED.name, avatar_url = EXCLUDED.avatar_url, updated_at = now()
     RETURNING id, email, name, avatar_url, token_version`,
    [googleId, email, name, avatarUrl],
  )
  const row = rows[0]
  return { ok: true, user: { id: row.id, email: row.email, name: row.name, avatarUrl: row.avatar_url }, tokenVersion: row.token_version }
}

/** Apple's ID tokens name the app's bundle id as their audience: the iPhone app's, and any other listed. */
const APPLE_AUDIENCES = (process.env.APPLE_CLIENT_IDS ?? 'app.mayorly').split(',').map((s) => s.trim()).filter(Boolean)
const APPLE_JWKS = createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'))

/**
 * Sign in with Apple, from the iPhone app. The token is checked against Apple's key set, the
 * audience and the nonce the app made for this sign-in (Apple signs its SHA-256). The account is
 * the one with this Apple id, else the one whose email Apple has verified is the same (so a
 * Google account the computers use is the same account), else a new one. Apple gives the name
 * only on the first sign-in, so the app passes it along.
 */
export async function signInWithApple(identityToken: string, rawNonce: string, given: string | null): Promise<GoogleResult> {
  let payload: Record<string, unknown>
  try {
    const r = await jwtVerify(identityToken, APPLE_JWKS, { issuer: 'https://appleid.apple.com', audience: APPLE_AUDIENCES, clockTolerance: '60s' })
    payload = r.payload as Record<string, unknown>
  } catch (err) {
    const code = (err as { code?: string })?.code
    if (code && INVALID.has(code)) return { ok: false, status: 401, error: 'Invalid Apple token' }
    console.error(`[auth] could not verify against Apple's key set (code=${code ?? 'none'}):`, err)
    return { ok: false, status: 503, error: 'Could not reach Apple to verify the sign-in. Try again.' }
  }
  if (payload.nonce !== createHash('sha256').update(rawNonce).digest('hex')) return { ok: false, status: 401, error: 'The sign-in did not match this request' }
  const appleId = payload.sub as string | undefined
  const email = payload.email as string | undefined
  if (!appleId) return { ok: false, status: 400, error: 'Invalid token payload' }
  const verified = payload.email_verified === true || payload.email_verified === 'true'
  const name = given?.trim().slice(0, 200) || null

  const pick = 'id, email, name, avatar_url, token_version'
  type Row = { id: string; email: string; name: string | null; avatar_url: string | null; token_version: number }
  let row: Row | undefined = (await pool.query<Row>(`SELECT ${pick} FROM users WHERE apple_id = $1`, [appleId])).rows[0]
  if (!row && email && verified) {
    row = (await pool.query<Row>(
      `UPDATE users SET apple_id = $1, updated_at = now() WHERE id = (SELECT id FROM users WHERE lower(email) = lower($2) AND apple_id IS NULL ORDER BY created_at LIMIT 1) RETURNING ${pick}`,
      [appleId, email],
    )).rows[0]
  }
  if (!row) {
    if (!email) return { ok: false, status: 400, error: 'Apple did not share an email for this account' }
    // An admin is known by email (admin.ts), so an account is never made on one nobody proved is theirs.
    if (!verified) return { ok: false, status: 400, error: 'Apple has not verified the email of this account' }
    row = (await pool.query<Row>(
      `INSERT INTO users (apple_id, email, name) VALUES ($1, $2, $3) ON CONFLICT (apple_id) DO UPDATE SET updated_at = now() RETURNING ${pick}`,
      [appleId, email, name],
    )).rows[0]
  } else if (name && !row.name) {
    row = (await pool.query<Row>(`UPDATE users SET name = $2, updated_at = now() WHERE id = $1 RETURNING ${pick}`, [row.id, name])).rows[0]
  }
  const user: User = { id: row.id, email: row.email, name: row.name, avatarUrl: row.avatar_url }
  return { ok: true, user, token: await issueToken(user.id, row.token_version) }
}

/**
 * A session token: the user, the version of their sessions, which a sign-out everywhere bumps, and which session it is
 * (sessions.ts): a new one, or the one it goes on.
 */
export async function issueToken(userId: string, version: number, session: string = randomUUID()): Promise<string> {
  return new SignJWT({ userId, v: version, s: session })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(JWT_SECRET)
}

/** Every token the user holds stops working; the caller gets none back. */
export async function revokeAll(userId: string): Promise<void> {
  await pool.query('UPDATE users SET token_version = token_version + 1, updated_at = now() WHERE id = $1', [userId])
  await pool.query('DELETE FROM sessions WHERE user_id = $1', [userId])
  await pool.query('DELETE FROM push_subs WHERE user_id = $1', [userId])
  await pool.query('DELETE FROM pockets WHERE user_id = $1', [userId])
  // The calendar address is a way in as well: whoever has it reads the plan with no sign-in (app.ts, /cal).
  await pool.query('DELETE FROM feed_tokens WHERE user_id = $1', [userId])
  await pool.query('DELETE FROM door_tokens WHERE user_id = $1', [userId])
  // So is a token for the API, whose webhook goes with it (api.ts), and every ledger shared by a link (share.ts).
  await pool.query('DELETE FROM api_tokens WHERE user_id = $1', [userId])
  await pool.query('DELETE FROM shares WHERE user_id = $1', [userId])
}

export async function userById(id: string): Promise<User | null> {
  const { rows } = await pool.query<{ id: string; email: string; name: string | null; avatar_url: string | null }>(
    'SELECT id, email, name, avatar_url FROM users WHERE id = $1', [id])
  const r = rows[0]
  return r ? { id: r.id, email: r.email, name: r.name, avatarUrl: r.avatar_url } : null
}

/** `session` is null for a token from before sessions had ids. */
export type AuthVars = { userId: string; tokenVersion: number; session: string | null }

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** Whose session a bearer header is, or null when it is nobody's, or nobody's any more. Throws when the database cannot say. */
async function heldBy(header: string | undefined): Promise<(AuthVars & { row: SessionRow }) | null> {
  if (!header?.startsWith('Bearer ')) return null
  let payload: JWTPayload
  try {
    payload = await readSigned(header.slice(7).trim(), SESSION_KEYS, { issuer: ISSUER, clockTolerance: '60s' })
  } catch {
    return null
  }
  if (typeof payload.userId !== 'string' || !payload.userId) return null
  const session = typeof payload.s === 'string' && UUID.test(payload.s) ? payload.s : null
  const { rows } = await pool.query<SessionRow & { token_version: number; ended_at: Date | null }>(
    `SELECT u.token_version, s.name, s.system, s.seen_at, s.ended_at FROM users u LEFT JOIN sessions s ON s.id = $2::uuid AND s.user_id = u.id WHERE u.id = $1`,
    [payload.userId, session],
  )
  const row = rows[0]
  // A deleted account's token is still a valid signature; the row is what counts, and so is
  // the version: a sign-out everywhere moves it past every token issued before.
  if (!row || (typeof payload.v === 'number' ? payload.v : 0) !== row.token_version || row.ended_at) return null
  return { userId: payload.userId, tokenVersion: row.token_version, session, row }
}

export const requireAuth = createMiddleware<{ Variables: AuthVars }>(async (c, next) => {
  // A 401 makes the app forget the sign-in, so it has to mean the session is really over. A
  // database that cannot answer says nothing about the token: that is a 503, and the app retries.
  let held: Awaited<ReturnType<typeof heldBy>>
  try {
    held = await heldBy(c.req.header('Authorization'))
  } catch (err) {
    console.error('[auth] could not check the session:', err)
    return c.json({ error: 'Try again shortly' }, 503)
  }
  if (!held) return c.json({ error: 'Authentication required' }, 401)
  if (held.session) await seen(held.session, held.userId, deviceOf(c.req.header('X-Mayorly-Device')), held.row)
  c.set('userId', held.userId)
  c.set('tokenVersion', held.tokenVersion)
  c.set('session', held.session)
  await next()
})

/** The signed-in user behind a bearer header, or null: for routes anyone may call, such as feedback. */
export async function userFromHeader(header: string | undefined): Promise<User | null> {
  try {
    const held = await heldBy(header)
    return held && (await userById(held.userId))
  } catch {
    return null
  }
}
