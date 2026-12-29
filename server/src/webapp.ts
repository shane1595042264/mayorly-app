import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, posix, sep } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants, gzip } from 'node:zlib'
import type { Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { SignJWT } from 'jose'
import { issueToken, userById } from './auth.js'
import { google, onGoogle, PUBLIC_URL } from './connector/oauth.js'
import { atOf, homeward } from './hosts.js'
import { addressOf, limited, type Counts } from './limits.js'
import { keysFor, readSigned } from './secrets.js'
import { page } from './site.js'

// Mayorly in a browser: the phone's page (src/phone, built with MAYORLY_WEB=1 by scripts/deploy.mjs into web/) at
// /app/, for a computer of somebody else's, a Chromebook, Linux or an Android phone. It is a device like any other:
// the same core, the same sync, its save in that browser. It is on the API's own domain, so no origin is let in.
//
// It signs in with Google through the connector's web client, whose one redirect is /oauth/google/callback: a state
// signed here is a browser's, any other an agent's (connector/oauth.ts). Google's answer becomes a code that counts
// once, for a minute, and only in the browser that began: the page trades it for its session at /app/claim, so no
// session is ever in an address.

/** Signs a sign-in in progress and the code it ends in: a key of its own, never a session's nor the connector's. */
const KEYS = keysFor('FLOW_SECRET', 'web app sign-in v1')
const COOKIE = 'mayorly_web'
const FLOW_S = 15 * 60
const CLAIM_S = 60
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

const sign = (what: 'phone-signin' | 'web-signin' | 'web-claim', body: Record<string, string>, seconds: number) =>
  new SignJWT(body).setProtectedHeader({ alg: 'HS256' }).setIssuer(PUBLIC_URL).setAudience(what).setExpirationTime(`${seconds}s`).sign(KEYS[0])

/** What was signed for this, null when it is no such thing, has run out, or came from another browser. */
async function read(c: Context, what: 'web-signin' | 'web-claim', token: unknown): Promise<Record<string, string> | null | 'other'> {
  if (typeof token !== 'string' || token.length > 2000) return null
  let body: Record<string, string>
  try {
    body = (await readSigned(token, KEYS, { issuer: PUBLIC_URL, audience: what })) as Record<string, string>
  } catch {
    return null
  }
  const mine = getCookie(c, COOKIE)
  return mine && sha(mine) === body.b ? body : 'other'
}

/** Whether a state is one of ours at all, also one that has run out: then the answer is the page's, not the connector's. */
const ours = (state: string | undefined, audience = 'web-signin'): boolean => {
  try {
    return JSON.parse(Buffer.from((state ?? '').split('.')[1] ?? '', 'base64url').toString()).aud === audience
  } catch {
    return false
  }
}

/** Codes traded already, until they have run out by themselves. */
const spent = new Map<string, number>()
const starts: Counts = new Map()
const claims: Counts = new Map()

// The browser hands back only a short-lived code. The verifier stays in the app that opened it.
const phoneCodes = new Map<string, { challenge: string; user: string; version: number; until: number }>()
const phoneStarts: Counts = new Map()
const phoneClaims: Counts = new Map()
const digest = /^[A-Za-z0-9_-]{43}$/
const expire = (now: number) => {
  for (const [id, code] of phoneCodes) if (code.until <= now) phoneCodes.delete(id)
}

function mountPhone(app: Hono<any>) {
  app.get('/phone/signin', async (c) => {
    c.header('Cache-Control', 'no-store')
    if (limited(addressOf(c), phoneStarts, 60)) return c.text('Try again in a few minutes.', 429)
    const challenge = c.req.query('challenge')
    if (!challenge || !digest.test(challenge)) return c.text('Start again in Mayorly.', 400)
    if (!google.configured()) return c.text('Google sign-in is unavailable.', 503)
    const n = randomBytes(16).toString('base64url')
    return c.redirect(google.authUrl(await sign('phone-signin', { n, challenge }, FLOW_S), n), 302)
  })

  onGoogle.push(async (c) => {
    const q = c.req.query()
    if (!ours(q.state, 'phone-signin')) return null
    const back = (query: string) => c.redirect(`mayorly://signed-in?${query}`, 302)
    let flow
    try {
      flow = await readSigned(q.state, KEYS, { issuer: PUBLIC_URL, audience: 'phone-signin' })
    } catch {
      return back('error=expired')
    }
    if (typeof flow.n !== 'string' || typeof flow.challenge !== 'string' || !digest.test(flow.challenge)) return back('error=invalid')
    if (q.error || !q.code) return back('error=cancelled')
    const r = await google.account(q.code, flow.n)
    if (!r.ok) return back('error=refused')
    const code = randomBytes(32).toString('base64url')
    const now = Date.now()
    expire(now)
    phoneCodes.set(sha(code), { challenge: flow.challenge, user: r.user.id, version: r.tokenVersion, until: now + CLAIM_S * 1000 })
    return back(`code=${code}`)
  })

  app.post('/phone/claim', bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
    c.header('Cache-Control', 'no-store')
    if (limited(addressOf(c), phoneClaims, 60)) return c.json({ error: 'Too many tries. Wait a few minutes.' }, 429)
    const { code, verifier } = (await c.req.json().catch(() => null)) ?? {}
    expire(Date.now())
    const id = typeof code === 'string' && digest.test(code) ? sha(code) : ''
    const claim = phoneCodes.get(id)
    if (!claim || typeof verifier !== 'string' || !/^[a-zA-Z0-9._~-]{43,128}$/.test(verifier) ||
      createHash('sha256').update(verifier).digest('base64url') !== claim.challenge) {
      return c.json({ error: 'That sign-in ran out. Try again.' }, 400)
    }
    // Consume before the first await so two requests cannot both get a session.
    phoneCodes.delete(id)
    const user = await userById(claim.user)
    if (!user) return c.json({ error: 'That account no longer exists.' }, 400)
    return c.json({ token: await issueToken(user.id, claim.version), user })
  })
}

