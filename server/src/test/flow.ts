import { createHash, randomBytes } from 'node:crypto'
import { app } from '../app.js'
import { pool } from '../db.js'
import { google } from '../connector/oauth.js'

// Helpers that walk the connector's sign-in the way an agent and a person do.

/** For tests of the provider alone. The account limits are tried with real purses in trial.test.ts. */
export const purse = { hold: async () => true, settle: async () => {} }

export const BASE = 'https://mayorly.test'
export const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'

export const req = (path: string, init?: RequestInit) => app.request(`${BASE}${path}`, init)

export async function makeUser(email = `p${randomBytes(4).toString('hex')}@example.com`): Promise<string> {
  const { rows } = await pool.query<{ id: string }>('INSERT INTO users (google_id, email, name) VALUES ($1, $2, $3) RETURNING id', [`g-${email}`, email, 'Pat'])
  return rows[0].id
}

export async function register(body: Record<string, unknown> = {}) {
  const res = await req('/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], ...body }) })
  return { status: res.status, body: (await res.json()) as Record<string, any> }
}

export function pkce() {
  const verifier = randomBytes(32).toString('base64url')
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }
}

export const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0]
export const flowOf = (html: string) => /name="flow" value="([^"]+)"/.exec(html)?.[1] ?? ''

/** The authorize page as a browser opens it: the page, its cookie and the sign-in it carries. */
export async function authorize(clientId: string, challenge: string, extra: Record<string, string> = {}) {
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: 'S256', state: 'st-1', scope: 'mayorly', resource: `${BASE}/mcp`, ...extra })
  const res = await req(`/oauth/authorize?${q}`)
  const html = await res.text()
  return { res, html, cookie: cookieOf(res), flow: flowOf(html) }
}

/** Google's answer for this person, without Google. */
export function googleSignsIn(userId: string) {
  google.account = async () => {
    const { rows } = await pool.query<{ id: string; email: string; token_version: number }>('SELECT id, email, token_version FROM users WHERE id = $1', [userId])
    return { ok: true, user: { id: rows[0].id, email: rows[0].email, name: 'Pat', avatarUrl: null }, tokenVersion: rows[0].token_version }
  }
}

export async function codeFor(userId: string, clientId: string, challenge: string, extra: Record<string, string> = {}) {
  googleSignsIn(userId)
  const a = await authorize(clientId, challenge, extra)
  const res = await req(`/oauth/google/callback?code=g-code&state=${encodeURIComponent(a.flow)}`, { headers: { cookie: a.cookie } })
  const to = new URL(res.headers.get('location') ?? '')
  return { res, to, code: to.searchParams.get('code') ?? '' }
}

export async function token(fields: Record<string, string>, headers: Record<string, string> = {}) {
  const res = await req('/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(fields).toString() })
  return { status: res.status, body: (await res.json()) as Record<string, any> }
}

/** A person signed in through the whole flow: their client and tokens. */
export async function signedIn(userId: string, extra: Record<string, string> = {}) {
  const client = (await register()).body
  const { verifier, challenge } = pkce()
  const { code } = await codeFor(userId, client.client_id, challenge, extra)
  const t = await token({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: client.client_id, redirect_uri: REDIRECT, resource: `${BASE}/mcp` })
  return { clientId: client.client_id as string, access: t.body.access_token as string, refresh: t.body.refresh_token as string }
}
