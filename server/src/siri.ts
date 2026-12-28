import { randomUUID } from 'node:crypto'
import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { actOnPhone } from '../../src/shared/away'
import type { Room, Step } from '../../src/shared/meaning'
import { Elsewhere, settingsBefore } from '../../src/shared/more'
import { askSiri, siriTasks, talkOf, whereIs, type SiriCommand, type SiriTask } from '../../src/shared/siri'
import { VOICE_START, type Choice, type More } from '../../src/shared/voice'
import { alarmsOf, EYE_IDS, IDS, RING_IDS, ringAlarms } from '../../src/phone/alarms'
import { shownOf, type Shown } from '../../src/phone/course'
import { accountCopy, DEVICE_SETTINGS, emptyState, heardOf, isPhone, mergeSettings, migrate, reduce, unheld, type Action, type Ctx, type DeepPartial, type MayorlyState, type Settings } from './connector/core.js'
import { asRun, capture, ctxAt, done, load, ToolError } from './connector/account.js'
import { deskStays } from './connector/edit.js'
import { requireAuth, type AuthVars } from './auth.js'
import { tellMakers } from './feedback.js'
import { askMore, understand } from './reader.js'
import { AccountFull, writeNext, type Written } from './write.js'

// "Hey Siri, switch to the dishes in Mayorly", with the phone locked on the counter (MAYOR-83). iOS runs the app's
// native part for that and no page, and the rules are in the page. So the words come here, and the same step the app
// runs (src/shared/siri.ts) is made on the account's document as that phone: its own settings and its own clock, the
// document taken in as its sync would, then the act as a tap there (actOnPhone). The desk is the phone's from then on,
// and each device hears of it as of anything done on the phone, the phone itself at its next sync. What it would have
// set by itself goes back with the answer: what will ring, and what the lock screen shows.
//
// What is not the desk's leaves the desk where it is, as an agent's edit does: a line to add, a task that is changed.
//
// Words that are no command are read by an AI of the person's own (reader.ts), which takes a second, and a longer request
// (more.ts) by one more reading, which takes a few. The account is not held for that long: the command is tried first,
// and when it comes to a question for the AI, nothing is written; the question is asked, and the command is done again
// with the answer, on the document as it is by then. So it is with words for the people who make Mayorly.

/** Who writes, as the document keeps it: beside the phones' own names, `ios-1a2b3c4d`. */
const WRITER = 'ios-siri'

/** The phone, as its page wrote it down (src/phone/siri.ts): the id its desk is claimed with, its name, its settings and what it keeps to itself. */
interface Phone {
  id: string
  name: string
  settings: unknown
  here?: unknown
  /** The orders for its settings it has heard: each is carried out once. */
  orders?: unknown
  /** When somebody last did anything on it. */
  told?: unknown
  /** The zone it is in. */
  tz?: unknown
  /** The AI provider put first there. */
  prefer?: unknown
  /** A break of its eye breaks' own clock, while they are in force mode (src/phone/force.ts). */
  force?: unknown
}

export interface Asked {
  /** How long the phone waits for the answer in all, in ms; an app from before this does not say. */
  waits?: number
  command: SiriCommand
  phone: Phone
  /** The conversation so far, as it was last answered. */
  talk: unknown
}

export interface Answered {
  says: string
  /** Kept on the phone as it is, for the next command. */
  talk: string
  /** Several fit: Siri asks which, and the one meant comes as a command of its own. */
  options?: Choice[]
  /** It is a question, and what is said next is the answer. */
  asks?: true
  /** Set where the desk was moved: all of `clear` go, and these ring. */
  ring?: { clear: number[]; alarms: { id: number; title: string; body: string; at: number; sound: string; thread?: string }[] }
  /** Set where the desk was moved: what the lock screen shows, or null for nothing. */
  glance?: Shown | null
  /** The names Siri goes by next time. */
  tasks: SiriTask[]
}

/** What the phone has to set by itself for the desk as it is: what will ring there, and what its lock screen shows. */
const sets = (s: MayorlyState, now: number, { id: phone, force }: Phone): Pick<Answered, 'ring' | 'glance'> => ({
  ring: {
    clear: [...IDS, ...EYE_IDS, ...RING_IDS],
    alarms: [...alarmsOf(s, now, phone, null, typeof force === 'number').notifications, ...ringAlarms(s, now)].map((n) => ({ id: n.id, title: n.title, body: n.body, at: n.schedule.at.getTime(), sound: n.sound, ...(n.threadIdentifier ? { thread: n.threadIdentifier } : {}) })),
  },
  glance: shownOf(s, now, phone, null, typeof force === 'number' ? force : null)?.show ?? null,
})

/** What a command needs from outside the account: an AI's readings, and somewhere to send words for Mayorly's makers. */
export interface Outside {
  read?: (room: Room) => Promise<Step[] | null>
  more?: More
  tell?: (text: string) => Promise<string | null>
}

