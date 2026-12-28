import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { MayorlyState } from '../../src/core/index'
import { NO_PLAN, planned, ringAlarms, type Alarm, type Plan } from '../../src/phone/alarms'
import { requireAuth, type AuthVars } from './auth.js'
import { pool } from './db.js'
import { onTell } from './live.js'
import { takenIn } from './siri.js'
import { areKeys, isService, PUSH_KEY, send, type Keys, type Subscription } from './webpush.js'

// What rings in a browser that has no Mayorly open (src/phone/web.ts): the reminders, and the block ends and eye breaks
// of a desk that runs there. An iPhone sets its own ahead, in iOS; a browser keeps none, so the server works out the
// very same (src/phone/alarms.ts) from the account's document, each time it is written, and says each at its time.
//
// In this process's memory, for the accounts that have such a browser alone; one instance, like live.ts.

/** At most this many browsers an account. */
const MOST = 8
/** An account's document may be written many times in a few seconds; it is worked out once, this long after. */
const SETTLE_MS = 1500
/** Said this late at most: one that was due while the server started again. */
const LATE_MS = 2 * 60_000
/** The reminders are looked at this often with nothing written, since they are worked out for two weeks ahead. */
const AGAIN_MS = 6 * 3_600_000
/** A push that waits for a computer that is off, in seconds. What a block says is of no use an hour later. */
const TTL = { ring: 4 * 3600, desk: 10 * 60 }

interface Row { endpoint: string; keys: Keys; device: string; phone: unknown }
interface Due { at: number; to: Subscription; text: string; ttl: number; topic: string }
interface Known { desk: Map<string, { plan: Plan; due: Due[] }>; rings: Due[] }

const known = new Map<string, Known>()
const settling = new Map<string, NodeJS.Timeout>()
let timer: NodeJS.Timeout | undefined

/** One alarm as the service worker shows it (src/phone/sw.js). `front`: also with Mayorly open in front. */
const dueOf = (to: Subscription, a: Alarm, kind: keyof typeof TTL): Due => ({
  at: a.schedule.at.getTime(), to, ttl: TTL[kind], topic: `mayorly-${a.id}`,
  text: JSON.stringify({ title: a.title, body: a.body, tag: `mayorly-${a.id}`, at: a.schedule.at.getTime(), front: kind === 'ring', ...(a.extra ? { extra: a.extra } : {}), ...(a.actionTypeId ? { act: true } : {}) }),
})

/** What will ring in one browser. `at`: when the document was written, from which a desk left running is run ahead, twelve block ends at most. */
export function duesOf(raw: unknown, row: Row, was: Plan, at: number, now: number): { plan: Plan; desk: Due[] | null; rings: Due[] } {
  const s: MayorlyState | null = takenIn(raw, { ...(row.phone as { settings: unknown }), id: row.device, name: '' }, at)
  if (!s) return { plan: NO_PLAN, desk: [], rings: [] }
  const to = { endpoint: row.endpoint, keys: row.keys }
  const next = planned(was, s, at, row.device)
  return { plan: next ?? was, desk: next && next.notifications.map((a) => dueOf(to, a, 'desk')), rings: ringAlarms(s, now).map((a) => dueOf(to, a, 'ring')) }
}

async function look(userId: string): Promise<void> {
  const { rows } = await pool.query<Row & { state: string; updated_at: Date }>(
    `SELECT p.endpoint, p.keys, p.device, p.phone, s.state::text AS state, s.updated_at FROM push_subs p JOIN states s ON s.user_id = p.user_id
     LEFT JOIN sessions e ON e.id = p.session WHERE p.user_id = $1 AND e.ended_at IS NULL`, [userId])
  const now = Date.now()
  fire(now)
  if (!rows.length) return void known.delete(userId)
  const was = known.get(userId)
  const raw: unknown = JSON.parse(rows[0].state)
  const next: Known = { desk: new Map(), rings: [] }
  for (const row of rows) {
    const before = was?.desk.get(row.endpoint)
    const r = duesOf(raw, row, before?.plan ?? NO_PLAN, Math.min(now, rows[0].updated_at.getTime()), now)
    next.desk.set(row.endpoint, { plan: r.plan, due: (r.desk ?? before?.due ?? []).filter((d) => d.at > now - (before ? 0 : LATE_MS)) })
    next.rings.push(...r.rings)
  }
  known.set(userId, next)
  wait()
}

/** Says what is due, and forgets it. */
function fire(now: number): void {
  for (const [userId, k] of known) {
    for (const list of [k.rings, ...[...k.desk.values()].map((d) => d.due)]) {
      for (let i = list.length - 1; i >= 0; i--) if (list[i].at <= now) void say(userId, list.splice(i, 1)[0])
    }
  }
}

