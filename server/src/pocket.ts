import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { alarmsOf, EYE_IDS, IDS, RING_IDS, ringAlarms, type Alarm } from '../../src/phone/alarms'
import { COURSE, shownOf, titled, type Shown } from '../../src/phone/course'
import { foundOf, widgetFile, type FoundTask, type WidgetFile } from '../../src/phone/outside'
import { siriTasks, type SiriTask } from '../../src/shared/siri'
import { apnsOf, type Apns, type Push } from './apns.js'
import { requireAuth, type AuthVars } from './auth.js'
import { ctxAt } from './connector/account.js'
import { heardOf, isPhone, reduce } from './connector/core.js'
import { pool } from './db.js'
import { inTurn } from './document.js'
import { onTell } from './live.js'
import { takenIn } from './siri.js'

// An iPhone with Mayorly closed. Nothing of Mayorly runs there, so what it rings and shows is what was set the last time
// it was open, and a task started, paused or put off on a computer since then leaves all of that wrong. So the native
// part asks here (Refresh.swift): what to ring, what the lock screen, the widgets and the phone's own search have on them,
// for the account as it is now. It asks as that phone, by the rules Siri's answer has (siri.ts): its own settings, its
// own clock, and what was done on it last has to be in the account. Nothing is written to the account for it.
//
// iOS lets it ask now and then by itself. With a key for Apple's push service (apns.ts) this server says when: a phone
// that is registered gets a silent push as something it would ring or show has changed, with nothing in it but that. A
// lock screen has a token of its own, and is told what to show directly, at each end of a block too, since iOS draws it
// once more by itself after that and then never again.
//
// What each phone was told last is in this process's memory; one instance, like live.ts. After a new start a phone whose
// account was written since it last had an answer is told once more.

/** At most this many phones an account. */
const MOST = 8
/** An account's document may be written many times in a few seconds; it is looked at once, this long after. */
const SETTLE_MS = 1500
/** A phone hears no more often than this. In between the last state wins. */
const GAP_MS = 8_000
/** Tasks in a widget and in the search can wait: iOS lets an app be woken two or three times an hour, and the bells need those. */
const LATER_MS = 30 * 60_000
/** A lock screen put up just now is ahead of the account: the phone sends what was done a moment later. */
const FRESH_MS = 15_000
/** Its next block is on this long after the end of the one before, by any clock. */
const TURN_MS = 1_500
/** iOS ends a Live Activity after eight hours. */
const LIVE_MS = 8 * 3_600_000
/** A push for a phone that is off or out of reach is kept for it this long. */
const KEEP_MS = 12 * 3_600_000
/** Everybody is looked at again this often, for what the clock alone has changed, and what is long gone is dropped. */
const AGAIN_MS = 6 * 3_600_000
/** Apple out of reach: tried again, each time twice as long after, this often. */
const TRIES = 4
/** What a phone asks for in a minute, at most. */
const ASKS = 30
/** A phone's clock is what its bells are set by; one a day off is no clock (siri.ts). */
const CLOCK_MS = 24 * 3_600_000
/** Of a phone as its page wrote it down: its settings, and the orders it has heard. */
const PHONE = 200 * 1024

/** The phone, as its page wrote it down for Siri (siriFile in src/shared/siri.ts). */
export interface Phone { id: string; name: string; settings: unknown; here?: unknown; orders?: unknown; told?: unknown; force?: number }

/** One that rings, as the phone's page would set it. */
export interface Bell {
  id: number
  title: string
  body: string
  at: number
  sound: string
  thread?: string
  /** The buttons it has, and what they are about (rings.ts). */
  action?: string
  extra?: { kind: string; of?: string; when: number }
}

/** All that a closed phone rings and shows. */
export interface Outside {
  /** All of `clear` go, and these are set. */
  ring: { clear: number[]; alarms: Bell[] }
  /** The desk on the lock screen; null is none. */
  glance: Shown | null
  widgets: WidgetFile
  /** The names Siri goes by. */
  tasks: SiriTask[]
  /** The open tasks, for the phone's search. */
  found: FoundTask[]
}

