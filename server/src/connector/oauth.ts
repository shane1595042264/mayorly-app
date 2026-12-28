import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import type { Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { getCookie, setCookie } from 'hono/cookie'
import { SignJWT } from 'jose'
import { OAuthError, OAuthErrorCode, type AuthInfo } from '@modelcontextprotocol/server'
import { pool } from '../db.js'
import { addressOf } from '../limits.js'
import { googleAccount, type GoogleAccount } from '../auth.js'
import { keysFor, readSigned } from '../secrets.js'
import { esc, page } from '../site.js'

// The connector's sign-in: an OAuth 2.1 authorization server in front of the MCP endpoint
// (connector/mcp.ts), so Claude, ChatGPT and other agents can act on one person's Mayorly.
//
// An agent registers itself (RFC 7591), sends the person to /oauth/authorize with PKCE, and the
// person signs in with Google (the same account the apps use) or with a link code from a signed-in
// app. The page names the agent and where it sends the answer, so a link from someone else cannot
// quietly hand an account to their agent. A one-time code then becomes an access token (an hour)
// and a refresh token (ninety days, a new one with every use). Only SHA-256 hashes of codes,
// tokens and client secrets are stored. A token is checked like a session (auth.ts requireAuth):
// a deleted account has no rows left, and a sign out everywhere ends every grant made before it.

export const PUBLIC_URL = (process.env.PUBLIC_URL ?? 'https://mayorly-api-production.up.railway.app').replace(/\/+$/, '')
export const MCP_URL = `${PUBLIC_URL}/mcp`
export const RESOURCE_METADATA_URL = `${PUBLIC_URL}/.well-known/oauth-protected-resource/mcp`
/** What an agent may do, chosen by the person on the consent page: read and change this account's Mayorly, or read it. */
export const SCOPE = 'mayorly'
export const READ_SCOPE = 'mayorly.read'
/** Whether a scope as a grant holds it goes past reading. */
export const mayChange = (scope: readonly string[] | undefined) => !!scope?.includes(SCOPE)

const ACCESS_TTL_S = 60 * 60
const REFRESH_TTL_MS = 90 * 86_400_000
const CODE_TTL_MS = 5 * 60_000
/** A refresh token used again this soon after it was swapped is a retry, not a theft. */
const REUSE_GRACE_MS = 60_000
const FLOW_COOKIE = 'mayorly_oauth'
const AUTH_METHODS = ['none', 'client_secret_post', 'client_secret_basic'] as const
type AuthMethod = (typeof AUTH_METHODS)[number]

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const b64url = (buf: Buffer) => buf.toString('base64url')
const secret = (prefix: string) => `${prefix}_${b64url(randomBytes(32))}`
const sameText = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

/** Signs the sign-in in progress, carried through Google and the page: a key of its own, never a session's. */
const FLOW_KEYS = keysFor('FLOW_SECRET', 'connector oauth flow v1')

// ---- Google, through the connector's own web client ----

/** Google's half: replaced in tests. The connector's client is a web client whose redirect is ours. */
export const google = {
  clientId: () => process.env.CONNECTOR_GOOGLE_CLIENT_ID ?? '',
  configured: () => Boolean(process.env.CONNECTOR_GOOGLE_CLIENT_ID && process.env.CONNECTOR_GOOGLE_CLIENT_SECRET),
  authUrl(state: string, nonce: string): string {
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    u.search = new URLSearchParams({
      client_id: google.clientId(),
      redirect_uri: `${PUBLIC_URL}/oauth/google/callback`,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      nonce,
      prompt: 'select_account',
    }).toString()
    return u.toString()
  },
  /** Google's code into the Mayorly account it signs in, made on first sight as the apps do. */
  async account(code: string, nonce: string): Promise<GoogleAccount> {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        code,
        client_id: google.clientId(),
        client_secret: process.env.CONNECTOR_GOOGLE_CLIENT_SECRET ?? '',
        redirect_uri: `${PUBLIC_URL}/oauth/google/callback`,
        grant_type: 'authorization_code',
      }),
    }).catch(() => null)
    const body = res ? ((await res.json().catch(() => null)) as { id_token?: string; error?: string } | null) : null
    if (!res?.ok || !body?.id_token) {
      console.error(`[oauth] Google refused the code: ${res?.status ?? 'no answer'} ${body?.error ?? ''}`)
      return { ok: false, status: 503, error: 'Google did not finish the sign-in. Try again.' }
    }
    return googleAccount(body.id_token, [google.clientId()], nonce)
  },
}