async function say(userId: string, d: Due, tries = 0): Promise<void> {
  try {
    if (await send(d.to, d.text, d)) return
    await pool.query('DELETE FROM push_subs WHERE endpoint = $1', [d.to.endpoint])
    soon(userId)
  } catch (err) {
    if (tries < 2) return void setTimeout(() => void say(userId, d, tries + 1), 5000 * (tries + 1)).unref()
    console.error('[push] could not say it:', err instanceof Error ? err.message : err)
  }
}

/** Wakes for whatever is due next. */
function wait(): void {
  clearTimeout(timer)
  let next = Infinity
  for (const k of known.values()) for (const list of [k.rings, ...[...k.desk.values()].map((d) => d.due)]) for (const d of list) next = Math.min(next, d.at)
  if (next === Infinity) return
  timer = setTimeout(() => {
    fire(Date.now())
    wait()
  }, Math.min(Math.max(next - Date.now(), 0), 3_600_000))
  timer.unref()
}

/** The account was written, or has another browser: worked out again in a moment. */
function soon(userId: string): void {
  if (settling.has(userId)) return
  settling.set(userId, setTimeout(() => {
    settling.delete(userId)
    look(userId).catch((err) => console.error('[push] could not look at an account:', err instanceof Error ? err.message : err))
  }, SETTLE_MS).unref())
}

/** Everybody with such a browser, at start and a few times a day. */
export async function startPush(): Promise<void> {
  const all = async () => {
    const { rows } = await pool.query<{ user_id: string }>('SELECT DISTINCT user_id FROM push_subs')
    for (const r of rows) await look(r.user_id).catch((err) => console.error('[push] could not look at an account:', err instanceof Error ? err.message : err))
  }
  const go = () => all().catch((err) => console.error('[push] could not start:', err instanceof Error ? err.message : err))
  await go()
  setInterval(go, AGAIN_MS).unref()
}

onTell.push((userId) => { if (known.has(userId)) soon(userId) })

/** What is waiting to be said to an account's browsers, for the tests. */
export const waitingFor = (userId: string): { at: number; text: string }[] => {
  const k = known.get(userId)
  return k ? [...k.rings, ...[...k.desk.values()].flatMap((d) => d.due)].map(({ at, text }) => ({ at, text })).sort((a, b) => a.at - b.at) : []
}
export const lookNow = look

export function mountPush(app: Hono<{ Variables: AuthVars }>) {
  app.get('/push/key', (c) => c.json({ key: PUSH_KEY }))

  app.put('/push/subscription', requireAuth, bodyLimit({ maxSize: 256 * 1024 }), async (c) => {
    const body = (await c.req.json().catch(() => null)) as { endpoint?: unknown; keys?: unknown; device?: unknown; phone?: { settings?: unknown; here?: unknown; orders?: unknown } } | null
    if (!body || !isService(body.endpoint) || !areKeys(body.keys)) return c.json({ error: 'That is no browser this server can reach.' }, 400)
    if (typeof body.device !== 'string' || !/^phone-[\w-]{4,60}$/.test(body.device) || !body.phone?.settings || typeof body.phone.settings !== 'object') return c.json({ error: 'device and phone required' }, 400)
    const userId = c.get('userId')
    const phone = { settings: body.phone.settings, here: body.phone.here, orders: body.phone.orders }
    await pool.query(
      `INSERT INTO push_subs (endpoint, user_id, session, device, keys, phone) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = $2, session = $3, device = $4, keys = $5, phone = $6, seen_at = now()`,
      [body.endpoint, userId, c.get('session'), body.device, JSON.stringify({ p256dh: body.keys.p256dh, auth: body.keys.auth }), JSON.stringify(phone)])
    await pool.query('DELETE FROM push_subs WHERE user_id = $1 AND endpoint NOT IN (SELECT endpoint FROM push_subs WHERE user_id = $1 ORDER BY seen_at DESC LIMIT $2)', [userId, MOST])
    soon(userId)
    return c.json({ ok: true })
  })

  app.delete('/push/subscription', requireAuth, bodyLimit({ maxSize: 4 * 1024 }), async (c) => {
    const body = (await c.req.json().catch(() => null)) as { endpoint?: unknown } | null
    if (typeof body?.endpoint !== 'string') return c.json({ error: 'endpoint required' }, 400)
    await pool.query('DELETE FROM push_subs WHERE endpoint = $1 AND user_id = $2', [body.endpoint, c.get('userId')])
    soon(c.get('userId'))
    return c.json({ ok: true })
  })
}
