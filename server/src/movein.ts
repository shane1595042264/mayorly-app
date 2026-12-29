import { createHash, createHmac, randomBytes } from 'node:crypto'
import type { Hono } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { bodyLimit } from 'hono/body-limit'
import { signIns, type Online } from '../../src/shared/import/apps'
import type { AuthVars } from './auth.js'
import { PUBLIC_URL } from './connector/oauth.js'
import { atOf, homeward } from './hosts.js'
import { pool } from './db.js'
import { addressOf, limited, type Counts } from './limits.js'

const redirect = PUBLIC_URL + '/movein/callback'
const graph = 'https://graph.microsoft.com/v1.0/me/todo/lists'
const microsoft = 'https://login.microsoftonline.com/common/oauth2/v2.0'
const tick = 'https://api.ticktick.com'
const todo = 'https://api.todoist.com'
const providers = {
  todoist: { start: 'https://app.todoist.com/oauth/authorize', token: todo + '/oauth/access_token', scope: 'data:read', register: todo + '/oauth/register', revoke: todo + '/api/v1/revoke' },
  ticktick: { start: 'https://ticktick.com/oauth/authorize', token: tick + '/oauth/token', scope: 'tasks:read', register: tick + '/oauth/register', revoke: tick + '/oauth/revoke' },
  google: { start: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'https://www.googleapis.com/auth/tasks.readonly' },
  microsoft: { start: microsoft + '/authorize', token: microsoft + '/token', scope: 'Tasks.Read' },
}
/** What proves that it is this server that asks. Microsoft wants one of an app that is registered as a web app, and none of any other kind. */
const secretOf = (a: Online): { client_secret?: string } => {
  const secret = a === 'google' ? process.env.CONNECTOR_GOOGLE_CLIENT_SECRET : a === 'microsoft' ? process.env.MICROSOFT_CLIENT_SECRET : undefined
  return secret ? { client_secret: secret } : {}
}
const TTL = 600000
const MAX = 32 * 1024 * 1024
const failed = 'The tasks could not be read. Try again or choose a file.'
const expired = 'That sign-in has expired. Start again in Mayorly.'
const busy = 'Too many requests. Try again in a few minutes.'
const nonce = () => randomBytes(32).toString('base64url')
const hash = (value: string) => createHash('sha256').update(value).digest('base64url')
const form = (fields: Record<string, string>) => ({ method: 'POST', body: new URLSearchParams(fields) })

type Data = Record<string, unknown>
const object = (v: unknown): Data => v && typeof v === 'object' && !Array.isArray(v) ? v as Data : {}
const array = (v: unknown) => Array.isArray(v) ? v.map(object) : []
const pick = (x: Data, names: string) => Object.fromEntries(names.split(' ').filter((k) => k in x && typeof x[k] !== 'object').map((k) => [k, x[k]]))
const select = (v: unknown, names: string) => array(v).map((x) => pick(x, names))
const strings = (x: unknown) => Array.isArray(x) ? x.filter((n) => typeof n === 'string') : []

async function json(res: Response, budget: { left: number }) {
  if (!res.body || Number(res.headers.get('content-length')) > budget.left) {
    await res.body?.cancel()
    throw Error()
  }
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if ((budget.left -= value.length) < 0) {
      await reader.cancel()
      throw Error()
    }
    chunks.push(value)
  }
  return JSON.parse(Buffer.concat(chunks).toString()) as unknown
}

type Request = (url: string, init?: RequestInit) => Promise<Response>

