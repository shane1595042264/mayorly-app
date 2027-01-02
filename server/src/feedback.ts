import type { Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cut } from '../../src/core/format'
import type { FeedbackHistory, FeedbackItem, FeedbackState } from '../../src/shared/feedback'
import { standingOf } from './admin.js'
import { requireAuth, userById, userFromHeader, type AuthVars, type User } from './auth.js'
import { pool } from './db.js'
import { jsonOf } from './document.js'
import { addressOf, limited, type Counts } from './limits.js'

// Feedback from any Mayorly (desktop, phone, signed in or not) becomes a ticket on the founder's
// Jira board, with the screenshot attached when one came. The Jira token lives only here, in
// the server's environment: JIRA_SITE (a1595042264.atlassian.net), JIRA_EMAIL, JIRA_TOKEN and
// JIRA_PROJECT (MAYOR). Without them the route answers 503 and the apps say feedback is off.
//
// GET /feedback is the way back (MAYOR-74): what you sent and where it stands, and the board, so
// anyone signed in can see what is coming. Whose words are shown to whom is `boardFor`.

const env = (k: string, or = '') => process.env[k] ?? or
const SITE = env('JIRA_SITE')
const EMAIL = env('JIRA_EMAIL')
const TOKEN = env('JIRA_TOKEN')
const PROJECT = env('JIRA_PROJECT', 'MAYOR')
const ISSUE_TYPE = env('JIRA_ISSUE_TYPE', 'Bug')
const BASE = `https://${SITE}/rest/api/3`

/** A screenshot as a data URL is about 1.4 MB for a big Retina window; room for that and the text. */
const LIMIT = 12 * 1024 * 1024
/** The same from somebody nobody knows: a picture of a megabyte, which is a third longer as a data URL, and the text. */
const OPEN_PICTURE = 1024 * 1024
const OPEN_LIMIT = Math.ceil(OPEN_PICTURE * 4 / 3) + 64 * 1024
const OPEN_TOO_BIG = 'Signed out, a picture can be 1 MB at most. Sign in, or send it without the picture.'
const TEXT_MAX = 8000
const HOUR_MS = 60 * 60_000
const DAY_MS = 24 * HOUR_MS

// How much is taken. Each of these becomes a ticket on somebody's board, so one script could bury every other. By the
// account where there is one; by the address where there is none, and all of those together, since addresses are easily
// had. Nobody who writes by hand comes near any of them, and signed in, somebody else's flood keeps nobody out.
const PER_HOUR = 20
const PER_DAY = 60
/** Signed in or not, from one address: a whole office may sit behind it. */
const ADDRESS_HOUR = 100
const UNSIGNED_HOUR = 60
const UNSIGNED_DAY = 200
const hours: Counts = new Map()
const days: Counts = new Map()
const addresses: Counts = new Map()
const unsigned: Counts = new Map()
const unsignedDays: Counts = new Map()

/** Why one more is not taken from this sender, an account or an address; null when it is. */
function tooMuch(sender: string): string | null {
  if (limited(sender, hours, PER_HOUR, HOUR_MS)) return 'That is a lot of feedback for one hour. Try again later.'
  if (limited(sender, days, PER_DAY, DAY_MS)) return 'That is a lot of feedback for one day. Try again tomorrow.'
  return null
}

function tooMuchHere(address: string, userId: string | null): string | null {
  if (limited(address, addresses, ADDRESS_HOUR, HOUR_MS)) return 'That is a lot of feedback from one place. Try again in an hour.'
  const why = tooMuch(userId ?? address)
  if (why || userId) return why
  return limited('all', unsigned, UNSIGNED_HOUR, HOUR_MS) || limited('all', unsignedDays, UNSIGNED_DAY, DAY_MS)
    ? 'A lot of feedback is coming in just now from people who are not signed in. Sign in and send it again, or try later.'
    : null
}

const auth = () => 'Basic ' + Buffer.from(`${EMAIL}:${TOKEN}`).toString('base64')