export function phoneOf(text: unknown): Phone | null {
  if (typeof text !== 'string' || text.length > PHONE) return null
  try {
    const p = JSON.parse(text) as Partial<Phone> | null
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || p.id.length > 80 || !isPhone(p.id) || !p.settings || typeof p.settings !== 'object') return null
    return { id: p.id, name: typeof p.name === 'string' && p.name && p.name.length <= 60 ? p.name : 'iPhone', settings: p.settings, here: p.here, orders: p.orders, told: p.told, ...(Number.isFinite(p.force) ? { force: p.force } : {}) }
  } catch {
    return null
  }
}

const bell = ({ id, title, body, schedule, sound, threadIdentifier: thread, actionTypeId: action, extra: about }: Alarm): Bell => ({
  id, title, body, at: schedule.at.getTime(), sound, ...(thread ? { thread } : {}), ...(action ? { action } : {}),
  ...(about ? { extra: { kind: about.kind, when: about.when, ...(about.of ? { of: about.of } : {}) } } : {}),
})

/**
 * What a phone rings and shows for the account as it is. 'ahead': something was done on that phone which the account has
 * not heard of, so what is set there is right and this is not. Null: a document from a newer Mayorly.
 */
export function outside(raw: unknown, phone: Phone, now: number): Outside | 'ahead' | null {
  const start = takenIn(raw, phone, now)
  if (!start) return null
  if (typeof phone.told === 'number' && !heardOf(start, phone.id, phone.told)) return 'ahead'
  // A phone's blocks turned over while it was locked.
  const s = reduce(start, { type: 'desk/tick' }, ctxAt(now, phone.id)).state
  const forced = phone.force ?? null
  return {
    ring: { clear: [...IDS, ...EYE_IDS, ...RING_IDS], alarms: [...alarmsOf(s, now, phone.id, null, forced !== null).notifications, ...ringAlarms(s, now)].map(bell) },
    glance: shownOf(s, now, phone.id, null, forced)?.show ?? null,
    widgets: widgetFile(s, now, phone.id),
    tasks: siriTasks(s),
    found: foundOf(s),
  }
}

// ---- Whether a phone has to hear of it ----

const second = (ms: number | undefined) => (ms === undefined ? null : Math.round(ms / 1000))
/** The blocks shown from `now` on, the one that is on first, in what makes each another. A long title is cut shorter once it is a later block's. */
const runOf = (g: Shown | null, now: number): string[] => {
  if (!g) return []
  if (g.paused) return [JSON.stringify([titled(g.title, 40), g.kind, second(g.left), g.end === undefined ? null : second(g.end - g.start), g.done])]
  return [g, ...(g.blocks ?? [])].filter((b) => b.end === undefined || b.end > now).map((b) => JSON.stringify([titled(b.title, 40), b.kind, b.color, second(b.start), second(b.end), b.done]))
}
/** Whether `is` only goes on from `was`: the same as far as both go, and further only where there was no room for more. */
const goesOn = (was: string[], is: string[], full: boolean) => is.length >= was.length && was.every((x, i) => x === is[i]) && (is.length === was.length || full)

/** The bells from `now` on, by kind: each kind has room for so many, so what lies past the last of them says nothing new. */
const GROUPS = [IDS, EYE_IDS, RING_IDS]
/** When the first bell rings that only one of the two has; null when they ring alike. */
function apart(was: Bell[], is: Bell[], now: number): number | null {
  const of = (all: Bell[], ids: number[]) => all.filter((b) => b.id >= ids[0] && b.id <= ids[ids.length - 1])
  const blocks = of(was, IDS)
  const at = GROUPS.flatMap((ids) => {
    const had = of(was, ids)
    // The eye breaks go on for as long as the blocks do.
    const full = had.length >= ids.length || (ids === EYE_IDS && blocks.length >= IDS.length)
    const to = full ? Math.max(...had.map((b) => b.at), 0) : Infinity
    const line = (all: Bell[]) => new Map(all.filter((b) => b.at > now + 1000 && b.at <= to).map((b) => [`${second(b.at)} ${b.title} ${b.body}`, b.at]))
    const [a, b] = [line(had), line(of(is, ids))]
    return [...[...a].filter(([k]) => !b.has(k)), ...[...b].filter(([k]) => !a.has(k))].map(([, t]) => t)
  })
  return at.length ? Math.min(...at) : null
}

