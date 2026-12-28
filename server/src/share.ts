import { createHash, randomBytes } from 'node:crypto'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import type { Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { reduce, type Entry, type MayorlyState } from '../../src/core/index'
import { guestName, listOf, readAct, sourceOf, stepsOf, type GuestAct, type ListSource, type ListView, type ShareChoice, type Shared } from '../../src/shared/share'
import { writtenBy } from '../../src/shared/sync-writer'
import { requireAuth, type AuthVars } from './auth.js'
import { asking, asOwner, asRun, ctxAt, done, load, ToolError } from './connector/account.js'
import { PUBLIC_URL } from './connector/oauth.js'
import { pool } from './db.js'
import { inTurn, jsonOf } from './document.js'
import { addressOf, limited, type Counts } from './limits.js'
import { hold, onTell, WAIT_MS } from './live.js'
import { PAGE, SCRIPT, STYLE } from './sharepage/page.js'
import { AccountFull, writeNext, type Written } from './write.js'

// One ledger shared with somebody else by a link: the groceries, seen and helped with by whoever has it, in any browser,
// with no account. What a guest is shown and may do is src/shared/share.ts; here are the links themselves, the page
// behind them and its way to the account.
//
// The link is https://.../list#<token>. A browser never sends what stands behind the #, so the token is in no log of
// ours or of anybody in between, in no referrer, and nobody who only fetches the address, as a messenger does for its
// preview, gets a word of the list: the page is the same for everybody, and asks for the list itself, with the token in
// a header. A link that was stopped, one made anew, a wrong one, one whose ledger is gone and an account that is gone
// are all the same answer, by the same way.

const TOKEN = /^[A-Za-z0-9_-]{32}$/
const newToken = () => randomBytes(24).toString('base64url')
/** Links an account may have, which is as many ledgers. */
const SHARES_MOST = 60
/** Tasks added by one link in a day. */
export const ADDED_A_DAY = 200
/** For ten minutes, from one address and by one link: what is looked at, a held request included, and what is changed. */
export const MOST = { reads: 600, readsByLink: 1500, writes: 120, writesByLink: 300 }
const counts = { reads: new Map() as Counts, readsByLink: new Map() as Counts, writes: new Map() as Counts, writesByLink: new Map() as Counts }
/** Guests waiting for news in all, so that a link passed round leaves the owners' own devices their places (live.ts). */
const GUESTS_MOST = 1000

const GONE = { error: 'This list is no longer shared.', gone: true }
const SLOWLY = { error: 'That was a lot at once. Try again in a few minutes.' }

interface Link extends ShareChoice { userId: string; ledgerId: string; token: string }

// ---- The page ----

const sha = (text: string) => createHash('sha256').update(text).digest('base64')
const body = Buffer.from(PAGE)
const packed = { br: brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }), gzip: gzipSync(body, { level: 9 }) }
const tag = `"${sha(PAGE).slice(0, 20)}"`
/** Its own script and style run, by what is in them, and nothing else does; no text can become markup there; it talks to this server alone, and nobody puts it in a frame. */
const POLICY = [
  "default-src 'none'", `script-src 'sha256-${sha(SCRIPT)}'`, `style-src 'sha256-${sha(STYLE)}'`, "connect-src 'self'", "img-src 'none'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'", "require-trusted-types-for 'script'", "trusted-types 'none'",
].join('; ')

function guarded(c: Context) {
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Robots-Tag', 'noindex, nofollow')
}