// ---- Clients ----

interface Client { id: string; secret_hash: string | null; name: string; redirect_uris: string[]; auth_method: AuthMethod }

async function clientById(id: string): Promise<Client | null> {
  if (!id || id.length > 100) return null
  const { rows } = await pool.query<Client>('SELECT id, secret_hash, name, redirect_uris, auth_method FROM oauth_clients WHERE id = $1', [id])
  return rows[0] ?? null
}

/**
 * Assistants register themselves, and anybody may: one that nobody let in and nobody was asked about for ninety days is
 * taken away. One that ever was let in stays, also once it was disconnected, since it may come back under the same name.
 */
export const dropUnusedClients = async (): Promise<void> => void (await pool.query(
  `DELETE FROM oauth_clients c WHERE GREATEST(c.created_at, c.seen_at) < now() - interval '90 days' AND NOT EXISTS (SELECT 1 FROM oauth_grants g WHERE g.client_id = c.id)`))

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/** A redirect an agent may register: HTTPS, or a loopback address for an app on the person's own computer. */
export function redirectAllowed(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.length > 2000) return false
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return false
  }
  if (u.hash || u.username || u.password) return false
  return u.protocol === 'https:' || (u.protocol === 'http:' && LOOPBACK.has(u.hostname))
}

/** Exact, except that a loopback redirect may name any port (RFC 8252 7.3): a local app picks a free one. */
export function redirectMatches(registered: string[], asked: string): boolean {
  if (registered.includes(asked)) return true
  let a: URL
  try {
    a = new URL(asked)
  } catch {
    return false
  }
  if (a.protocol !== 'http:' || !LOOPBACK.has(a.hostname)) return false
  return registered.some((r) => {
    const u = new URL(r)
    return u.protocol === 'http:' && u.hostname === a.hostname && u.pathname === a.pathname && u.search === a.search
  })
}

// ---- Rate limits, per address ----

const WINDOW_MS = 10 * 60_000
const tables = new Map<string, Map<string, { n: number; at: number }>>()
function limited(c: Context, table: string, max: number): boolean {
  const ip = addressOf(c)
  const t = tables.get(table) ?? tables.set(table, new Map()).get(table)!
  const now = Date.now()
  if (t.size > 10_000) for (const [k, v] of t) if (now - v.at > WINDOW_MS) t.delete(k)
  const a = t.get(ip)
  if (!a || now - a.at > WINDOW_MS) {
    t.set(ip, { n: 1, at: now })
    return false
  }
  return ++a.n > max
}

// ---- The sign-in in progress ----

interface Flow { c: string; r: string; ch: string; s: string; st: string | null; n: string; b: string }

async function signFlow(f: Flow): Promise<string> {
  return new SignJWT({ ...f }).setProtectedHeader({ alg: 'HS256' }).setIssuer(PUBLIC_URL).setAudience('connector-flow').setExpirationTime('15m').sign(FLOW_KEYS[0])
}

async function readFlow(c: Context, token: unknown): Promise<Flow | null> {
  if (typeof token !== 'string' || token.length > 4000) return null
  try {
    const f = (await readSigned(token, FLOW_KEYS, { issuer: PUBLIC_URL, audience: 'connector-flow' })) as unknown as Flow
    // The browser that started the sign-in is the one that finishes it.
    const cookie = getCookie(c, FLOW_COOKIE)
    if (!cookie || sha(cookie) !== f.b) return null
    return f
  } catch {
    return null
  }
}

/** Who else signs in through this client's one redirect, asked first with Google's answer: null is not theirs (webapp.ts). */
export const onGoogle: ((c: Context) => Promise<Response | null>)[] = []