/**
 * The days both have, with what was due by now late in either. When the plan has a task start says nothing new: that moves
 * with every quarter of an hour somebody works, and would use up what iOS lets an app be woken.
 */
const daysOf = (w: WidgetFile, from: number, now: number) => JSON.stringify([w.places, w.days.filter((d) => d.from >= from).slice(0, 2).map((d) => [d.from, d.more, d.tasks.map((t) => [t.id, t.title, t.color, t.due ? (t.due <= now ? 'late' : t.at) : t.at === 'late' ? 'late' : ''])])])

/** How soon a phone that was given `was` has to hear of `is`: now for what rings and the desk, later for the lists, or not at all. */
export function news(was: Outside, is: Outside, now: number): 'now' | 'later' | null {
  const rings = apart(was.ring.alarms, is.ring.alarms, now)
  // One for tomorrow morning is in time later on.
  if (rings !== null && rings < now + 3 * LATER_MS) return 'now'
  if (!goesOn(runOf(was.glance, now), runOf(is.glance, now), (was.glance?.blocks?.length ?? 0) >= COURSE)) return 'now'
  const from = is.widgets.days[0]?.from ?? 0
  return rings !== null || daysOf(was.widgets, from, now) !== daysOf(is.widgets, from, now) || JSON.stringify(was.found) !== JSON.stringify(is.found) ? 'later' : null
}

// ---- The lock screen ----

/** Swift counts its dates from 2001, and iOS reads a push the way Swift writes one (DeskAttributes.swift). */
const APPLE_EPOCH = 978_307_200
const swift = (ms: number) => ms / 1000 - APPLE_EPOCH
/** The most Apple takes, with some room for what is round it. */
const LIVE_BYTES = 3_900

/** What the lock screen shows, as its own state (DeskAttributes.ContentState): what the app makes of the same words. */
export function stateOf(g: Shown): Record<string, unknown> {
  const { start, end, left, eye, ...rest } = g
  return {
    ...rest, start: swift(start), left: left / 1000, ...(end === undefined ? {} : { end: swift(end) }),
    ...(eye ? { eye: { still: eye.still, ...(eye.fills === null ? {} : { fills: swift(eye.fills) }), drains: eye.drains.map(swift) } } : {}),
  }
}
/** What makes it another picture. Paused, only what is left counts, and its start moves with the clock. */
const pictureOf = (g: Shown | null): string => (g ? JSON.stringify([g.title, g.kind, g.color, g.paused, g.paused ? [second(g.left), g.end === undefined ? null : second(g.end - g.start)] : [second(g.start), second(g.end)], g.rest, g.waits, g.done, g.next, g.blocks, !!g.eye]) : '')

export function livePush(g: Shown | null, now: number): unknown {
  const aps = (more: object) => ({ aps: { timestamp: Math.floor(now / 1000), ...more } })
  // The desk stood down, or runs on another device now.
  if (!g) return aps({ event: 'end', 'dismissal-date': Math.floor(now / 1000) })
  const stale = g.paused || g.end === undefined ? {} : { 'stale-date': Math.ceil(g.end / 1000) + 1 }
  for (let blocks = g.blocks; ; blocks = blocks?.slice(0, -1)) {
    const body = aps({ event: 'update', ...stale, 'content-state': stateOf({ ...g, ...(blocks?.length ? { blocks } : { blocks: undefined }) }) })
    if (!blocks?.length || Buffer.byteLength(JSON.stringify(body)) <= LIVE_BYTES) return body
  }
}