const isOwn = (key: string) => (DEVICE_SETTINGS as readonly string[]).includes(key)

/** The account as this phone has it on hearing of it now, or null for a document from a newer Mayorly. */
export function takenIn(raw: unknown, phone: Phone, now: number): MayorlyState | null {
  const heard = Array.isArray(phone.orders) ? phone.orders : []
  const orders = (raw as Partial<MayorlyState> | null)?.deviceOrders
  const mine = migrate({ ...emptyState(), settings: phone.settings, here: phone.here, deviceOrders: Array.isArray(orders) ? orders.filter((o) => heard.includes(o?.id)) : [] })
  if (!mine || !raw) return null
  const s = reduce(mine, { type: 'sync/replace', state: raw }, ctxAt(now, phone.id)).state
  return s === mine ? null : s
}

/**
 * One command, on the account's document. Null when the app has to do it: that cannot be read here, or it lacks what
 * was done on the phone last. Locked before that was sent, the phone shows another desk than the account's, and what
 * she is asked is said of that one; opened, Mayorly sends it first.
 */
export async function siri(raw: unknown, { command, phone, talk }: Asked, now: number, { read, more, tell }: Outside = {}): Promise<Written<Answered | null>> {
  const start = takenIn(raw, phone, now)
  if (!start) return { doc: null, result: null }
  const ctx = ctxAt(now, phone.id)
  // A phone's blocks turned over while it was locked.
  const found = reduce(start, { type: 'desk/tick' }, ctx).state
  let s = found
  /** Something was done on the desk, or to the lists, as the phone. */
  let moved = false
  /** The document with the lines that were added, or taken back again: written by themselves, they leave the desk where it is. */
  let doc: Record<string, unknown> | null = null
  // Asked a second time, by a phone the first answer never reached. How to take it back went with that answer.
  if ((raw as { pushes?: Record<string, unknown> }).pushes?.siri === command.id) return { doc: null, result: { says: 'Done', talk: JSON.stringify(VOICE_START), tasks: siriTasks(s), ...sets(s, now, phone) } }
  if (typeof phone.told === 'number' && !heardOf(start, phone.id, phone.told)) return { doc: null, result: null }
  /** The account's document with something done to it, as an edit of the connector's own; `on`, the phone's view of it with the same. */
  const edit = (fn: (of: MayorlyState, ctx: Ctx) => MayorlyState, on: MayorlyState) => {
    const before = load(doc ?? raw)
    doc = done(doc ?? raw, before, fn(asRun(before, now), ctxAt(now)), now, null).doc ?? doc
    s = on
  }
  /** One thing done to the lists, which leaves the desk where it is; false when it would not. */
  const besides = (a: Action): boolean => {
    // What is new has one id in both.
    const ids: string[] = []
    const again = (of: Ctx): Ctx => ((i) => ({ ...of, newId: () => (ids[i++] ??= randomUUID()) }))(0)
    const next = reduce(s, a, again(ctxAt(now))).state
    if (a.type.startsWith('desk/') || !deskStays(s, next)) return false
    edit((of, own) => reduce(of, a, again(own)).state, next)
    return true
  }
  /** The account's settings where they are, and this phone's own as an order to it, which it hears at its next sync. */
  const settle = (a: Extract<Action, { type: 'settings/update' }>) => {
    const next = reduce(s, a, ctx).state
    const patch = (settingsBefore(next.settings, s.settings) ?? {}) as Record<string, unknown>
    // One of the account's that it keeps to itself is in no document.
    const kept = (next.here?.kept ?? []).some((key) => ((group, field) => group in patch && (!field || field in (patch[group] as object)))(...(key.split('.') as [string, string?])))
    if (kept) throw new Elsewhere()
    const part = (own: boolean) => Object.fromEntries(Object.entries(patch).filter(([k]) => isOwn(k) === own)) as DeepPartial<Settings>
    const [account, mine] = [part(false), part(true)]
    edit((of, own) => {
      const whole = mergeSettings(of.settings, account)
      const groups = Object.fromEntries(Object.keys(account).map((k) => [k, whole[k as keyof Settings]]))
      const settled = Object.keys(groups).length ? reduce(of, { type: 'settings/update', patch: groups }, own).state : of
      return Object.keys(mine).length ? reduce(settled, { type: 'settings/order', device: phone.id, patch: mine }, own).state : settled
    }, next)
  }
  /** Words went out to somebody: done again, they would go twice. */
  let went = false
  const told = await askSiri({
    state: () => s,
    now: () => now,
    tz: typeof phone.tz === 'string' && phone.tz ? phone.tz : s.settings.calendar.tz || undefined,
    ...(s.settings.voice.any ? { understand: read, more } : {}),
    tellMakers: tell && (async (text) => {
      const no = await tell(text)
      went ||= no === null
      return no
    }),
    act: (actions) => {
      for (const a of actions) {
        if (a.type === 'settings/update') settle(a)
        else if (!besides(a)) {
          s = actOnPhone(s, a, phone.name, ctx).state
          moved = true
        }
      }
    },
    add: async (line) => {
      try {
        const r = capture(doc ?? raw, line, false, now)
        doc = r.doc ?? doc
        const { filed } = r.result
        // On this phone's own copy too, under the same id: what else was asked for in the same breath is done with it there.
        if (filed) s = reduce(s, { type: 'entry/capture', text: line }, { ...ctxAt(now), newId: () => filed.id }).state
        const undo: Action[] = filed ? [{ type: filed.kind === 'couch' ? 'leisure/delete' : filed.kind === 'chore' ? 'chore/remove' : 'entry/delete', id: filed.id }] : []
        return { undo, where: whereIs(load(doc ?? raw), undo) }
      } catch (err) {
        // It is on the couch list, or a chore, already.
        if (err instanceof ToolError) return { undo: [], where: null }
        throw err
      }
    },
  }, talkOf(talk), command).catch((err: unknown) => {
    // Only the phone's own page can do it: Mayorly opens for it.
    if (err instanceof Elsewhere) return null
    throw err
  })
  if (!told) return { doc: null, result: null }
  const { says, options, asks, talk: next } = told
  const answer: Answered = { says, talk: JSON.stringify(next), tasks: siriTasks(s), ...(options ? { options } : {}), ...(asks ? { asks } : {}) }
  if (moved) {
    // What changed is told from the document itself, not from this phone's view of it: a desk that ran elsewhere is
    // held there, its interval ended at this very moment, and a pause would look like no change. No setting did.
    const before = load(doc ?? raw)
    doc = done(doc ?? raw, before, { ...accountCopy(unheld(s)), settings: before.settings, common: before.common, deviceOrders: before.deviceOrders }, now, null).doc ?? doc
  }
  // A task called otherwise, longer blocks, the eye break turned on: what rings and shows there may be another by an edit too.
  if (doc) {
    const is = sets(s, now, phone)
    if (moved || JSON.stringify(is) !== JSON.stringify(sets(found, now, phone))) Object.assign(answer, is)
  }
  // Signed as a push is, so one asked for again is known.
  const out = doc ?? (went ? (raw as Record<string, unknown>) : null)
  return { doc: out && { ...out, pushes: { ...(out.pushes as Record<string, string> | undefined), siri: command.id } }, result: answer }
}