// ---- The page's files ----

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', webmanifest: 'application/manifest+json',
  png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', wav: 'audio/wav', mp3: 'audio/mpeg', txt: 'text/plain; charset=utf-8',
}
/** Worth packing; pictures, fonts and sounds are packed already. */
const PACKS = new Set(['html', 'js', 'css', 'json', 'webmanifest', 'svg', 'txt'])
const squeeze = { br: (b: Buffer) => promisify(brotliCompress)(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 7 } }), gzip: (b: Buffer) => promisify(gzip)(b) }

interface File { body: Buffer; type: string; tag: string; packs: boolean; packed: Partial<Record<'br' | 'gzip', Promise<Buffer>>> }
export type Files = Map<string, File>

/** Everything in the folder by its path, read once at start; empty where there is none (a server run from the repository). */
export function readFiles(dir: string): Files {
  const files: Files = new Map()
  let names: string[] = []
  try {
    names = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name).slice(dir.length + 1).split(sep).join(posix.sep))
  } catch {
    return files
  }
  for (const name of names) {
    const body = readFileSync(join(dir, name))
    const ext = name.slice(name.lastIndexOf('.') + 1)
    files.set(name, { body, type: TYPES[ext] ?? 'application/octet-stream', tag: `"${sha(body.toString('latin1')).slice(0, 20)}"`, packs: PACKS.has(ext), packed: {} })
  }
  return files
}

/** Only what this server sends runs on the page, it talks to nobody else, and nobody puts it in a frame. */
const POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:", "media-src 'self' data: blob:",
  "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ')