// ---- Telling them ----

interface Row { device: string; token: string; built: boolean; live: string | null; writer: string | null; phone: Phone; heard: Date }
interface Mine {
  /** What it was given or told of last; null when this server does not know. */
  had: Outside | null
  /** The picture its lock screen has; null when that is not known. */
  live: string | null
  /** The revision that was looked at last. */
  revision: number
  /** When it was woken last, and when its lock screen was told. */
  woken: number
  told: number
  /** When its lock screen was put up. */
  up: number
  tries: number
}
const known = new Map<string, Map<string, Mine>>()
const timers = new Map<string, { at: number; timer: NodeJS.Timeout }>()
const busy = new Map<string, Promise<void>>()
let apns: Apns | null | undefined
const apple = () => (apns === undefined ? (apns = apnsOf()) : apns)

const mineOf = (userId: string, device: string): Mine => {
  const all = known.get(userId) ?? new Map<string, Mine>()
  known.set(userId, all)
  const m = all.get(device) ?? { had: null, live: null, revision: -1, woken: 0, told: 0, up: 0, tries: 0 }
  all.set(device, m)
  return m
}
const complain = (what: string) => (err: unknown) => console.error(`[pocket] ${what}:`, err instanceof Error ? err.message : err)

/** Sends one, and keeps what Apple says of its token. False when it did not go. */
async function send(userId: string, row: Row, p: Omit<Push, 'token' | 'built'>): Promise<boolean> {
  const live = p.kind === 'liveactivity'
  const token = live ? row.live! : row.token
  try {
    const sent = await apple()!.send({ ...p, token, built: row.built })
    if (sent === 'gone') {
      await pool.query(live ? 'UPDATE pockets SET live = NULL WHERE user_id = $1 AND device = $2 AND live = $3' : 'DELETE FROM pockets WHERE user_id = $1 AND device = $2 AND token = $3', [userId, row.device, token])
    } else if (sent === 'other') {
      await pool.query('UPDATE pockets SET built = $3 WHERE user_id = $1 AND device = $2', [userId, row.device, !row.built])
      row.built = !row.built
    }
    return true
  } catch (err) {
    complain('could not tell a phone')(err)
    return false
  }
}