async function tasks(from: Online, token: string, ask: Request, wait: (ms: number) => Promise<void>) {
  const budget = { left: MAX }
  const get = async (url: string, init?: RequestInit) => {
    for (let attempt = 0; ; attempt++) {
      const res = await ask(url, { ...init, headers: { Authorization: 'Bearer ' + token } })
      if (res.status === 429 && attempt < 3) {
        await res.body?.cancel()
        const after = res.headers.get('Retry-After') ?? '1'
        const ms = /^\d+$/.test(after) ? +after * 1000 : Date.parse(after) - Date.now()
        if (ms > 60000) throw Error()
        await wait(Math.max(0, ms || 0))
        continue
      }
      if (!res.ok) throw Error()
      return json(res, budget)
    }
  }
  if (from === 'todoist') {
    const data = object(await get(todo + '/api/v1/sync', form({ sync_token: '*', resource_types: JSON.stringify(['projects', 'sections', 'items', 'notes', 'labels']) })))
    if (!Array.isArray(data.items)) throw Error()
    return {
      from, projects: select(data.projects, 'id name parent_id inbox_project'), sections: select(data.sections, 'id name'),
      labels: select(data.labels, 'id name'), notes: select(data.notes, 'item_id content is_deleted'),
      items: array(data.items).map((x) => ({
        ...pick(x, 'id project_id section_id parent_id content description priority checked completed_at added_at is_deleted'),
        labels: strings(x.labels), due: pick(object(x.due), 'date timezone string lang is_recurring'),
        deadline: pick(object(x.deadline), 'date'), duration: pick(object(x.duration), 'amount unit'),
      })),
    }
  }
  if (from === 'ticktick') {
    const base = tick + '/open/v1/project'
    const lists = await get(base)
    if (!Array.isArray(lists)) throw Error()
    const ids = [...new Set([...array(lists).map((p) => String(p.id)), 'inbox'])]
    const projects = []
    for (let i = 0; i < ids.length; i += 4) {
      const batch = await Promise.allSettled(ids.slice(i, i + 4).map(async (id) => {
        const p = object(await get(base + '/' + encodeURIComponent(id) + '/data'))
        return {
          project: pick(object(p.project), 'id name closed groupId'), columns: select(p.columns, 'id name deleted'),
          tasks: array(p.tasks).map((x) => ({
            ...pick(x, 'id projectId parentId title content desc isAllDay repeatFlag priority status startDate dueDate createdTime completedTime timeZone kind columnId deleted'),
            tags: strings(x.tags), reminders: strings(x.reminders), items: select(x.items, 'title status sortOrder'),
          })),
        }
      }))
      for (const result of batch) {
        if (result.status === 'rejected') throw Error()
        projects.push(result.value)
      }
    }
    return { from, projects }
  }
  const google = from === 'google'
  const pages = async (base: string) => {
    const rows: Data[] = []
    let url = base
    const seen = new Set<string>()
    while (url) {
      if (seen.has(url) || seen.size >= 1000 || (!google && url !== graph && !url.startsWith(graph + '?') && !url.startsWith(graph + '/'))) throw Error()
      seen.add(url)
      const p = object(await get(url))
      rows.push(...array(google ? p.items : p.value))
      url = google ? p.nextPageToken ? base + '&pageToken=' + encodeURIComponent(String(p.nextPageToken)) : '' : String(p['@odata.nextLink'] ?? '')
    }
    return rows
  }
  const base = 'https://tasks.googleapis.com/tasks/v1'
  const lists = []
  for (const list of await pages(google ? base + '/users/@me/lists?maxResults=100' : graph)) {
    const id = encodeURIComponent(String(list.id))
    if (google) {
      const got = await pages(base + '/lists/' + id + '/tasks?maxResults=100&showHidden=true')
      lists.push({ title: list.title, items: got.map((x) => ({ ...pick(x, 'id title notes parent due status completed deleted'), links: select(x.links, 'link') })) })
    } else {
      const got = await pages(graph + '/' + id + '/tasks?$expand=checklistItems')
      lists.push({ ...pick(list, 'id displayName'), tasks: got.map((x) => {
        const rule = object(x.recurrence), pattern = object(rule.pattern)
        return {
          ...pick(x, 'id title status importance createdDateTime isReminderOn'), body: pick(object(x.body), 'content'),
          ...Object.fromEntries(['dueDateTime', 'startDateTime', 'completedDateTime', 'reminderDateTime'].map((k) => [k, pick(object(x[k]), 'dateTime timeZone')])),
          recurrence: { pattern: { ...pick(pattern, 'type interval dayOfMonth index'), daysOfWeek: strings(pattern.daysOfWeek) }, range: pick(object(rule.range), 'type endDate numberOfOccurrences') },
          checklistItems: select(x.checklistItems, 'displayName isChecked'),
        }
      }) })
    }
  }
  return { from, lists }
}