async function send(c: Context, name: string, f: File) {
  c.header('Content-Type', f.type)
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('Content-Security-Policy', POLICY)
  c.header('Cross-Origin-Opener-Policy', 'same-origin')
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
  // Vite names what is under assets/ by what is in it, so that never changes; the rest is asked about each time.
  c.header('Cache-Control', name.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  c.header('ETag', f.tag)
  c.header('Vary', 'Accept-Encoding')
  if (c.req.header('if-none-match')?.replace(/^W\//, '') === f.tag) return c.body(null, 304)
  const takes = c.req.header('accept-encoding') ?? ''
  const how = !f.packs ? null : /\bbr\b/.test(takes) ? 'br' : /\bgzip\b/.test(takes) ? 'gzip' : null
  if (!how) return c.body(new Uint8Array(f.body))
  c.header('Content-Encoding', how)
  return c.body(new Uint8Array(await (f.packed[how] ??= squeeze[how](f.body))))
}

const nowhere = page('Mayorly', '<h1>Mayorly in a browser</h1><p class="lede">This server was started without it.</p><p><a href="/">Mayorly</a></p>')

export function mountWebApp(app: Hono<any>, dir = process.env.MAYORLY_WEB_DIR ?? join(process.cwd(), 'web')) {
  mountPhone(app)
  const files = readFiles(dir)

  app.get('/app/signin', async (c) => {
    c.header('Cache-Control', 'no-store')
    if (limited(addressOf(c), starts, 60)) return c.redirect('/app/#signin=wait', 302)
    if (!google.configured()) return c.redirect('/app/#signin=off', 302)
    const browser = randomBytes(24).toString('base64url')
    const nonce = randomBytes(16).toString('base64url')
    setCookie(c, COOKIE, browser, { path: '/', httpOnly: true, secure: PUBLIC_URL.startsWith('https:'), sameSite: 'Lax', maxAge: FLOW_S })
    return c.redirect(google.authUrl(await sign('web-signin', { n: nonce, b: sha(browser), at: atOf(c) }, FLOW_S), nonce), 302)
  })

  onGoogle.push(async (c) => {
    const q = c.req.query()
    if (!ours(q.state)) return null
    const back = (how: string) => c.redirect(`/app/#${how}`, 302)
    // Google knows one address, and this browser's cookie is at the one it began at (hosts.ts).
    const began = await readSigned(q.state!, KEYS, { issuer: PUBLIC_URL, audience: 'web-signin' }).then((f) => f.at, () => null)
    const home = typeof began === 'string' ? homeward(c, began) : null
    if (home) return c.redirect(home, 302)
    const flow = await read(c, 'web-signin', q.state)
    if (!flow || flow === 'other') return back('signin=again')
    if (q.error || !q.code) return back('signin=cancelled')
    const r = await google.account(q.code, flow.n)
    if (!r.ok) return back(r.status === 503 ? 'signin=busy' : 'signin=no')
    console.log(`[auth] ${r.user.id} signed in in a browser`)
    return back(`code=${await sign('web-claim', { u: r.user.id, v: String(r.tokenVersion), b: flow.b, id: randomUUID() }, CLAIM_S)}`)
  })

  app.post('/app/claim', bodyLimit({ maxSize: 8 * 1024 }), async (c) => {
    c.header('Cache-Control', 'no-store')
    if (limited(addressOf(c), claims, 60)) return c.json({ error: 'Too many tries. Wait a few minutes.' }, 429)
    const body = (await c.req.json().catch(() => null)) as { code?: unknown } | null
    const code = await read(c, 'web-claim', body?.code)
    const now = Date.now()
    for (const [id, until] of spent) if (until < now) spent.delete(id)
    if (!code || code === 'other' || spent.has(code.id)) return c.json({ error: 'That sign-in ran out. Try again.' }, 400)
    spent.set(code.id, now + 2 * CLAIM_S * 1000)
    deleteCookie(c, COOKIE, { path: '/' })
    const user = await userById(code.u)
    if (!user) return c.json({ error: 'That account no longer exists.' }, 400)
    return c.json({ token: await issueToken(user.id, Number(code.v)), user })
  })

  // Every page here has it, and a browser asks for it by this name wherever a page says nothing.
  app.get('/favicon.ico', (c) => ((f) => (f ? send(c, 'icon-192.png', f) : c.notFound()))(files.get('icon-192.png')))
  app.get('/app', (c) => c.redirect(`/app/${new URL(c.req.url).search}`, 301))
  app.get('/app/*', async (c) => {
    const name = c.req.path.slice('/app/'.length) || 'index.html'
    const f = files.get(name)
    if (f) return send(c, name, f)
    // A page asked for by an address there is none of is the app itself; a file that is gone says so.
    const home = files.get('index.html')
    if (home && !/\.\w+$/.test(name)) return send(c, 'index.html', home)
    return home ? c.text('Not here', 404) : c.html(nowhere, 404)
  })
}