/** Looks at an account, tells whoever has to hear of it, and wakes again for what is due next. */
async function look(userId: string): Promise<void> {
  if (!apple()) return
  const { rows } = await inTurn(() => pool.query<Row & { state: string; revision: number; updated_at: Date; by: string | null }>(
    `SELECT p.device, p.token, p.built, p.live, p.writer, p.phone, p.heard, s.state::text AS state, s.revision, s.updated_at, s.device AS by
     FROM pockets p JOIN users u ON u.id = p.user_id AND u.token_version = p.token_version JOIN states s ON s.user_id = p.user_id
     LEFT JOIN sessions e ON e.id = p.session WHERE p.user_id = $1 AND e.ended_at IS NULL`, [userId]))
  if (!rows.length) return void known.delete(userId)
  const raw: unknown = JSON.parse(rows[0].state)
  const { revision, by, updated_at } = rows[0]
  let next = Infinity
  for (const row of rows) {
    const now = Date.now()
    const mine = mineOf(userId, row.device)
    const is = outside(raw, row.phone, now)
    if (!is || is === 'ahead') continue
    const picture = pictureOf(is.glance)
    // Written by that phone itself: it has set all of this already. So it is after a word to Siri, whose answer had it.
    if (revision !== mine.revision && by !== null && (by === row.writer || (by === 'ios-siri' && rows.length === 1))) [mine.had, mine.live] = [is, picture]
    mine.revision = revision
    /** Whether something wanted may go by now; else it is looked at again when it may. */
    const may = (at: number) => at <= now || ((next = Math.min(next, at)), false)
    let went = true

    if (row.live && now - updated_at.getTime() < LIVE_MS) {
      if (picture !== mine.live && may(Math.max(mine.told + GAP_MS, mine.up + FRESH_MS))) {
        mine.told = now
        went = await send(userId, row, { kind: 'liveactivity', body: livePush(is.glance, now), until: is.glance?.end !== undefined && !is.glance.paused ? is.glance.end : now + 3_600_000 })
        if (went) mine.live = picture
        if (went && !is.glance) await pool.query('UPDATE pockets SET live = NULL WHERE user_id = $1 AND device = $2 AND live = $3', [userId, row.device, row.live])
      }
      // The end of its block, when it is another picture.
      if (is.glance && !is.glance.paused && is.glance.end !== undefined) next = Math.min(next, is.glance.end + TURN_MS)
    }

    const soon = mine.had ? news(mine.had, is, now) : row.heard < updated_at ? 'now' : null
    mine.had ??= soon ? null : is
    if (soon && went && may(mine.woken + (soon === 'now' ? GAP_MS : LATER_MS))) {
      mine.woken = now
      went = await send(userId, row, { kind: 'background', body: { aps: { 'content-available': 1 } }, until: now + KEEP_MS, topic: 'mayorly' })
      if (went) {
        mine.had = is
        await pool.query('UPDATE pockets SET heard = now() WHERE user_id = $1 AND device = $2', [userId, row.device])
      }
    }
    mine.tries = went ? 0 : mine.tries + 1
    // Given up on for now: the next write, or iOS by itself, comes to it again.
    if (mine.tries > TRIES) [mine.had, mine.live, mine.tries] = [is, picture, 0]
    else if (!went) next = Math.min(next, now + 15_000 * 2 ** mine.tries)
  }
  if (next < Infinity) wake(userId, next)
}

/** Looked at once at a time, however often it is asked for. */
function run(userId: string): Promise<void> {
  const turn = (busy.get(userId) ?? Promise.resolve()).then(() => look(userId)).catch(complain('could not look at an account'))
  busy.set(userId, turn)
  void turn.then(() => { if (busy.get(userId) === turn) busy.delete(userId) })
  return turn
}

/** Looks at an account then, or before where that was asked for already. */
function wake(userId: string, at: number): void {
  const there = timers.get(userId)
  if (there && there.at <= at) return
  clearTimeout(there?.timer)
  const timer = setTimeout(() => {
    timers.delete(userId)
    void run(userId)
  }, Math.min(Math.max(at - Date.now(), 0), AGAIN_MS))
  timer.unref()
  timers.set(userId, { at, timer })
}

/** Every account with a phone, at start and a few times a day. */
export async function startPocket(): Promise<void> {
  if (!apple()) return
  const all = async () => {
    // Not opened for as long as a sign-in lasts: signed out, or gone.
    await pool.query(`DELETE FROM pockets WHERE seen_at < now() - interval '31 days'`)
    const { rows } = await pool.query<{ user_id: string }>('SELECT DISTINCT user_id FROM pockets')
    for (const r of rows) await run(r.user_id)
  }
  const go = () => all().catch(complain('could not start'))
  await go()
  setInterval(go, AGAIN_MS).unref()
}

onTell.push((userId) => { if (known.has(userId)) wake(userId, Date.now() + SETTLE_MS) })

/** For the tests: Apple as they have it, and one look at an account now. */
export const sendWith = (a: Apns | null): void => { apns = a }
export const lookNow = run

const HEX = /^[0-9a-f]{32,400}$/
const lately = new Map<string, number[]>()

