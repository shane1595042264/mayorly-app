import { createHash, randomBytes } from 'node:crypto'
import type { Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type * as z from 'zod/v4'
import { cut } from '../../src/core/format'
import { holding } from '../../src/shared/flowview'
import { NAME_MAX, TOKENS_MOST, type ApiAnswer, type ApiToken } from '../../src/shared/api'
import * as edits from '../../src/shared/edits'
import { parseTime, type EntryEdit, type Sketch } from '../../src/shared/edits'
import { writtenBy } from '../../src/shared/sync-writer'
import { entryFull, ToolError } from '../../src/shared/views'
import { hashOf } from './addresses.js'
import { requireAuth, type AuthVars } from './auth.js'
import { asking, asNow, asOwner, clearEntry, deskView, findLedger, ledgersView, load, zoneOf, type Written } from './connector/account.js'
import { dayAt, openTasks, tomorrowIn, type Entry, type MayorlyState } from './connector/core.js'
import { AT_ONCE, change, oneByOne } from './connector/edit.js'
import { PUBLIC_URL } from './connector/oauth.js'
import { entryEditShape, newEntryShape } from './connector/tools.js'
import { pool } from './db.js'
import { inTurn, jsonOf } from './document.js'
import { madeWith } from './events.js'
import { dropHook, setHook, wakeHook } from './hooks.js'
import { addressOf, limited, secondsLeft, type Counts } from './limits.js'
import { AccountFull, writeNext } from './write.js'

// A plain API for Shortcuts, Zapier, n8n and scripts (docs/api.md): the open tasks, the ledgers and the desk to read,
// tasks to add, change, clear, open again and throw away. It knows what the connector knows and goes the same way: its
// views (shared/views.ts), its edits (shared/edits.ts) and whose edit each is (connector/account.ts, edit.ts), so a
// script claims no desk and reads no more of an account than an assistant does.
//
// Who asks is told by a token the person makes in Settings and gives a name: seen once, kept as a hash, read only or
// read and change. Each ends there, with Sign out everywhere and with the account.

const TOKEN = /^may_[A-Za-z0-9_-]{43}$/
const newToken = () => `may_${randomBytes(32).toString('base64url')}`

/** Of one account in ten minutes, by all of its tokens together. A change may be a hundred tasks. */
const READS_MAX = 600
const WRITES_MAX = 300
/** Tokens that open nothing, from one place in ten minutes. */
const STRANGERS_MAX = 60
/** Tokens made and addresses set, by one account in ten minutes: setting one calls it. */
const SET_MAX = 30
const [reads, writes, strangers, sets]: Counts[] = [new Map(), new Map(), new Map(), new Map()]

const BODY_MAX = 2 * 1024 * 1024
const PAGE_MOST = 200

// ---- What is said no with ----

type Code = 'bad_request' | 'unauthorized' | 'read_only' | 'not_found' | 'refused' | 'too_large' | 'too_many' | 'failed'
const STATUS = { bad_request: 400, unauthorized: 401, read_only: 403, not_found: 404, refused: 422, too_large: 413, too_many: 429, failed: 500 } as const
class Refused extends Error {
  constructor(readonly code: Code, message: string) {
    super(message)
  }
}
const no = (c: Context, code: Code, error: string) => c.json({ error, code }, STATUS[code])

const NO_TASK = 'There is no task with that id. GET /v1/tasks has the ids of the open ones.'

/** What the edits say is said to an assistant with tools; a script is told of the addresses it has. */
const TOLD: [RegExp, string][] = [
  [/Put it back with mayorly_restore_entry first\./g, 'POST /v1/tasks/<id>/reopen brings it back.'],
  [/mayorly_restore_entry brings it back\./g, 'POST /v1/tasks/<id>/reopen brings it back.'],
  [/mayorly_list_ledgers lists them[^.]*\./g, 'GET /v1/ledgers lists them.'],
  [/mayorly_list_entries (?:or search )?gives ids\./g, 'GET /v1/tasks has the ids.'],
]
export const forScripts = (said: string): string =>
  TOLD.reduce((t, [from, to]) => t.replace(from, to), said).split(/(?<=\.) /).filter((x) => !/mayorly_/.test(x)).join(' ').trim() || 'Mayorly would not do that.'

/** What is wrong with a body, in one sentence with the field it is about. */
function wrongWith(err: z.ZodError): string {
  const i = err.issues[0]
  const at = i.path.map(String).join('.')
  const unknown = i.code === 'unrecognized_keys' ? i.keys.map((k) => `"${k}"`).join(', ') : null
  if (unknown) return `There is no field ${unknown}${at ? ` in ${at}` : ''}. docs/api.md lists them.`
  return `${at ? `${at}: ` : ''}${i.message}.`
}

// ---- Who asks ----

interface Bearer { id: string; user: string; name: string; change: boolean }

async function bearer(c: Context): Promise<Bearer> {
  c.header('Cache-Control', 'no-store')
  const said = /^Bearer (\S+)$/.exec(c.req.header('authorization') ?? '')?.[1] ?? ''
  const { rows } = TOKEN.test(said)
    ? await pool.query<{ id: string; user: string; name: string; change: boolean; used_at: Date | null }>('SELECT id, user_id AS "user", name, can_change AS "change", used_at FROM api_tokens WHERE hash = $1', [hashOf(said)])
    : { rows: [] }
  const who = rows[0]
  if (!who) {
    const from = addressOf(c)
    if (limited(from, strangers, STRANGERS_MAX)) throw tooMany(c, strangers, from)
    c.header('WWW-Authenticate', 'Bearer realm="Mayorly"')
    throw new Refused('unauthorized', said ? 'That token opens nothing: it was ended, or it is not one of Mayorly\'s. Make a new one in Mayorly\'s Settings, under API.' : 'Send a token: Authorization: Bearer may_... You make one in Mayorly\'s Settings, under API.')
  }
  // To the minute, which is near enough for "used 5 min ago".
  if (!who.used_at || Date.now() - who.used_at.getTime() > 60_000) await pool.query('UPDATE api_tokens SET used_at = now() WHERE id = $1', [who.id])
  return who
}

function tooMany(c: Context, table: Counts, key: string): Refused {
  const s = secondsLeft(key, table)
  c.header('Retry-After', String(s))
  return new Refused('too_many', `Too many requests. Try again in ${s < 60 ? `${s} seconds` : `${Math.ceil(s / 60)} minutes`}.`)
}

/** An answer, or a no in words. What goes wrong here is logged without what it was about. */
const answer = (fn: (c: Context, who: Bearer) => Promise<Response>, changes = false) => async (c: Context) => {
  try {
    const who = await bearer(c)
    if (changes && !who.change) throw new Refused('read_only', 'This token can only read. Make one that can read and change in Mayorly\'s Settings, under API.')
    const table = changes ? writes : reads
    if (limited(who.user, table, changes ? WRITES_MAX : READS_MAX)) throw tooMany(c, table, who.user)
    return await fn(c, who)
  } catch (err) {
    if (err instanceof Refused) return no(c, err.code, err.message)
    if (err instanceof AccountFull) return no(c, 'refused', err.message)
    if (err instanceof ToolError) return no(c, 'refused', forScripts(err.message))
    console.error(`[api] ${c.req.method} ${c.req.routePath} failed:`, (err as Error)?.name ?? 'unknown')
    return no(c, 'failed', 'Mayorly could not do that just now. Try again in a moment.')
  }
}

// ---- Reading ----

/** A look at the account with its desk as it is now. `at`: the time by the clock the desk runs on. */
async function look<T>(who: Bearer, view: (s: MayorlyState, at: number, sent: MayorlyState) => T): Promise<T> {
  return inTurn(async () => {
    const { rows } = await pool.query<{ state: unknown }>('SELECT state FROM states WHERE user_id = $1', [who.user])
    const sent = load(rows[0]?.state ?? null)
    const now = Date.now()
    return asking.run({ user: who.user, script: true }, () => {
      const owner = asOwner(sent, now)
      return view(owner?.s ?? sent, owner?.ctx.now ?? now, sent)
    })
  })
}

/** A task as the API tells it: all there is on it, its days in the account's own zone. */
export function taskOut(s: MayorlyState, e: Entry, now: number) {
  const full = entryFull(s, e, now)
  return { ...full, ledger: typeof full.ledger === 'string' ? null : full.ledger, state: s.trash.some((x) => x.id === e.id) ? 'deleted' : full.state, created: new Date(e.createdAt).toISOString() }
}

const FILTERS = ['ledger', 'due_before', 'tag', 'q', 'limit', 'offset']
const whole = (said: string | undefined, or: number, most: number, name: string): number => {
  if (said === undefined) return or
  if (!/^\d+$/.test(said) || Number(said) > most) throw new Refused('bad_request', `${name} is a whole number up to ${most}.`)
  return Number(said)
}

/** The start of a day said as today, tomorrow or 2026-12-14, or a moment with its time, in the account's zone. */
function before(s: MayorlyState, said: string, now: number): number {
  const tz = zoneOf(s)
  return parseTime(said === 'today' ? dayAt(now, tz) : said === 'tomorrow' ? tomorrowIn(now, tz) : said, tz)
}

function tasksView(s: MayorlyState, now: number, q: Record<string, string>) {
  const odd = Object.keys(q).find((k) => !FILTERS.includes(k))
  if (odd) throw new Refused('bad_request', `There is no filter "${odd}". There are ${FILTERS.join(', ')}.`)
  const [limit, offset] = [whole(q.limit, 50, PAGE_MOST, 'limit'), whole(q.offset, 0, 1_000_000, 'offset')]
  let tasks = openTasks(s)
  if (q.ledger !== undefined) {
    const l = findLedger(s, q.ledger)
    if (!l) throw new Refused('bad_request', `No ledger is called "${cut(q.ledger, 80)}". GET /v1/ledgers lists them; "tray" is what is filed nowhere.`)
    tasks = tasks.filter((e) => e.ledgerId === (l === 'tray' ? null : l.id))
  }
  if (q.due_before !== undefined) {
    const t = before(s, q.due_before, now)
    tasks = tasks.filter((e) => e.due && e.due < t)
  }
  if (q.tag !== undefined) {
    const tag = q.tag.trim().replace(/^#/, '').toLowerCase()
    tasks = tasks.filter((e) => e.tags?.some((t) => t.toLowerCase() === tag))
  }
  if (q.q?.trim()) tasks = holding(s, tasks, cut(q.q, 300), now)
  const page = tasks.slice(offset, offset + limit)
  const next = offset + page.length
  return { tasks: page.map((e) => taskOut(s, e, now)), total: tasks.length, ...(next < tasks.length ? { next_offset: next } : {}), time_zone: zoneOf(s) }
}

/** A task by its id, thrown away or not. */
const find = (s: MayorlyState, id: string): Entry => {
  const e = s.entries.find((x) => x.id === id) ?? s.trash.find((x) => x.id === id)
  if (!e) throw new Refused('not_found', NO_TASK)
  return e
}

// ---- Changing ----

/** A change written as the next revision, signed with the token's name, as an assistant's is with its own. */
const save = <T>(who: Bearer, fn: (raw: unknown, now: number) => Written<T>): Promise<T> =>
  madeWith.run(who.id, () => writeNext(who.user, writtenBy(who.name), (raw, now) => asking.run({ user: who.user, script: true }, () => fn(raw, now))))

type New = { line: string; notes?: string } | (EntryEdit & { title: string })
type Made = { ok: true; new: boolean; kind: 'task' | 'couch' | 'chore'; id: string; title: string } | { why: string }

/** What one item of a request asks for: a line as it is typed into Capture, or a task with its fields. */
function readNew(item: unknown): New | { why: string } {
  if (typeof item === 'string') item = { line: item }
  if (!item || typeof item !== 'object' || Array.isArray(item)) return { why: 'A task is a line, such as "water the ferns tomorrow", or an object with a title.' }
  const x = item as Record<string, unknown>
  if ('line' in x) {
    const { line, notes, ...rest } = x
    const more = Object.keys(rest)[0]
    if (more) return { why: `A line has notes beside it and nothing else, and here is "${more}". Give a title instead of a line, and the fields with it.` }
    if (typeof line !== 'string' || !line.trim()) return { why: 'The line is empty.' }
    if (line.length > 500) return { why: 'A line has 500 characters at most. The rest can go into notes.' }
    if (notes !== undefined && (typeof notes !== 'string' || notes.length > 2000)) return { why: 'notes: words, 2000 characters at most.' }
    return { line: line.replace(/\s+/g, ' '), ...(notes ? { notes } : {}) }
  }
  if (!('title' in x)) return { why: 'A task needs a title, or a line as it is typed into Capture.' }
  const read = newEntryShape.safeParse(x)
  return read.success ? read.data : { why: wrongWith(read.error) }
}

/** The body of POST /v1/tasks: JSON, a form with a line or a title, or plain text with a task a line. */
export function readBody(type: string, body: string): { items: unknown[]; many: boolean } {
  const text = body.trim()
  if (!text) throw new Refused('bad_request', 'Nothing was sent. Send {"line": "water the ferns tomorrow"}.')
  const json = jsonOf(text)
  if (json !== null && typeof json !== 'number') {
    const inside = (json as { tasks?: unknown }).tasks
    const list = Array.isArray(json) ? json : Array.isArray(inside) ? inside : null
    return list ? { items: list, many: true } : { items: [json], many: false }
  }
  if (/json/i.test(type)) throw new Refused('bad_request', 'That is not JSON. Send {"line": "water the ferns tomorrow"}.')
  if (/x-www-form-urlencoded/i.test(type) && /(^|&)(line|title)=/.test(text)) return { items: [Object.fromEntries(new URLSearchParams(text))], many: false }
  const lines = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)
  return { items: lines, many: lines.length > 1 }
}

/** Makes one on the draft. `id`: what it is called when the request has a key, so that it is there once however often that comes. */
function makeOne(d: Sketch, item: New, id: string | undefined): Made {
  const kinds = [['task', d.s.entries], ['task', d.s.trash], ['couch', d.s.leisure]] as const
  if (id) for (const [kind, all] of kinds) {
    const x = (all as readonly { id: string; title: string }[]).find((y) => y.id === id)
    if (x) return { ok: true, new: false, kind, id, title: x.title }
  }
  if (!('line' in item)) {
    const { entry } = edits.createEntry(d, item)
    return { ok: true, new: true, kind: 'task', id: entry.id, title: entry.title }
  }
  const was = d.s
  d.do({ type: 'entry/capture', text: item.line, ...(item.notes ? { notes: item.notes } : {}) })
  for (const [kind, from, to] of [['task', was.entries, d.s.entries], ['couch', was.leisure, d.s.leisure], ['chore', was.chores ?? [], d.s.chores ?? []]] as const) {
    const had = new Set(from.map((x) => x.id))
    const x = (to as readonly { id: string; title: string }[]).find((y) => !had.has(y.id))
    if (x) return { ok: true, new: true, kind, id: x.id, title: x.title }
  }
  throw new ToolError('Mayorly made nothing of that line. A chore or a couch item of that name may be there already.')
}

const idFor = (user: string, key: string, i: number) => `api-${createHash('sha256').update(`${user}\n${key}\n${i}`).digest('base64url').slice(0, 24)}`

/** Up to a hundred in one write. Each item of the answer is what became of the item in its place. */
function addTasks(raw: unknown, items: unknown[], user: string, key: string, now: number) {
  let next: string | undefined
  // The first new thing an item makes is the item itself, and it takes the id.
  const name = () => { const x = next; next = undefined; return x }
  return change(raw, now, (d) => {
    const made = oneByOne(d, items, (d, item, i) => {
      const read = readNew(item)
      if ('why' in read) return read
      const id = key ? idFor(user, key, i) : undefined
      next = id
      try {
        return makeOne(d, read, id)
      } finally {
        next = undefined
      }
    })
    return made.map((m) => ('why' in m ? { ok: false as const, error: forScripts(m.why) } : m.kind === 'task' ? { ok: true as const, new: m.new, kind: m.kind, task: taskOut(d.s, find(d.s, m.id), d.ctx.now) } : m))
  }, { name })
}

const idIn = (c: Context) => c.req.param('id') ?? ''
/** On the account's own list and not in the trash. */
const listed = (raw: unknown, id: string) => {
  const s = load(raw)
  const e = find(s, id)
  if (s.trash.some((x) => x.id === e.id)) throw new Refused('refused', 'That task is in the trash. POST /v1/tasks/<id>/reopen brings it back.')
  return e
}

// ---- Its tokens, in Settings ----

interface TokenRow { id: string; name: string; can_change: boolean; created_at: Date; used_at: Date | null; hook_url: string | null; hook_heard_at: Date | null; hook_failing_since: Date | null; hook_error: string | null; hook_ended_at: Date | null }
async function tokensOf(userId: string): Promise<ApiToken[]> {
  const { rows } = await pool.query<TokenRow>(
    'SELECT id, name, can_change, created_at, used_at, hook_url, hook_heard_at, hook_failing_since, hook_error, hook_ended_at FROM api_tokens WHERE user_id = $1 ORDER BY created_at DESC, id', [userId])
  const iso = (d: Date | null) => d?.toISOString() ?? null
  return rows.map((r) => ({
    id: r.id, name: r.name, change: r.can_change, made: r.created_at.toISOString(), used: iso(r.used_at),
    hook: r.hook_url ? { url: r.hook_url, heard: iso(r.hook_heard_at), failing: iso(r.hook_failing_since), error: r.hook_error, ended: iso(r.hook_ended_at) } : null,
  }))
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function mountTokens(app: Hono<{ Variables: AuthVars }>) {
  const all = async (c: Context, extra: Partial<ApiAnswer> = {}) => {
    c.header('Cache-Control', 'no-store')
    return c.json({ at: `${PUBLIC_URL}/v1`, tokens: await tokensOf(c.get('userId')), ...extra } satisfies ApiAnswer)
  }
  const often = (c: Context) => limited(c.get('userId'), sets, SET_MAX)
  const SLOWLY = { error: 'Too many at once. Try again in a few minutes.' }
  const GONE = { error: 'That token is gone.' }
  const small = bodyLimit({ maxSize: 8 * 1024, onError: (c) => c.json({ error: 'That is too long.' }, 413) })
  /** One of theirs, or nothing. */
  const mine = (c: Context) => (UUID.test(idIn(c)) ? idIn(c) : null)

  app.get('/api/tokens', requireAuth, (c) => all(c))
  app.post('/api/tokens', requireAuth, small, async (c) => {
    if (often(c)) return c.json(SLOWLY, 429)
    const body = jsonOf(await c.req.text()) as { name?: unknown; change?: unknown } | null
    const name = cut((typeof body?.name === 'string' ? body.name : '').replace(/[\p{C}\s]+/gu, ' ').trim(), NAME_MAX).trim()
    if (!name) return c.json({ error: 'Give it a name, so that you know it again.' }, 400)
    const token = newToken()
    // Counted in the same breath, so that two at once are not one too many.
    const { rows } = await pool.query('INSERT INTO api_tokens (user_id, name, hash, can_change) SELECT $1, $2, $3, $4 WHERE (SELECT count(*) FROM api_tokens WHERE user_id = $1) < $5 RETURNING id', [c.get('userId'), name, hashOf(token), body?.change === true, TOKENS_MOST])
    if (!rows.length) return c.json({ error: `${TOKENS_MOST} tokens are as many as an account has. End one you no longer use.` }, 409)
    return all(c, { token })
  })
  app.delete('/api/tokens/:id', requireAuth, async (c) => {
    // One that is gone already is what was asked for.
    if (mine(c)) await pool.query('DELETE FROM api_tokens WHERE id = $1 AND user_id = $2', [mine(c), c.get('userId')])
    return all(c)
  })
  app.put('/api/tokens/:id/hook', requireAuth, small, async (c) => {
    if (often(c)) return c.json(SLOWLY, 429)
    const body = jsonOf(await c.req.text()) as { url?: unknown } | null
    const id = mine(c)
    const set = id && (await setHook(c.get('userId'), id, typeof body?.url === 'string' ? body.url : ''))
    if (!set) return c.json(GONE, 404)
    return 'why' in set ? c.json({ error: set.why }, 400) : all(c, { secret: set.secret, answered: set.heard })
  })
  app.delete('/api/tokens/:id/hook', requireAuth, async (c) => {
    const id = mine(c)
    return id && (await dropHook(c.get('userId'), id)) ? all(c) : c.json(GONE, 404)
  })
  app.post('/api/tokens/:id/hook/again', requireAuth, async (c) => {
    if (often(c)) return c.json(SLOWLY, 429)
    const id = mine(c)
    const woken = id && (await wakeHook(c.get('userId'), id))
    return woken ? all(c, { answered: woken.heard }) : c.json(GONE, 404)
  })
}

// ---- The addresses ----

export function mountApi(app: Hono<{ Variables: AuthVars }>) {
  mountTokens(app)

  // From a page as well: there is no cookie here, and whoever has the token may use it from wherever they are.
  app.use('/v1/*', async (c, next) => {
    c.header('Access-Control-Allow-Origin', '*')
    c.header('Access-Control-Expose-Headers', 'Retry-After')
    if (c.req.method !== 'OPTIONS') return next()
    c.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS')
    c.header('Access-Control-Allow-Headers', 'Authorization, Content-Type, Idempotency-Key')
    c.header('Access-Control-Max-Age', '86400')
    return c.body(null, 204)
  })
  const body = bodyLimit({ maxSize: BODY_MAX, onError: (c) => no(c, 'too_large', 'That is more than 2 MB. Send fewer tasks at once.') })

  app.get('/v1/tasks', answer(async (c, who) => c.json(await look(who, (s, at) => tasksView(s, at, c.req.query())))))
  app.get('/v1/tasks/:id', answer(async (c, who) => c.json(await look(who, (s, at) => ({ task: taskOut(s, find(s, idIn(c)), at), time_zone: zoneOf(s) })))))
  app.get('/v1/ledgers', answer(async (c, who) => c.json(await look(who, (s) => { const { ledgers, tray } = ledgersView(s); return { ledgers, tray } }))))
  app.get('/v1/desk', answer(async (c, who) => c.json(await look(who, (_s, _at, sent) => deskView(sent, Date.now())))))

  app.post('/v1/tasks', body, answer(async (c, who) => {
    const key = (c.req.header('idempotency-key') ?? '').trim()
    if (key.length > 200) throw new Refused('bad_request', 'Idempotency-Key has 200 characters at most.')
    const { items, many } = readBody(c.req.header('content-type') ?? '', await c.req.text())
    if (!items.length || items.length > AT_ONCE) throw new Refused('bad_request', `One to ${AT_ONCE} tasks at a time; there are ${items.length}.`)
    const results = await save(who, (raw, now) => addTasks(raw, items, who.user, key, now))
    if (many) return c.json({ made: results.filter((r) => r.ok && r.new).length, refused: results.filter((r) => !r.ok).length, results })
    const [one] = results
    if (!one.ok) throw new Refused('refused', one.error)
    return c.json(one, one.new ? 201 : 200)
  }, true))

  app.patch('/v1/tasks/:id', body, answer(async (c, who) => {
    const said = jsonOf(await c.req.text())
    if (!said || typeof said !== 'object' || Array.isArray(said)) throw new Refused('bad_request', 'Send the fields to change as JSON, such as {"due": "2026-12-14"}.')
    const read = entryEditShape.safeParse(said)
    if (!read.success) throw new Refused('bad_request', wrongWith(read.error))
    if (!Object.keys(read.data).length) throw new Refused('bad_request', 'Nothing to change was given. Name at least one field.')
    return c.json(await save(who, (raw, now) => change(raw, now, (d) => {
      listed(raw, idIn(c))
      edits.updateEntry(d, idIn(c), read.data)
      return { task: taskOut(d.s, find(d.s, idIn(c)), d.ctx.now) }
    })))
  }, true))

  app.post('/v1/tasks/:id/clear', answer(async (c, who) => c.json(await save(who, (raw, now) => {
    listed(raw, idIn(c))
    const { doc, result } = clearEntry(raw, idIn(c), now)
    const s = asNow(load(doc ?? raw), now)
    return { doc, result: { task: taskOut(s, find(s, idIn(c)), now), coins_earned: result.coins_earned } }
  })), true))

  /** Cleared or thrown away, it is on the list again. */
  app.post('/v1/tasks/:id/reopen', answer(async (c, who) => c.json(await save(who, (raw, now) => change(raw, now, (d) => {
    find(d.s, idIn(c))
    edits.restoreEntry(d, idIn(c))
    return { task: taskOut(d.s, find(d.s, idIn(c)), d.ctx.now) }
  }))), true))

  app.delete('/v1/tasks/:id', answer(async (c, who) => c.json(await save(who, (raw, now) => change(raw, now, (d) => {
    const e = find(d.s, idIn(c))
    // Asked twice, it is in the trash once.
    if (!d.s.trash.some((x) => x.id === e.id)) edits.deleteEntry(d, e.id)
    return { task: taskOut(d.s, find(d.s, e.id), d.ctx.now) }
  }))), true))

  app.all('/v1', (c) => c.json({ name: 'Mayorly', guide: 'https://github.com/shane1595042264/mayorly-app/blob/main/docs/api.md', tasks: `${PUBLIC_URL}/v1/tasks` }))
  app.all('/v1/*', (c) => no(c, 'not_found', `There is no ${c.req.method} ${cut(c.req.path, 80)}. docs/api.md lists what there is.`))
}