function errorPage(c: Context, message: string, status: 400 | 403 | 429 | 503 = 400) {
  c.header('X-Frame-Options', 'DENY')
  return c.html(page('Mayorly connector', `<h1>That did not work</h1><p class="lede">${esc(message)}</p><p>Start again from the app you were connecting.</p>`), status)
}

/** The answer to the agent: its own address with the code or the error, its state, and who answered (RFC 9207). */
function backTo(redirectUri: string, params: Record<string, string | null | undefined>): string {
  const u = new URL(redirectUri)
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v)
  u.searchParams.set('iss', PUBLIC_URL)
  return u.toString()
}

async function issueCode(f: Flow, userId: string): Promise<string> {
  const code = secret('myc')
  await pool.query(
    `INSERT INTO oauth_codes (hash, client_id, user_id, redirect_uri, challenge, scope, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [sha(code), f.c, userId, f.r, f.ch, f.s, new Date(Date.now() + CODE_TTL_MS)],
  )
  return backTo(f.r, { code, state: f.st })
}

/** `other`: this page with the other choice made, or null where the agent asked for no more than to read. */
function consentPage(client: Client, f: Flow, flowToken: string, other: string | null): string {
  const host = new URL(f.r).host
  const changes = mayChange([f.s])
  const choice = (label: string, on: boolean) => (on ? `<span aria-current="true">${label}</span>` : `<a href="${esc(other!)}">${label}</a>`)
  const googleButton = google.configured()
    ? `<p><a class="button" href="${esc(google.authUrl(flowToken, f.n))}">Continue with Google</a></p>`
    : `<p class="lede">Google sign-in is not set up on this server yet. Use a code from the app below.</p>`
  return page('Connect to Mayorly', `
<style>
.button { display: inline-block; padding: 12px 20px; border-radius: 10px; background: var(--accent); color: #fff; text-decoration: none; font-weight: 600; border: 0; font-size: 17px; cursor: pointer; }
.card { border: 1px solid color-mix(in srgb, var(--muted) 35%, transparent); border-radius: 12px; padding: 16px 18px; margin: 20px 0; }
input[type=text] { font: inherit; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--muted); width: 12em; text-transform: uppercase; letter-spacing: 0.1em; }
.small { color: var(--muted); font-size: 15px; }
.choice { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 16px; }
.choice > * { padding: 8px 14px; border-radius: 999px; border: 1px solid var(--muted); text-decoration: none; color: inherit; }
.choice > [aria-current] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); font-weight: 600; }
</style>
<h1>Connect ${esc(client.name)} to Mayorly</h1>
<p class="lede"><strong>${esc(client.name)}</strong> asks to use your Mayorly account. It will answer at <strong>${esc(host)}</strong>.</p>
<div class="card">
${other ? `<nav class="choice" aria-label="What it may do">${choice('Read and change', changes)}${choice('Read only', !changes)}</nav>` : ''}
<p>It will be able to:</p>
<ul>
<li>see everything in your Mayorly: ledgers, entries and notes, desk, couch list, coins, calendar and settings${changes ? ';' : '.'}</li>
${changes ? `<li>add, change and delete entries, ledgers, calendar events and the rest, and run the desk;</li>
<li>change your settings, and add or remove AI API keys (it never sees a whole key back).</li>` : ''}
</ul>
${changes ? '' : '<p>It can add, change and start nothing. To let it do more later, disconnect it and connect it again.</p>'}
<p class="small">Continue only if you started this from ${esc(client.name)} yourself. You can disconnect it there at any time, or end every session with Sign out everywhere in Mayorly's Settings.</p>
</div>
${googleButton}
<form method="post" action="/oauth/link">
<p class="small">Or sign in with a code from a Mayorly app that is signed in (Settings, Account, Link a phone):</p>
<input type="hidden" name="flow" value="${esc(flowToken)}">
<input type="text" name="code" autocomplete="one-time-code" maxlength="12" placeholder="ABCD 2345" required>
<button class="button" type="submit">Use code</button>
</form>
<footer><a href="/privacy">Privacy policy</a> · <a href="/connector">About the connector</a></footer>`)
}

// ---- Tokens ----

interface TokenPair { access_token: string; token_type: 'Bearer'; expires_in: number; refresh_token: string; scope: string }

async function issueTokens(q: { query: typeof pool.query }, grantId: string, scope: string): Promise<TokenPair> {
  const access = secret('mya')
  const refresh = secret('myr')
  await q.query(
    `INSERT INTO oauth_tokens (hash, grant_id, kind, expires_at) VALUES ($1, $3, 'access', $4), ($2, $3, 'refresh', $5)`,
    [sha(access), sha(refresh), grantId, new Date(Date.now() + ACCESS_TTL_S * 1000), new Date(Date.now() + REFRESH_TTL_MS)],
  )
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_S, refresh_token: refresh, scope }
}

async function revokeGrant(grantId: string) {
  await pool.query('UPDATE oauth_grants SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [grantId])
  await pool.query('DELETE FROM oauth_tokens WHERE grant_id = $1', [grantId])
}

/** One of a person's assistants loses its access, asked for in Settings. False when there is no such one of theirs. */
export async function endGrant(userId: string, grantId: string): Promise<boolean> {
  const { rows } = await pool.query('SELECT 1 FROM oauth_grants WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL', [grantId, userId])
  if (rows.length) await revokeGrant(grantId)
  return rows.length > 0
}

type TokenError = { error: string; error_description: string }
const tokenError = (c: Context, error: string, description: string, status: 400 | 401 = 400) => {
  c.header('Cache-Control', 'no-store')
  if (status === 401) c.header('WWW-Authenticate', 'Basic realm="mayorly"')
  return c.json({ error, error_description: description } satisfies TokenError, status)
}

/** The form fields of a token, revocation or registration request, as form data or JSON. */
async function fields(c: Context): Promise<Record<string, string>> {
  const type = c.req.header('content-type') ?? ''
  const raw: Record<string, unknown> = type.includes('application/json')
    ? ((await c.req.json().catch(() => ({}))) as Record<string, unknown>)
    : ((await c.req.parseBody().catch(() => ({}))) as Record<string, unknown>)
  return Object.fromEntries(Object.entries(raw ?? {}).filter(([, v]) => typeof v === 'string')) as Record<string, string>
}

/** The client of a token or revocation request, its secret checked when it has one. */
async function authenticate(c: Context, f: Record<string, string>): Promise<Client | null> {
  let id = f.client_id ?? ''
  let given = f.client_secret
  const basic = c.req.header('authorization')
  if (basic?.startsWith('Basic ')) {
    const text = Buffer.from(basic.slice(6), 'base64').toString('utf8')
    const at = text.indexOf(':')
    if (at > 0) {
      id = decodeURIComponent(text.slice(0, at))
      given = decodeURIComponent(text.slice(at + 1))
    }
  }
  const client = await clientById(id)
  if (!client) return null
  if (client.auth_method === 'none') return client
  return given && client.secret_hash && sameText(sha(given), client.secret_hash) ? client : null
}

/** The resource a token may be for: this server's MCP endpoint, or the server itself, which means the same. */
const ourResource = (r: string | undefined) => !r || [MCP_URL, `${MCP_URL}/`, PUBLIC_URL, `${PUBLIC_URL}/`].includes(r)

/** An access token's account, as the MCP endpoint's gate asks (requireBearerAuth). */
export async function verifyAccessToken(token: string): Promise<AuthInfo> {
  if (!token.startsWith('mya_') || token.length > 200) throw new OAuthError(OAuthErrorCode.InvalidToken, 'Unknown token')
  const { rows } = await pool.query<{ expires_at: Date; user_id: string; client_id: string; scope: string; token_version: number; current: number; agent: string }>(
    `SELECT t.expires_at, g.user_id, g.client_id, g.scope, g.token_version, u.token_version AS current, c.name AS agent
     FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id JOIN users u ON u.id = g.user_id JOIN oauth_clients c ON c.id = g.client_id
     WHERE t.hash = $1 AND t.kind = 'access' AND g.revoked_at IS NULL`,
    [sha(token)],
  )
  const row = rows[0]
  // No row: an unknown token, a revoked grant, or a deleted account (its grants went with it).
  if (!row || row.expires_at.getTime() <= Date.now() || row.token_version !== row.current) throw new OAuthError(OAuthErrorCode.InvalidToken, 'The token is expired or revoked. Sign in again.')
  return {
    token,
    clientId: row.client_id,
    scopes: row.scope.split(' '),
    expiresAt: Math.floor(row.expires_at.getTime() / 1000),
    resource: new URL(MCP_URL),
    extra: { userId: row.user_id, agent: row.agent },
  }
}

// ---- Routes ----

export function authorizationServerMetadata() {
  return {
    issuer: PUBLIC_URL,
    authorization_endpoint: `${PUBLIC_URL}/oauth/authorize`,
    token_endpoint: `${PUBLIC_URL}/oauth/token`,
    registration_endpoint: `${PUBLIC_URL}/oauth/register`,
    revocation_endpoint: `${PUBLIC_URL}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: [...AUTH_METHODS],
    revocation_endpoint_auth_methods_supported: [...AUTH_METHODS],
    scopes_supported: [SCOPE, READ_SCOPE, 'offline_access'],
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${PUBLIC_URL}/connector`,
    op_policy_uri: `${PUBLIC_URL}/privacy`,
  }
}

export function protectedResourceMetadata() {
  return {
    resource: MCP_URL,
    authorization_servers: [PUBLIC_URL],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: 'Mayorly',
    resource_documentation: `${PUBLIC_URL}/connector`,
    resource_policy_uri: `${PUBLIC_URL}/privacy`,
  }
}

/** Browser-based agents (the MCP Inspector, web clients) read these with fetch. */
export function cors(c: Context) {
  c.header('Access-Control-Allow-Origin', '*')
  c.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
  c.header('Access-Control-Allow-Headers', 'Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID')
  c.header('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version')
  c.header('Access-Control-Max-Age', '86400')
}

export function mountOAuth(app: Hono<any>) {
  for (const path of ['/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/oauth/token', '/oauth/register', '/oauth/revoke']) {
    app.options(path, (c) => {
      cors(c)
      return c.body(null, 204)
    })
  }
  app.get('/.well-known/oauth-authorization-server', (c) => {
    cors(c)
    return c.json(authorizationServerMetadata())
  })
  app.get('/.well-known/oauth-protected-resource', (c) => {
    cors(c)
    return c.json(protectedResourceMetadata())
  })
  app.get('/.well-known/oauth-protected-resource/mcp', (c) => {
    cors(c)
    return c.json(protectedResourceMetadata())
  })

  app.post('/oauth/register', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    cors(c)
    if (limited(c, 'register', 60)) return c.json({ error: 'invalid_client_metadata', error_description: 'Too many registrations from here. Try again in a few minutes.' }, 429)
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const bad = (d: string, error = 'invalid_client_metadata') => c.json({ error, error_description: d }, 400)
    if (!body || typeof body !== 'object') return bad('A JSON body is required.')
    const uris = body.redirect_uris
    if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10) return bad('redirect_uris must list one to ten addresses.', 'invalid_redirect_uri')
    if (!uris.every(redirectAllowed)) return bad('Each redirect_uri must be https, or http on localhost, with no fragment.', 'invalid_redirect_uri')
    const method = (body.token_endpoint_auth_method ?? 'client_secret_basic') as AuthMethod
    if (!AUTH_METHODS.includes(method)) return bad(`token_endpoint_auth_method must be one of ${AUTH_METHODS.join(', ')}.`)
    const grants = Array.isArray(body.grant_types) ? body.grant_types : ['authorization_code']
    if (!grants.every((g) => g === 'authorization_code' || g === 'refresh_token')) return bad('Only the authorization_code and refresh_token grants are offered.')
    const responses = Array.isArray(body.response_types) ? body.response_types : ['code']
    if (!responses.every((r) => r === 'code')) return bad('Only the code response type is offered.')
    const name = (typeof body.client_name === 'string' && body.client_name.trim() ? body.client_name.trim() : 'An AI agent').slice(0, 100)
    const id = `myclient_${randomUUID().replaceAll('-', '')}`
    const clientSecret = method === 'none' ? null : secret('mys')
    await pool.query(
      'INSERT INTO oauth_clients (id, secret_hash, name, redirect_uris, auth_method) VALUES ($1, $2, $3, $4, $5)',
      [id, clientSecret ? sha(clientSecret) : null, name, JSON.stringify(uris), method],
    )
    console.log(`[oauth] registered ${id} (${name}) for ${uris.map((u) => new URL(u as string).host).join(', ')}`)
    return c.json({
      client_id: id,
      ...(clientSecret ? { client_secret: clientSecret, client_secret_expires_at: 0 } : {}),
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name,
      redirect_uris: uris,
      token_endpoint_auth_method: method,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      scope: SCOPE,
    }, 201)
  })

  app.get('/oauth/authorize', async (c) => {
    c.header('X-Frame-Options', 'DENY')
    c.header('Content-Security-Policy', "frame-ancestors 'none'")
    if (limited(c, 'authorize', 120)) return errorPage(c, 'Too many tries from here. Wait a few minutes.', 429)
    const q = c.req.query()
    const client = await clientById(q.client_id ?? '')
    if (!client) return errorPage(c, 'The app that sent you here is not registered with Mayorly.')
    const redirectUri = q.redirect_uri ?? (client.redirect_uris.length === 1 ? client.redirect_uris[0] : '')
    if (!redirectUri || !redirectMatches(client.redirect_uris, redirectUri)) return errorPage(c, 'The app asked to be answered at an address it did not register.')
    // From here the agent's own address is trusted: errors go back to it.
    const fail = (error: string, description: string) => c.redirect(backTo(redirectUri, { error, error_description: description, state: q.state }), 302)
    if (q.response_type !== 'code') return fail('unsupported_response_type', 'Only response_type=code is offered.')
    if (!q.code_challenge || q.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(q.code_challenge)) return fail('invalid_request', 'PKCE with code_challenge_method=S256 is required.')
    if (!ourResource(q.resource)) return fail('invalid_target', `This server's resource is ${MCP_URL}.`)
    // Once a day is often enough to know that it is still used.
    await pool.query(`UPDATE oauth_clients SET seen_at = now() WHERE id = $1 AND (seen_at IS NULL OR seen_at < now() - interval '1 day')`, [client.id])
    const nonce = b64url(randomBytes(16))
    const browser = b64url(randomBytes(24))
    // One that asks for no more than to read gets no more. Any other may do both, unless the person says otherwise.
    const asked = (q.scope ?? '').split(' ')
    const mayAsk = asked.includes(SCOPE) || !asked.includes(READ_SCOPE)
    const scope = mayAsk && q.access !== 'read' ? SCOPE : READ_SCOPE
    const flow: Flow = { c: client.id, r: redirectUri, ch: q.code_challenge, s: scope, st: q.state ?? null, n: nonce, b: sha(browser) }
    const token = await signFlow(flow)
    setCookie(c, FLOW_COOKIE, browser, { path: '/oauth', httpOnly: true, secure: PUBLIC_URL.startsWith('https:'), sameSite: 'Lax', maxAge: 15 * 60 })
    c.header('Cache-Control', 'no-store')
    const other = mayAsk ? `/oauth/authorize?${new URLSearchParams({ ...q, access: scope === SCOPE ? 'read' : 'change' })}` : null
    return c.html(consentPage(client, flow, token, other))
  })

  app.get('/oauth/google/callback', async (c) => {
    c.header('Cache-Control', 'no-store')
    for (const theirs of onGoogle) {
      const answer = await theirs(c)
      if (answer) return answer
    }
    const q = c.req.query()
    const f = await readFlow(c, q.state)
    if (!f) return errorPage(c, 'This sign-in ran out or was started in another browser.')
    if (q.error || !q.code) return c.redirect(backTo(f.r, { error: 'access_denied', error_description: 'The Google sign-in was cancelled.', state: f.st }), 302)
    const r = await google.account(q.code, f.n)
    if (!r.ok) return errorPage(c, r.error, r.status === 503 ? 503 : 403)
    console.log(`[oauth] ${r.user.id} let ${f.c} in with Google`)
    return c.redirect(await issueCode(f, r.user.id), 302)
  })

  app.post('/oauth/link', bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
    c.header('Cache-Control', 'no-store')
    if (limited(c, 'link', 20)) return errorPage(c, 'Too many tries. Wait a few minutes.', 429)
    const body = await c.req.parseBody().catch(() => ({} as Record<string, unknown>))
    const f = await readFlow(c, body.flow)
    if (!f) return errorPage(c, 'This sign-in ran out or was started in another browser.')
    const code = typeof body.code === 'string' ? body.code.toUpperCase().replace(/[^A-Z0-9]/g, '') : ''
    // The same codes that link a phone (app.ts, /auth/link): one use, ten minutes, only a hash stored.
    const { rows } = await pool.query<{ user_id: string }>(
      `UPDATE link_codes SET used_at = now() WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING user_id`,
      [sha(code)],
    )
    if (!rows[0]) return errorPage(c, 'That code is wrong or has run out. Make a new one in the app (Settings, Account, Link a phone).')
    console.log(`[oauth] ${rows[0].user_id} let ${f.c} in with a link code`)
    return c.redirect(await issueCode(f, rows[0].user_id), 303)
  })

  app.post('/oauth/token', bodyLimit({ maxSize: 16 * 1024 }), async (c) => {
    cors(c)
    c.header('Cache-Control', 'no-store')
    c.header('Pragma', 'no-cache')
    if (limited(c, 'token', 600)) return tokenError(c, 'invalid_request', 'Too many requests. Wait a minute.')
    const f = await fields(c)
    const client = await authenticate(c, f)
    if (!client) return tokenError(c, 'invalid_client', 'Unknown client or wrong client secret.', 401)
    if (!ourResource(f.resource)) return tokenError(c, 'invalid_target', `This server's resource is ${MCP_URL}.`)
    if (Math.random() < 0.02) void pool.query(`DELETE FROM oauth_tokens WHERE expires_at < now() - interval '1 day'; `).catch(() => {})

    if (f.grant_type === 'authorization_code') {
      const { rows } = await pool.query<{ client_id: string; user_id: string; redirect_uri: string; challenge: string; scope: string; expires_at: Date; used_at: Date | null; grant_id: string | null }>(
        'SELECT client_id, user_id, redirect_uri, challenge, scope, expires_at, used_at, grant_id FROM oauth_codes WHERE hash = $1', [sha(f.code ?? '')])
      const code = rows[0]
      if (!code || code.client_id !== client.id) return tokenError(c, 'invalid_grant', 'Unknown authorization code.')
      if (code.used_at) {
        // A code spent twice was seen by someone else: what it bought stops working.
        if (code.grant_id) await revokeGrant(code.grant_id)
        return tokenError(c, 'invalid_grant', 'This authorization code was already used.')
      }
      if (code.expires_at.getTime() <= Date.now()) return tokenError(c, 'invalid_grant', 'The authorization code ran out. Sign in again.')
      if (f.redirect_uri && f.redirect_uri !== code.redirect_uri) return tokenError(c, 'invalid_grant', 'redirect_uri does not match the authorization request.')
      const verifier = f.code_verifier ?? ''
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || b64url(createHash('sha256').update(verifier).digest()) !== code.challenge) {
        return tokenError(c, 'invalid_grant', 'The PKCE code_verifier does not match the code_challenge.')
      }
      const db = await pool.connect()
      try {
        await db.query('BEGIN')
        // Spent first, under a lock, so two exchanges of one code cannot both win.
        const spent = await db.query('UPDATE oauth_codes SET used_at = now() WHERE hash = $1 AND used_at IS NULL RETURNING hash', [sha(f.code ?? '')])
        if (!spent.rows[0]) {
          await db.query('ROLLBACK')
          return tokenError(c, 'invalid_grant', 'This authorization code was already used.')
        }
        const g = await db.query<{ id: string }>(
          `INSERT INTO oauth_grants (user_id, client_id, scope, token_version) SELECT id, $2, $3, token_version FROM users WHERE id = $1 RETURNING id`,
          [code.user_id, client.id, code.scope])
        if (!g.rows[0]) {
          await db.query('ROLLBACK')
          return tokenError(c, 'invalid_grant', 'That account no longer exists.')
        }
        await db.query('UPDATE oauth_codes SET grant_id = $2 WHERE hash = $1', [sha(f.code ?? ''), g.rows[0].id])
        const pair = await issueTokens(db, g.rows[0].id, code.scope)
        await db.query('COMMIT')
        return c.json(pair)
      } catch (err) {
        await db.query('ROLLBACK').catch(() => {})
        throw err
      } finally {
        db.release()
      }
    }

    if (f.grant_type === 'refresh_token') {
      const hash = sha(f.refresh_token ?? '')
      const db = await pool.connect()
      try {
        await db.query('BEGIN')
        const { rows } = await db.query<{ grant_id: string; expires_at: Date; used_at: Date | null; client_id: string; scope: string; revoked_at: Date | null; token_version: number; current: number | null }>(
          `SELECT t.grant_id, t.expires_at, t.used_at, g.client_id, g.scope, g.revoked_at, g.token_version, u.token_version AS current
           FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id LEFT JOIN users u ON u.id = g.user_id
           WHERE t.hash = $1 AND t.kind = 'refresh' FOR UPDATE OF t`, [hash])
        const t = rows[0]
        const refuse = async (d: string) => {
          await db.query('ROLLBACK')
          return tokenError(c, 'invalid_grant', d)
        }
        if (!t || t.client_id !== client.id || t.revoked_at || t.current === null) return refuse('Unknown or revoked refresh token. Sign in again.')
        if (t.token_version !== t.current) return refuse('Every session of this account was signed out. Sign in again.')
        if (t.expires_at.getTime() <= Date.now()) return refuse('The refresh token ran out. Sign in again.')
        if (t.used_at) {
          // Swapped already. Moments ago it is a retry after a lost answer; later it is a stolen copy.
          await db.query('ROLLBACK')
          if (Date.now() - t.used_at.getTime() > REUSE_GRACE_MS) await revokeGrant(t.grant_id)
          return tokenError(c, 'invalid_grant', 'This refresh token was already used. Sign in again.')
        }
        await db.query('UPDATE oauth_tokens SET used_at = now() WHERE hash = $1', [hash])
        await db.query('UPDATE oauth_grants SET used_at = now() WHERE id = $1', [t.grant_id])
        const pair = await issueTokens(db, t.grant_id, t.scope)
        await db.query('COMMIT')
        return c.json(pair)
      } catch (err) {
        await db.query('ROLLBACK').catch(() => {})
        throw err
      } finally {
        db.release()
      }
    }

    return tokenError(c, 'unsupported_grant_type', 'Use authorization_code or refresh_token.')
  })

  /** RFC 7009: the token's whole grant ends, access and refresh alike. Unknown tokens answer the same. */
  app.post('/oauth/revoke', bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
    cors(c)
    const f = await fields(c)
    const client = await authenticate(c, f)
    if (!client) return tokenError(c, 'invalid_client', 'Unknown client or wrong client secret.', 401)
    const { rows } = await pool.query<{ grant_id: string; client_id: string }>(
      'SELECT t.grant_id, g.client_id FROM oauth_tokens t JOIN oauth_grants g ON g.id = t.grant_id WHERE t.hash = $1', [sha(f.token ?? '')])
    if (rows[0] && rows[0].client_id === client.id) await revokeGrant(rows[0].grant_id)
    return c.body(null, 200)
  })
}