export function mountPocket(app: Hono<{ Variables: AuthVars }>) {
  /** `{phone, now}`, the phone as its page wrote it down for Siri, and its clock. 409: it is ahead of the account and keeps what it has. */
  app.post('/pocket', requireAuth, bodyLimit({ maxSize: 256 * 1024 }), async (c) => {
    const body = (await c.req.json().catch(() => null)) as { phone?: unknown; now?: unknown } | null
    const phone = phoneOf(body?.phone)
    if (!phone) return c.json({ error: 'The phone is required' }, 400)
    const now = Number(body?.now)
    if (!(Math.abs(now - Date.now()) < CLOCK_MS)) return c.json({ error: 'That clock is off' }, 400)
    const userId = c.get('userId')
    const minute = (lately.get(userId) ?? []).filter((at) => Date.now() - at < 60_000)
    if (minute.length >= ASKS) return c.json({ error: 'Too many at once' }, 429)
    lately.set(userId, [...minute, Date.now()])
    return inTurn(async () => {
      const { rows } = await pool.query<{ state: string; revision: number }>('SELECT state::text AS state, revision FROM states WHERE user_id = $1', [userId])
      if (!rows[0]) return c.json({ error: 'Open Mayorly' }, 409)
      const is = outside(JSON.parse(rows[0].state), phone, now)
      if (!is || is === 'ahead') return c.json({ error: 'Open Mayorly' }, 409)
      const { rows: here } = await pool.query('UPDATE pockets SET phone = $3, heard = now(), seen_at = now() WHERE user_id = $1 AND device = $2 RETURNING device', [userId, phone.id, JSON.stringify(phone)])
      if (here.length && apple()) Object.assign(mineOf(userId, phone.id), { had: is, live: pictureOf(is.glance), revision: rows[0].revision })
      return c.json({ revision: rows[0].revision, ...is })
    })
  })

  /** Where a phone is reached. `live`: its lock screen has something on it, reached by that. `writer`: the name its page writes under. */
  app.put('/pocket/phone', requireAuth, bodyLimit({ maxSize: 256 * 1024 }), async (c) => {
    const body = (await c.req.json().catch(() => null)) as { token?: unknown; live?: unknown; built?: unknown; writer?: unknown; phone?: unknown } | null
    const phone = phoneOf(body?.phone)
    const token = typeof body?.token === 'string' ? body.token.toLowerCase() : ''
    const live = typeof body?.live === 'string' && HEX.test(body.live.toLowerCase()) ? body.live.toLowerCase() : null
    if (!phone || !HEX.test(token)) return c.json({ error: 'A phone and its token are required' }, 400)
    const userId = c.get('userId')
    // One phone is one account's: whoever was signed in there before is not told any more.
    await pool.query('DELETE FROM pockets WHERE token = $1 AND NOT (user_id = $2 AND device = $3)', [token, userId, phone.id])
    const { rows } = await pool.query<{ live: string | null }>('SELECT live FROM pockets WHERE user_id = $1 AND device = $2', [userId, phone.id])
    await pool.query(
      `INSERT INTO pockets (user_id, device, token, built, live, writer, phone, session, token_version) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (user_id, device) DO UPDATE SET token = $3, built = $4, live = $5, writer = $6, phone = $7, session = $8, token_version = $9, seen_at = now()`,
      [userId, phone.id, token, body?.built === true, live, typeof body?.writer === 'string' ? body.writer.slice(0, 80) : null, JSON.stringify(phone), c.get('session'), c.get('tokenVersion')])
    await pool.query('DELETE FROM pockets WHERE user_id = $1 AND device NOT IN (SELECT device FROM pockets WHERE user_id = $1 ORDER BY seen_at DESC LIMIT $2)', [userId, MOST])
    if (apple()) {
      const mine = mineOf(userId, phone.id)
      if (live !== (rows[0]?.live ?? null)) Object.assign(mine, { up: live ? Date.now() : 0, live: null })
      wake(userId, Date.now() + SETTLE_MS)
    }
    return c.json({ ok: true })
  })

  /** Signed out there. */
  app.delete('/pocket/phone/:device', requireAuth, async (c) => {
    await pool.query('DELETE FROM pockets WHERE user_id = $1 AND device = $2', [c.get('userId'), c.req.param('device')])
    known.get(c.get('userId'))?.delete(c.req.param('device'))
    return c.json({ ok: true })
  })
}