const text = (x: unknown, most: number): x is string => typeof x === 'string' && x.length <= most
/** The most of a conversation: its last act, how to take that back, and what she asked. */
const TALK = 64 * 1024

/** What the phone sends, checked: `phone` and `talk` are JSON it keeps without reading. */
function asked(body: unknown): Asked | null {
  const b = body as Record<string, unknown> | null
  if (!b || typeof b !== 'object' || !text(b.id, 80) || !b.id || !text(b.text, 500) || !['switch', 'say', 'add'].includes(b.kind as string) || (b.taskId !== undefined && !text(b.taskId, 80)) || (b.of !== undefined && !text(b.of, 80)) || typeof b.phone !== 'string') return null
  try {
    const phone = JSON.parse(b.phone) as Partial<Phone> | null
    if (!phone || !text(phone.id, 80) || !isPhone(phone.id) || !phone.settings || typeof phone.settings !== 'object') return null
    let talk: unknown = null
    // The conversation is worth less than the command: one that cannot be read starts over.
    try {
      if (text(b.talk, TALK)) talk = JSON.parse(b.talk)
    } catch {
      talk = null
    }
    return {
      waits: Number(b.waits) > ON_THE_WAY_MS ? Number(b.waits) : undefined,
      command: { id: b.id, kind: b.kind as SiriCommand['kind'], text: b.text, ...(b.taskId ? { taskId: b.taskId as string } : {}), ...(typeof b.picked === 'boolean' ? { picked: b.picked } : {}), ...(b.of !== undefined ? { of: b.of as string } : {}) },
      phone: { id: phone.id, name: text(phone.name, 60) && phone.name ? phone.name : 'iPhone', settings: phone.settings, here: phone.here, orders: phone.orders, told: phone.told, tz: text(phone.tz, 64) ? phone.tz : undefined, prefer: phone.prefer, ...(Number.isFinite(phone.force) ? { force: phone.force } : {}) },
      talk,
    }
  } catch {
    return null
  }
}

/** A phone's clock is what its acts are stamped by. One that is plainly wrong stamps them itself, or they would lie days off for it. */
const CLOCK_MS = 24 * 3_600_000

/**
 * Each account's last command and what came of it, for five minutes: a phone whose answer was lost, or slow, asks again
 * at once under the same id, and hears what was done. In memory only, and one an account.
 */