const clients = {
  async get(app: Online): Promise<string | undefined> {
    return (await pool.query('SELECT client_id FROM movein_clients WHERE app=$1', [app])).rows[0]?.client_id
  },
  async put(app: Online, id: string) {
    await pool.query('INSERT INTO movein_clients (app, client_id) VALUES ($1,$2) ON CONFLICT (app) DO UPDATE SET client_id=excluded.client_id', [app, id])
  },
}
interface Options {
  fetch?: Request
  clients?: typeof clients
  now?: () => number
  wait?: (ms: number) => Promise<void>
}
// A browser returns with its cookie. Native apps get a fresh code on the device that signed in.
/** `at`: which of our addresses the page is at (hosts.ts). */
type Back = number | 'app' | { cookie: string; at: string }
/** Only the digest is kept. A public error needs no second proof. */
type Proof = { cookie: string } | { code: string }
const cookieName = 'movein'
interface Flow { app: Online; challenge: string; back: Back; verifier: string; client: string; retry: boolean; until: number }

/** One-use imports share the provider registrations but keep all sign-in state in memory. */
export function mountMoveIn(app: Hono<{ Variables: AuthVars }>, options: Options = {}) {
  const db = options.clients ?? clients
  const now = options.now ?? Date.now
  const ask: Request = (url, init) => (options.fetch ?? fetch)(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(30000) })
  const wait = options.wait ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const counts: Counts = new Map(), claims: Counts = new Map()
  const enabled = () => signIns.filter((a) => a === 'google' ? process.env.GOOGLE_TASKS === '1' && process.env.CONNECTOR_GOOGLE_CLIENT_ID && process.env.CONNECTOR_GOOGLE_CLIENT_SECRET : a !== 'microsoft' || process.env.MICROSOFT_CLIENT_ID)
  const forming = new Map<Online, Promise<string>>()
  async function client(a: Online, old?: string) {
    if (a === 'google') return process.env.CONNECTOR_GOOGLE_CLIENT_ID!
    if (a === 'microsoft') return process.env.MICROSOFT_CLIENT_ID!
    const url = providers[a].register
    const make = async () => {
      const known = await db.get(a)
      if (known && known !== old) return known
      const r = await ask(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_name: 'Mayorly', redirect_uris: [redirect], token_endpoint_auth_method: 'none', grant_types: ['authorization_code'], response_types: ['code'], scope: providers[a].scope }),
      })
      if (!r.ok) throw Error()
      const id = object(await json(r, { left: 65536 })).client_id
      if (typeof id !== 'string' || !id || id.length > 1024) throw Error()
      await db.put(a, id)
      return id
    }
    if (!forming.has(a)) forming.set(a, make().finally(() => forming.delete(a)))
    return forming.get(a)!
  }

  // State names a single use, server-held PKCE verifier. The device keeps its own verifier.
  const key = randomBytes(32)
  const flows = new Map<string, Flow>()
  const ready = new Map<string, { body: string; until: number; proof: Proof | null }>()
  let active = 0
  const sweep = () => {
    for (const map of [flows, ready]) for (const [id, x] of map) if (x.until <= now()) map.delete(id)
  }
  const keep = (challenge: string, body: string, proof: Proof | null) => {
    if (ready.size >= 128) return false
    const bytes = Buffer.byteLength(body)
    const used = [...ready.values()].reduce((n, x) => n + Buffer.byteLength(x.body), 0)
    const error = 'This import is too large. Try one project at a time.'
    const value = bytes > MAX || used + bytes > 4 * MAX ? JSON.stringify({ error }) : body
    ready.set(challenge, { body: value, proof: value === body ? proof : null, until: now() + TTL })
    setTimeout(sweep, TTL + 1).unref()
    return value === body
  }
  const issue = async (a: Online, challenge: string, back: Back, old?: string) => {
    const id = await client(a, old)
    const verifier = nonce()
    const payload = 'movein.' + nonce()
    const state = payload + '.' + createHmac('sha256', key).update(payload).digest('base64url')
    if (flows.size >= 512) throw Error()
    flows.set(state, { app: a, challenge, back, verifier, client: id, retry: !!old, until: now() + TTL })
    setTimeout(sweep, TTL + 1).unref()
    const p = providers[a]
    return p.start + '?' + new URLSearchParams({
      response_type: 'code', client_id: id, redirect_uri: redirect, scope: p.scope, state, code_challenge: hash(verifier), code_challenge_method: 'S256',
    })
  }

  app.use('/movein/*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    c.header('Referrer-Policy', 'no-referrer')
    sweep()
    const claim = c.req.path === '/movein/claim'
    if (limited(addressOf(c), claim ? claims : counts, claim ? 900 : 60)) return c.json({ error: busy }, 429)
    await next()
  })
  app.get('/movein', (c) => c.json({ apps: enabled() }))
  app.get('/movein/:app/start', async (c) => {
    const a = c.req.param('app') as Online
    const challenge = c.req.query('c') ?? ''
    if (!enabled().includes(a) || !/^[\w-]{43}$/.test(challenge)) return c.text('Start this import in Mayorly.', 400)
    const target = c.req.query('back') ?? ''
    let back: Back
    if (target === 'page') {
      const cookie = nonce()
      setCookie(c, cookieName, cookie, {
        httpOnly: true, secure: PUBLIC_URL.startsWith('https:'), sameSite: 'Lax', path: '/movein', maxAge: TTL / 1000,
      })
      back = { cookie: hash(cookie), at: atOf(c) }
    } else if (target === 'app') back = target
    else if (/^[1-9]\d{3,4}$/.test(target) && +target >= 1024 && +target <= 65535) back = +target
    else return c.text('Start this import in Mayorly.', 400)
    try { return c.redirect(await issue(a, challenge, back)) }
    catch {
      keep(challenge, JSON.stringify({ error: failed }), null)
      return c.text(failed, 503)
    }
  })
  app.get('/movein/callback', async (c) => {
    const state = c.req.query('state') ?? ''
    const f = flows.get(state)
    if (!f) return c.text(expired, 400)
    // They know one address of ours, and this browser's cookie is at the one it began at.
    const home = typeof f.back === 'object' ? homeward(c, f.back.at) : null
    if (home) return c.redirect(home)
    // A link copied after /start must not let somebody else's browser finish this sign-in.
    if (typeof f.back === 'object' && f.back.cookie !== hash(getCookie(c, cookieName) ?? '')) return c.text(expired, 400)
    flows.delete(state)
    const p = providers[f.app]
    const code = c.req.query('code')
    let error = 'Sign-in was cancelled. You can try again or choose a file.'
    let body = ''
    const full = active >= 4 || ready.size >= 128
    if (full) error = busy
    else {
      active++
      try {
        const response = code ? await ask(p.token, form({
          grant_type: 'authorization_code', client_id: f.client, redirect_uri: redirect, code, code_verifier: f.verifier,
          ...secretOf(f.app),
        })) : null
        const data = response ? object(await json(response, { left: 65536 })) : {}
        const reason = data.error ?? c.req.query('error')
        if (!f.retry && 'register' in p && (reason === 'invalid_client' || reason === 'unknown_client')) {
          return c.redirect(await issue(f.app, f.challenge, f.back, f.client))
        }
        if (response) {
          const token = data.access_token
          if (!response.ok || typeof token !== 'string' || !token) throw Error()
          try {
            body = JSON.stringify(await tasks(f.app, token, ask, wait))
          } finally {
            if ('revoke' in p) {
              const auth = f.app === 'todoist' ? { Authorization: 'Basic ' + Buffer.from(f.client + ':').toString('base64') } : undefined
              await ask(p.revoke, { ...form({ token, client_id: f.client, token_type_hint: 'access_token' }), headers: auth }).catch(() => {})
            }
          }
        }
      } catch { error = failed } finally { active-- }
    }
    const receipt = nonce()
    const proof = typeof f.back === 'object' ? { cookie: f.back.cookie } : { code: hash(receipt) }
    if (!keep(f.challenge, body || JSON.stringify({ error }), body ? proof : null)) return c.text('There is no room for this import. Try one project at a time.', 503)
    if (typeof f.back === 'object') return c.text(body ? 'Done. Go back to Mayorly.' : error)
    const to = f.back === 'app' ? 'mayorly://movein' : `http://127.0.0.1:${f.back}/movein`
    return c.redirect(to + '?code=' + receipt)
  })
  app.post('/movein/claim', bodyLimit({ maxSize: 2048 }), async (c) => {
    const { verifier, code } = object(await c.req.json().catch(() => null))
    if (typeof verifier !== 'string' || !/^[\w.~\-]{43,128}$/.test(verifier)) return c.json({ error: expired }, 400)
    const challenge = hash(verifier)
    const result = ready.get(challenge)
    if (!result) return c.body(null, 202)
    const proof = result.proof
    if (proof && ('cookie' in proof
      ? proof.cookie !== hash(getCookie(c, cookieName) ?? '')
      : typeof code !== 'string' || proof.code !== hash(code))) return c.body(null, 202)
    ready.delete(challenge)
    return c.body(result.body, 200, { 'Content-Type': 'application/json' })
  })
}