/** Plain text as Atlassian's document format: one paragraph per line. */
function adf(text: string) {
  return {
    type: 'doc',
    version: 1,
    content: text.split('\n').map((line) => (line.trim() ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph', content: [] })),
  }
}

export interface FeedbackBody {
  id?: unknown
  text?: unknown
  platform?: unknown
  version?: unknown
  screenshot?: unknown
}

/** A NUL is the one character Postgres keeps in no text. */
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replaceAll('\u0000', '').slice(0, max) : '')
/** What the client says of itself goes on a line of its own under the text, so it is one line. */
const line = (v: unknown, max: number) => str(v, max).replace(/\s+/g, ' ').trim() || 'unknown'

// ---- The board ----

/** On every ticket the apps file: somebody's words, written to the person who makes Mayorly. */
const FROM_APP = 'feedback'
/** And how each of their titles begins. Either says so, since tidying the board can take one off. */
const TITLED = /^\s*\[feedback\]\s*/i
/** Set by hand on the board: shows a ticket the apps filed to everyone, by its title. */
const PUBLIC = 'public'
/** Set by hand on the board, or by whoever begins with the word: keeps a ticket out of the apps. */
const PRIVATE = 'private'
/** Somebody found a hole and says so first (SECURITY.md): never shown to others, whatever is done with the board. */
const SAYS_PRIVATE = /^\s*(?:private|security)\b/i

/** What the client calls itself, as a label; never one of the three that decide who sees a ticket. */
const platformLabel = (platform: string) => {
  const l = platform.replace(/\W+/g, '-')
  return [FROM_APP, PUBLIC, PRIVATE].includes(l.toLowerCase()) ? 'unknown' : l
}

interface Ticket {
  key: string
  title: string
  labels: string[]
  /** Filed by an app, going by its label or its title. */
  fromApp: boolean
  state: FeedbackState
  createdAt: string
  changedAt: string | null
}

const STATES: Record<string, FeedbackState> = { new: 'todo', indeterminate: 'doing', done: 'done' }
/** The whole board is read at most this often, however many people look. */
const BOARD_MS = 60_000
/** How long a look waits for a newer board than the one in hand, and for the first one. The read goes on behind either way. */
const WAIT_MS = 3_000
const FIRST_WAIT_MS = 10_000
/** A ticket is not in Jira's search the moment it is filed; until then it is To do. */
const INDEX_LAG_MS = 5 * 60_000
/** Done this long ago is no news to somebody who did not ask for it. */
const DONE_LATELY_MS = 30 * 24 * 3_600_000
const PAGES = 10

let board: { at: number; tickets: Ticket[] } | null = null
let reading: Promise<void> | null = null
/** Not asked again before this, after Jira refused or could not be reached. */
let restUntil = 0
/** The shortest such rest. */
const REST_MS = 30_000

const iso = (v: unknown): string | null => {
  const t = typeof v === 'string' ? Date.parse(v) : NaN
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

interface Issue {
  key: string
  fields: { summary?: string; status?: { statusCategory?: { key?: string } }; labels?: string[]; created?: string; statuscategorychangedate?: string; description?: { content?: { content?: { text?: string }[] }[] } | null }
}

/** Everything a search finds, page after page. */
async function search(jql: string, fields: string[]): Promise<Issue[]> {
  const found: Issue[] = []
  let nextPageToken: string | undefined
  for (let page = 0; page < PAGES; page++) {
    const res = await fetch(`${BASE}/search/jql`, {
      method: 'POST',
      headers: { Authorization: auth(), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ jql, fields, maxResults: 100, nextPageToken }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) {
      const wait = Number(res.headers.get('retry-after'))
      throw Object.assign(new Error(`Jira answered ${res.status}: ${(await res.text()).slice(0, 300)}`), { restMs: Math.min(10 * 60_000, Math.max(REST_MS, Number.isFinite(wait) ? wait * 1000 : 0)) })
    }
    const data = (await res.json()) as { issues?: Issue[]; nextPageToken?: string; isLast?: boolean }
    found.push(...(data.issues ?? []))
    nextPageToken = data.nextPageToken
    if (data.isLast !== false || !nextPageToken) break
  }
  return found
}

/** Every ticket by title, labels, state and dates: never its text, nor who wrote it, which can name people. */
async function readBoard(): Promise<Ticket[]> {
  const found = await search(`project = "${PROJECT}" ORDER BY created DESC`, ['summary', 'status', 'labels', 'created', 'statuscategorychangedate'])
  // Jira shows an account that may not see a project an empty one, and a token it no longer knows the same.
  if (!found.length) throw new Error('Jira shows no tickets: the token may have ended, or not see the project')
  return found.map(({ key, fields: f }) => ({
    key,
    title: (f.summary ?? '').replace(TITLED, '').trim() || key,
    labels: (f.labels ?? []).map((l) => l.toLowerCase()),
    fromApp: TITLED.test(f.summary ?? '') || (f.labels ?? []).some((l) => l.toLowerCase() === FROM_APP),
    state: STATES[f.status?.statusCategory?.key ?? ''] ?? 'todo',
    createdAt: iso(f.created) ?? new Date(0).toISOString(),
    changedAt: iso(f.statuscategorychangedate),
  }))
}

/** The board as of the last minute; the copy before it while Jira cannot be read; null when there is none. */
async function currentBoard(): Promise<{ at: number; tickets: Ticket[] } | null> {
  const now = Date.now()
  if (!SITE || !EMAIL || !TOKEN) return null
  if ((!board || now - board.at > BOARD_MS) && now >= restUntil) {
    reading ??= readBoard()
      .then((tickets) => {
        board = { at: Date.now(), tickets }
        if (owed) void adopt()
      })
      .catch((err: unknown) => {
        restUntil = Date.now() + ((err as { restMs?: number }).restMs ?? REST_MS)
        console.error('[feedback] could not read the board:', err instanceof Error ? err.message : err)
      })
      .finally(() => void (reading = null))
    await Promise.race([reading, new Promise((done) => setTimeout(done, board ? WAIT_MS : FIRST_WAIT_MS))])
  }
  return board
}

/** The last ticket filed before the server kept who sent what (MAYOR-74). */
const LAST_UNKEPT = 83

/**
 * Feedback sent before the server kept it, taken into the accounts that sent it, so their history
 * starts where they did: every ticket ends with the three lines the route writes under the words, the
 * first naming the account. Only the tickets from before, whose last lines were all checked by hand.
 */
async function adoptEarlier(): Promise<number> {
  const old = await search(`project = "${PROJECT}" AND labels = "${FROM_APP}" AND key <= "${PROJECT}-${LAST_UNKEPT}"`, ['description', 'created'])
  let kept = 0
  for (const { key, fields: f } of old) {
    const lines = (f.description?.content ?? []).map((p) => (p.content ?? []).map((t) => t.text ?? '').join(''))
    const [from = '', platform = '', version = ''] = lines.slice(-3)
    const email = /^From: .*<([^<>\s]+@[^<>\s]+)>$/.exec(from)?.[1]
    const text = lines.slice(0, -3).join('\n').trim()
    if (!email || !text || !platform.startsWith('Platform: ') || !version.startsWith('Version: ')) continue
    const { rows } = await pool.query(
      'INSERT INTO feedback (key, user_id, text, platform, created_at) SELECT $1, id, $2, $3, $4 FROM users WHERE lower(email) = lower($5) ORDER BY created_at LIMIT 1 ON CONFLICT (key) DO NOTHING RETURNING key',
      [key, text, platform.slice('Platform: '.length), new Date(iso(f.created) ?? Date.now()), email],
    )
    kept += rows.length
  }
  return kept
}

/** It could not be taken in at start: tried again after the next good read of the board. */
let owed = false

async function adopt(): Promise<void> {
  owed = false
  try {
    const kept = await adoptEarlier()
    if (kept) console.log('[feedback] took in', kept, 'sent before the history')
  } catch (err) {
    owed = true
    console.error('[feedback] could not take in what was sent before:', err instanceof Error ? err.message : err)
  }
}

/** At start: earlier feedback taken in, and a line in the log saying whether the board can be read. */
export async function startFeedback(): Promise<void> {
  if (!SITE || !EMAIL || !TOKEN) return console.log('[feedback] off: no Jira here')
  await adopt()
  const b = await currentBoard()
  if (b) console.log('[feedback] the board has', b.tickets.length, 'tickets')
}

/** For the tests: the next look reads the board afresh, and nobody has sent a thing. */
export function forgetBoard() {
  for (const t of [hours, days, addresses, unsigned, unsignedDays]) t.clear()
  filing.clear()
  charged.clear()
  board = null
  restUntil = 0
  owed = false
}

/**
 * The tickets a person may see. An admin sees every one. Anyone else sees what the people who make
 * Mayorly wrote down to do, and did in the last month; never a ticket another person's feedback made,
 * whose title is their words, unless it was marked `public` on the board, nor one marked `private`.
 * `sent` is every ticket known to have come from an account.
 */
function boardFor(tickets: Ticket[], admin: boolean, now: number, sent: Set<string>): Ticket[] {
  if (admin) return tickets
  return tickets.filter((t) =>
    !t.labels.includes(PRIVATE)
    && (t.labels.includes(PUBLIC) || !(t.fromApp || sent.has(t.key)))
    && (t.state !== 'done' || now - Date.parse(t.changedAt ?? t.createdAt) < DONE_LATELY_MS))
}

/** The first line of what someone wrote, as a title. */
const titleOf = (text: string) => {
  const first = text.split('\n')[0].trim()
  return first.length > 120 ? cut(first, 117) + '...' : first
}

/** Whoever waits for it waits fifteen seconds at most. */
const JIRA_MS = 10_000

/** Words to the makers as a ticket on the board, kept with the account they came from: its key, or null when Jira would not take it. */
async function fileIt(text: string, platform: string, version: string, user: { id: string; name: string | null; email: string } | null, id?: string): Promise<string | null> {
  const summary = `[feedback] ${titleOf(text)}`
  const lines = [text, '', `From: ${user ? `${user.name ?? ''} <${user.email}>`.trim() : 'not signed in'}`, `Platform: ${platform}`, `Version: ${version}`]
  const made = await fetch(`${BASE}/issue`, {
    method: 'POST',
    headers: { Authorization: auth(), 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ fields: { project: { key: PROJECT }, issuetype: { name: ISSUE_TYPE }, summary, description: adf(lines.join('\n')), labels: [FROM_APP, platformLabel(platform), ...(SAYS_PRIVATE.test(text) ? [PRIVATE] : [])] } }),
    signal: AbortSignal.timeout(JIRA_MS),
  }).catch((err: unknown) => {
    console.error('[feedback] Jira unreachable:', err)
    return null
  })
  if (!made || !made.ok) {
    if (made) console.error('[feedback] Jira refused the issue:', made.status, (await made.text()).slice(0, 500))
    return null
  }
  const { key } = (await made.json()) as { key: string }
  if (!key) return null
  // Remember the answer before the history or the attachment can hold it up.
  if (id) await remember(id, key, Date.now())
  // Kept with the account, so its history can show it; the ticket is filed whether this works or not.
  if (user) {
    await pool.query('INSERT INTO feedback (key, user_id, text, platform, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (key) DO NOTHING', [key, user.id, text, platform, new Date()])
      .catch((err: unknown) => console.error('[feedback] filed', key, 'but not kept in the account:', err))
  }
  return key
}

/** The same said to Siri (siri.ts), with nobody's page to send it: why it did not go, or null when it did. */
export async function tellMakers(userId: string, said: string): Promise<string | null> {
  const text = str(said, TEXT_MAX).trim()
  if (!SITE || !EMAIL || !TOKEN || !text) return 'feedback is not set up on this server'
  if (tooMuch(userId)) return 'that is a lot of feedback for now'
  const user = await userById(userId)
  const key = await fileIt(text, 'iphone', 'by Siri', user)
  if (key) console.log('[feedback]', key, 'iphone', 'by Siri')
  return key ? null : 'the board would not take it just now'
}

export function mountFeedback(app: Hono<{ Variables: AuthVars }>) {
  /** What this account sent and where it stands, and the board. */
  app.get('/feedback', requireAuth, async (c) => {
    const userId = c.get('userId')
    const now = Date.now()
    const [{ admin }, { rows }, seen] = await Promise.all([
      standingOf(userId),
      pool.query<{ key: string; text: string; created_at: Date }>('SELECT key, text, created_at FROM feedback WHERE user_id = $1 ORDER BY created_at DESC LIMIT 500', [userId]),
      currentBoard(),
    ])
    const byKey = new Map(seen?.tickets.map((t) => [t.key, t]))
    // Their own words as they wrote them, never the ticket's title: it may have been rewritten since, about somebody else too.
    const mine: FeedbackItem[] = rows.map((r) => {
      const t = byKey.get(r.key)
      return { key: r.key, title: titleOf(r.text), text: r.text, state: t?.state ?? (seen && now - r.created_at.getTime() > INDEX_LAG_MS ? null : seen ? 'todo' : null), sentAt: r.created_at.toISOString(), changedAt: t?.changedAt ?? null }
    })
    const own = new Set(rows.map((r) => r.key))
    const { rows: sent } = await pool.query<{ key: string; name: string | null; email: string }>('SELECT f.key, u.name, u.email FROM feedback f JOIN users u ON u.id = f.user_id WHERE f.key = ANY($1)', [seen?.tickets.map((t) => t.key) ?? []])
    const shown = boardFor(seen?.tickets ?? [], admin, now, new Set(sent.map((f) => f.key))).filter((t) => !own.has(t.key))
    const senders = new Map(admin ? sent.map((f) => [f.key, f.name || f.email]) : [])
    const history: FeedbackHistory = {
      admin,
      mine,
      board: shown.map((t) => ({ key: t.key, title: t.title, state: t.state, sentAt: t.createdAt, changedAt: t.changedAt, ...(senders.has(t.key) ? { from: senders.get(t.key) } : {}) })),
      at: seen ? new Date(seen.at).toISOString() : null,
    }
    return c.json(history)
  })

  /** Who sends it is known before anything of it is read, since it decides how much is. */
  const from = new WeakMap<Context, User | null>()
  const upTo = (maxSize: number, error: string) => bodyLimit({ maxSize, onError: (c) => c.json({ error }, 413) })
  const known = upTo(LIMIT, 'That is too big to send. Try it without the picture.')
  const open = upTo(OPEN_LIMIT, OPEN_TOO_BIG)
  app.post('/feedback', async (c, next) => {
    const user = await userFromHeader(c.req.header('Authorization'))
    from.set(c, user)
    return (user ? known : open)(c, next)
  }, async (c) => {
    const body = jsonOf(await c.req.text()) as FeedbackBody | null
    const id = typeof body?.id === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.id) ? body.id : undefined
    const file = () => takeFeedback(body, from.get(c) ?? null, addressOf(c), id)
    const result = await (id ? once(id, file) : file())
    return 'key' in result ? c.json({ ok: true, key: result.key }) : c.json({ error: result.error }, result.status)
  })
}

type Result = { key: string } | { error: string; status: 400 | 413 | 429 | 502 | 503 }
const filing = new Map<string, Promise<Result>>()
/** A retry while Jira is down has already paid for its turn. Keep the key here too if the database goes away. */
const charged = new Map<string, { at: number; key?: string }>()

async function remember(id: string, key: string, at: number) {
  try {
    await pool.query('INSERT INTO feedback_ids (id, key, at) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING', [id, key, new Date(at)])
    charged.delete(id)
  } catch {
    // It was filed. A retry must only try to save the receipt again.
    charged.set(id, { at, key })
    console.error('[feedback] could not keep the receipt for', key)
  }
}

function once(id: string, file: () => Promise<Result>): Promise<Result> {
  const first = filing.get(id)
  if (first) return first
  const answer = file().finally(() => filing.delete(id))
  filing.set(id, answer)
  return answer
}

async function takeFeedback(body: FeedbackBody | null, user: User | null, address: string, id?: string): Promise<Result> {
  if (id) {
    const now = Date.now()
    for (const [k, v] of charged) if (now - v.at > (v.key ? 30 * DAY_MS : HOUR_MS)) charged.delete(k)
    const receipt = charged.get(id)
    if (receipt?.key) {
      await remember(id, receipt.key, receipt.at)
      return { key: receipt.key }
    }
    await pool.query('DELETE FROM feedback_ids WHERE at < $1', [new Date(now - 30 * DAY_MS)])
    const { rows } = await pool.query<{ key: string }>('SELECT key FROM feedback_ids WHERE id = $1', [id])
    if (rows.length) return { key: rows[0].key }
  }
  if (!SITE || !EMAIL || !TOKEN) return { error: 'Feedback is not set up on this server', status: 503 }
  if (!id || !charged.has(id)) {
    const why = tooMuchHere(address, user?.id ?? null)
    if (why) return { error: why, status: 429 }
    if (id) charged.set(id, { at: Date.now() })
  }
  const text = str(body?.text, TEXT_MAX).trim()
  if (!text) return { error: 'Say something first', status: 400 }
  const platform = line(body?.platform, 40)
  const version = line(body?.version, 80)
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(str(body?.screenshot, LIMIT))
  const picture = m && Buffer.from(m[2], 'base64')
  if (!user && picture && picture.length > OPEN_PICTURE) return { error: OPEN_TOO_BIG, status: 413 }
  const key = await fileIt(text, platform, version, user, id)
  if (!key) return { error: 'Could not file it just now. Try again shortly.', status: 502 }
  if (picture) {
    const form = new FormData()
    form.append('file', new Blob([picture], { type: `image/${m[1]}` }), `screenshot.${m[1] === 'jpeg' ? 'jpg' : 'png'}`)
    const att = await fetch(`${BASE}/issue/${key}/attachments`, { method: 'POST', headers: { Authorization: auth(), 'X-Atlassian-Token': 'no-check' }, body: form, signal: AbortSignal.timeout(30_000) }).catch(() => null)
    if (!att?.ok) console.error('[feedback] the screenshot did not attach to', key, att?.status)
  }
  console.log('[feedback]', key, platform, user ? 'signed in' : 'anonymous')
  return { key }
}