function sendPage(c: Context) {
  guarded(c)
  c.header('Content-Type', 'text/html; charset=utf-8')
  c.header('Content-Security-Policy', POLICY)
  c.header('Cross-Origin-Opener-Policy', 'same-origin')
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
  c.header('Cache-Control', 'no-cache')
  c.header('ETag', tag)
  c.header('Vary', 'Accept-Encoding')
  if (c.req.header('if-none-match')?.replace(/^W\//, '') === tag) return c.body(null, 304)
  const takes = c.req.header('accept-encoding') ?? ''
  const how = /\bbr\b/.test(takes) ? 'br' : /\bgzip\b/.test(takes) ? 'gzip' : null
  if (!how) return c.body(PAGE)
  c.header('Content-Encoding', how)
  return c.body(new Uint8Array(packed[how]))
}

// ---- The link, and what is behind it ----

/** Whose link a request came with. The database is asked whatever was sent, so a wrong one takes as long as one that was stopped. */
async function linkOf(token: string): Promise<Link | null> {
  const { rows } = await pool.query<{ user_id: string; ledger_id: string; token: string; can_edit: boolean; notes: boolean }>(
    'SELECT user_id, ledger_id, token, can_edit, notes FROM shares WHERE token = $1', [TOKEN.test(token) ? token : ''])
  const r = rows[0]
  return r ? { userId: r.user_id, ledgerId: r.ledger_id, token: r.token, edit: r.can_edit, notes: r.notes } : null
}
const tokenIn = (c: Context) => (c.req.header('x-list') ?? '').slice(0, 64)

/** What was ticked off longer ago than this is of no day that is today anywhere. */
const BACK_MS = 48 * 3_600_000

/** The ledger and its tasks out of the account's document, taken out of it by the database: of the rest nothing comes here. */
async function sourceFrom(link: Link, now: number): Promise<ListSource> {
  const { rows } = await inTurn(() => pool.query<{ ledger: ListSource['ledger']; entries: Entry[] | null; tz: string | null }>(
    `SELECT
       (SELECT l FROM jsonb_array_elements(CASE WHEN jsonb_typeof(state->'ledgers') = 'array' THEN state->'ledgers' ELSE '[]' END) l WHERE l->>'id' = $2 LIMIT 1) AS ledger,
       (SELECT jsonb_agg(e) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(state->'entries') = 'array' THEN state->'entries' ELSE '[]' END) e
         WHERE e->>'ledgerId' = $2 AND (jsonb_typeof(e->'doneAt') = 'null' OR (jsonb_typeof(e->'doneAt') = 'number' AND (e->>'doneAt')::numeric > $3::numeric))) AS entries,
       state->'settings'->'calendar'->>'tz' AS tz
     FROM states WHERE user_id = $1`,
    [link.userId, link.ledgerId, String(now - BACK_MS)]))
  return { ledger: rows[0]?.ledger ?? null, entries: rows[0]?.entries ?? [], tz: rows[0]?.tz ?? '' }
}

/** The list, and what it is known by: how it looks, and no number of the account's, which would tell of changes elsewhere in it. */
const viewed = (list: ListView) => ({ v: createHash('sha256').update(JSON.stringify(list)).digest('base64url').slice(0, 22), list })

// ---- Changes ----

/** The id of something added, made of the key that only the page that added it has (GuestAct). */
const idOf = (key: string) => `share-${createHash('sha256').update(key).digest('base64url').slice(0, 24)}`

/** Asked for something that cannot be: nothing is written, and the page says why. */
class Refused extends Error {}

/**
 * A guest's act on the account's document, as the connector makes an edit (connector/account.ts): by no device, claiming
 * nothing, on a phone's desk run up to now. Only ticking off the very task the desk is on moves the desk on, so that one
 * is done as the desk's computer would, as clearing it by an agent is. The desk is where it is, whatever was asked of an
 * AI there a minute ago: nobody typed a prompt to a guest.
 */
export function guestEdit(raw: unknown, link: Pick<Link, 'ledgerId'> & ShareChoice, a: GuestAct, by: string, now: number): Written<{ said: string; list: ListView }> {
  const before = load(raw)
  const there = a.act === 'tick' ? asOwner(before, now, false) : null
  const on = (s: MayorlyState) => s.desk.block?.entryId === a.id || s.desk.restTask?.block.entryId === a.id
  const owner = there && (on(before) || on(there.s)) ? there : null
  const base = owner?.s ?? asRun(before, now)
  // Whether the ledger is there comes first: a link to one that is gone is no link.
  if (!base.ledgers.some((l) => l.id === link.ledgerId)) throw new Refused('gone')
  const todo = stepsOf(base, link.ledgerId, link, a, by, now)
  if ('no' in todo) throw new Refused(todo.no)
  const ctx = owner?.ctx ?? ctxAt(now)
  const after = todo.steps.reduce((s, step) => reduce(s, step, ctx).state, base)
  const answer = (s: MayorlyState) => ({ said: todo.said, list: listOf(sourceOf(s, link.ledgerId), link, now)! })
  if (!todo.steps.length) return { doc: null, result: answer(before) }
  return done(raw, before, after, now, answer(after))
}

/** One more task or line written by this link today, or false when that would be too many. */
async function mayAdd(link: Link): Promise<boolean> {
  const { rows } = await pool.query(
    `UPDATE shares SET added = CASE WHEN added_on = CURRENT_DATE THEN added + 1 ELSE 1 END, added_on = CURRENT_DATE
     WHERE token = $1 AND (added_on <> CURRENT_DATE OR added < $2) RETURNING added`, [link.token, ADDED_A_DAY])
  return rows.length > 0
}

// ---- Who waits for news ----

/** Guests with the page open, by whose account it is: each is woken by any write to it, and looks whether the list is another. */
const waiting = new Map<string, Set<() => void>>()
let guests = 0
const wake = (userId: string) => { for (const f of [...(waiting.get(userId) ?? [])]) f() }
onTell.push(wake)

/** The next write to the account, or false when there was none for `ms`; null when nobody is held just now. */
function news(link: Link, ms: number): { came: Promise<boolean>; end(): void } | null {
  // A place of its own by the link, never among the account's devices, whose longest waiting would be let go for a guest.
  const held = hold(`list ${link.token}`, null, { ms })
  if (!held) return null
  let woken = false
  const mine = waiting.get(link.userId) ?? new Set()
  waiting.set(link.userId, mine)
  const f = () => { woken = true; held.end() }
  mine.add(f)
  const over = () => { mine.delete(f); if (!mine.size && waiting.get(link.userId) === mine) waiting.delete(link.userId) }
  return { came: held.news.then(() => { over(); return woken }), end: held.end }
}

// ---- The routes ----

type Row = { ledger_id: string; token: string; can_edit: boolean; notes: boolean }
const sharesOf = async (userId: string): Promise<{ shares: Shared[] }> => {
  const { rows } = await pool.query<Row>('SELECT ledger_id, token, can_edit, notes FROM shares WHERE user_id = $1 ORDER BY created_at, ledger_id', [userId])
  return { shares: rows.map((r) => ({ ledgerId: r.ledger_id, url: `${PUBLIC_URL}/list#${r.token}`, edit: r.can_edit, notes: r.notes })) }
}

export function mountShare(app: Hono<{ Variables: AuthVars }>) {
  // The owner's side, from Mayorly itself. Each answers with all the links there are.

  app.get('/shares', requireAuth, async (c) => c.json(await sharesOf(c.get('userId'))))

  /** Shares a ledger, or changes what its guests may do; the link stays what it is. */
  app.put('/shares/:ledger', requireAuth, bodyLimit({ maxSize: 4 * 1024 }), async (c) => {
    const [userId, ledger] = [c.get('userId'), c.req.param('ledger')]
    const x = jsonOf(await c.req.text()) as { edit?: unknown; notes?: unknown } | null
    if (typeof x?.edit !== 'boolean' || typeof x.notes !== 'boolean' || !ledger || ledger.length > 200) return c.json({ error: 'edit and notes required' }, 400)
    const { rows } = await pool.query(
      `INSERT INTO shares (user_id, ledger_id, token, can_edit, notes)
       SELECT $1, $2, $3, $4, $5 WHERE (SELECT count(*) FROM shares WHERE user_id = $1 AND ledger_id <> $2) < ${SHARES_MOST}
       ON CONFLICT (user_id, ledger_id) DO UPDATE SET can_edit = EXCLUDED.can_edit, notes = EXCLUDED.notes
       RETURNING ledger_id`, [userId, ledger, newToken(), x.edit, x.notes])
    if (!rows.length) return c.json({ error: `${SHARES_MOST} ledgers are shared already. Stop sharing one first.` }, 409)
    wake(userId)
    return c.json(await sharesOf(userId))
  })

  /** Another link in place of the one there is, which ends with it. */
  app.post('/shares/:ledger/renew', requireAuth, async (c) => {
    const userId = c.get('userId')
    await pool.query('UPDATE shares SET token = $3, created_at = now() WHERE user_id = $1 AND ledger_id = $2', [userId, c.req.param('ledger'), newToken()])
    wake(userId)
    return c.json(await sharesOf(userId))
  })

  app.delete('/shares/:ledger', requireAuth, async (c) => {
    const userId = c.get('userId')
    await pool.query('DELETE FROM shares WHERE user_id = $1 AND ledger_id = $2', [userId, c.req.param('ledger')])
    wake(userId)
    return c.json(await sharesOf(userId))
  })

  // The guests' side.

  app.get('/list', (c) => sendPage(c))

  app.get('/list/now', async (c) => {
    guarded(c)
    c.header('Cache-Control', 'no-store')
    if (limited(addressOf(c), counts.reads, MOST.reads)) return c.json(SLOWLY, 429)
    const link = await linkOf(tokenIn(c))
    if (!link) return c.json(GONE, 404)
    if (limited(link.token, counts.readsByLink, MOST.readsByLink)) return c.json(SLOWLY, 429)
    const now = Date.now()
    const list = listOf(await sourceFrom(link, now), link, now)
    return list ? c.json(viewed(list)) : c.json(GONE, 404)
  })

  /** Held until the list is another than the one the page has (`v`), so a tick is seen on the other phone in a moment. */
  app.get('/list/wait', async (c) => {
    guarded(c)
    c.header('Cache-Control', 'no-store')
    if (limited(addressOf(c), counts.reads, MOST.reads)) return c.json(SLOWLY, 429)
    const have = c.req.query('v') ?? ''
    const until = Date.now() + WAIT_MS
    let link = await linkOf(tokenIn(c))
    if (!link) return c.json(GONE, 404)
    if (limited(link.token, counts.readsByLink, MOST.readsByLink)) return c.json(SLOWLY, 429)
    if (guests >= GUESTS_MOST) return c.json(SLOWLY, 503)
    guests++
    try {
      for (;;) {
        // Taken before the list is read, so a write in between is told and not missed.
        const next = news(link, Math.max(0, until - Date.now()))
        if (!next) return c.json(SLOWLY, 503)
        c.req.raw.signal.addEventListener('abort', next.end, { once: true })
        try {
          link = await linkOf(link.token)
          const now = Date.now()
          const list = link && listOf(await sourceFrom(link, now), link, now)
          if (!link || !list) return c.json(GONE, 404)
          const is = viewed(list)
          if (is.v !== have) return c.json(is)
          if (c.req.raw.signal.aborted || !(await next.came) || Date.now() >= until) return c.json({ v: have })
        } finally {
          next.end()
        }
      }
    } finally {
      guests--
    }
  })

  app.post('/list/act', bodyLimit({ maxSize: 4 * 1024, onError: (c) => c.json({ error: 'That is too long.' }, 413) }), async (c) => {
    guarded(c)
    c.header('Cache-Control', 'no-store')
    if (limited(addressOf(c), counts.writes, MOST.writes)) return c.json(SLOWLY, 429)
    // From the page itself: another site cannot have a browser do this, though it knew the link.
    const site = c.req.header('sec-fetch-site')
    if (c.req.header('origin') !== new URL(PUBLIC_URL).origin || (site && site !== 'same-origin') || !/^application\/json\b/i.test(c.req.header('content-type') ?? '')) return c.json({ error: 'That did not come from the list.' }, 403)
    const said = jsonOf(await c.req.text())
    const link = await linkOf(tokenIn(c))
    if (!link) return c.json(GONE, 404)
    if (limited(link.token, counts.writesByLink, MOST.writesByLink)) return c.json(SLOWLY, 429)
    const a = readAct(said, idOf)
    if (!a) return c.json({ error: 'Nothing was asked that can be done here.' }, 400)
    if ((a.act === 'add' || a.act === 'say') && link.edit && !(await mayAdd(link))) return c.json({ error: `${ADDED_A_DAY} things were written on this list today, and that is as many as a day takes.` }, 429)
    const by = guestName((said as { name?: unknown }).name)
    try {
      const r = await writeNext(link.userId, writtenBy(by), (raw, now) => asking.run({ user: link.userId }, () => guestEdit(raw, link, a, by, now)))
      return c.json({ said: r.said, id: a.id, ...viewed(r.list) })
    } catch (err) {
      if (err instanceof Refused) return err.message === 'gone' ? c.json(GONE, 404) : c.json({ error: err.message }, 409)
      if (err instanceof AccountFull) return c.json({ error: 'There is no more room for this list. Nothing was changed.' }, 409)
      // Which kind of failure and nothing more: what it says may have a task's name in it.
      console.error(`[share] an act failed: ${err instanceof ToolError ? 'refused by the account' : ((err as Error)?.name ?? 'unknown')}`)
      return c.json({ error: 'That did not work. Try again in a moment.' }, 500)
    }
  })
}