const answers = new Map<string, { id: string; answer: Promise<Answered | null>; forget: ReturnType<typeof setTimeout> }>()
const KEPT_MS = 5 * 60_000
/** The phone waits some seconds, asks again and waits once more; then Mayorly opens and does it itself. Done here later than that, it would be done twice. This is for one that does not say how long. */
const GIVEN_UP_MS = 8_500
const LONGEST_MS = 20_000
/** Of what it waits, this is for the way there and back. */
const ON_THE_WAY_MS = 500
/** And of the rest, this for what is still to be done with what an AI made of it, and this at least for words that have to go somewhere. */
const LAST_MS = 1_000
const SENDS_MS = 3_000
/** The most commands of one account in a minute. Nobody says more; a phone gone wrong would keep every other account waiting. */
const MOST = 30
const lately = new Map<string, number[]>()

/** A command, tried and then done: what is to be asked or sent outside is, in between, with the account let go. */
async function carriedOut(userId: string, ask: Asked, clock: number): Promise<Answered | null> {
  const until = Date.now() + (ask.waits ? Math.min(LONGEST_MS, ask.waits - ON_THE_WAY_MS) : GIVEN_UP_MS)
  let known: { of: string; steps: Step[] | null } | null = null
  let readings = 0
  /** What a longer request came to. It names things by their ids, so it holds when the lists have changed since; the numbers in a reading would not. */
  let came: { answer: unknown } | null = null
  /** Words for Mayorly's makers, and what became of each. */
  const sent = new Map<string, string | null>()
  for (;;) {
    let open: (() => Promise<void>) | null = null
    const outside = (go: () => Promise<void>) => void (Date.now() < until && (open ??= go))
    const r = await writeNext(userId, WRITER, async (raw, now) => {
      // Never true of a clock that is no number. Words that went out are written down as sent, however late it is.
      if ((now > until && !sent.size) || !(Math.abs(clock - now) < CLOCK_MS)) return { doc: null, result: null }
      const w = await siri(raw, ask, clock, {
        read: async (room) => {
          const of = JSON.stringify(room)
          if (known?.of === of) return known.steps
          // Where the account moved on meanwhile it is asked about once more, and then done without: Siri is waiting.
          if (readings < 2) outside(async () => void (readings++, known = { of, steps: await understand(userId, room, ask.phone.prefer).catch(() => null) }))
          return null
        },
        more: async (q, read) => {
          if (came) return came.answer as ReturnType<typeof read>
          outside(async () => void (came = { answer: await askMore(userId, q, read, ask.phone.prefer, Math.max(0, until - Date.now() - LAST_MS)).catch(() => null) }))
          return null
        },
        tell: async (text) => {
          const no = sent.get(text)
          if (no !== undefined) return no
          if (until - Date.now() < SENDS_MS) return 'there was no time'
          outside(async () => void sent.set(text, await tellMakers(userId, text).catch(() => 'the board could not be reached')))
          return 'there was no time'
        },
      })
      // What is not to be done here the page does, all of it: it sends the words as well.
      if (!w.result) open = null
      return open ? { doc: null, result: null } : w
    })
    if (!open) return r
    await (open as () => Promise<void>)()
  }
}

export function mountSiri(app: Hono<{ Variables: AuthVars }>) {
  app.post('/siri', requireAuth, bodyLimit({ maxSize: 256 * 1024 }), async (c) => {
    const body = await c.req.json().catch(() => null)
    const ask = asked(body)
    if (!ask) return c.json({ error: 'A command and the phone are required' }, 400)
    const userId = c.get('userId')
    const clock = Number((body as { now?: unknown }).now)
    let kept = answers.get(userId)
    if (kept?.id !== ask.command.id) {
      const minute = (lately.get(userId) ?? []).filter((at) => Date.now() - at < 60_000)
      if (minute.length >= MOST) return c.json({ error: 'Too many at once' }, 429)
      lately.set(userId, [...minute, Date.now()])
      clearTimeout(kept?.forget)
      const answer = carriedOut(userId, ask, clock)
      const forget = setTimeout(() => answers.get(userId)?.answer === answer && answers.delete(userId), KEPT_MS)
      forget.unref()
      answers.set(userId, (kept = { id: ask.command.id, answer, forget }))
    }
    try {
      const r = await kept.answer
      return r ? c.json(r) : c.json({ error: 'Open Mayorly' }, 409)
    } catch (err) {
      if (answers.get(userId)?.answer === kept.answer) answers.delete(userId)
      // The phone has the room, and says in Settings what to do about it.
      if (err instanceof AccountFull) return c.json({ error: 'Open Mayorly' }, 409)
      console.error('[siri]', err)
      return c.json({ error: 'Try again shortly' }, 503)
    }
  })
}
