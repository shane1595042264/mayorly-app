import { comesBack, eventAt, eventsIn, linkOf, validSpan, type EventOn, type EventPatch } from '../core/calevents'
import { cut } from '../core/format'
import { isPhone, wordsOf } from '../core/handover'
import type { Action } from '../core/reducer'
import type { CalBlock, ChoreRepeat, Epoch, Id, MayorlyState } from '../core/model'
import { dayAt } from '../core/when'
import { realZone, ruleOf } from './import/dates'

// The plan in Google Calendar, both ways (docs/google-calendar.md). It stands in one calendar that Mayorly made there and
// that nothing else writes: each session, each pin and each event of yours from now to the end of the plan's range is one
// event of Google's. All here is pure: what is to be there, what somebody changed there and which acts that comes to here,
// and what is left to write. The asking is main/calendar/google.ts, the clock main/calendar/gcalsync.ts.
//
// Three things are compared for each event: what it is here, what it is there, and what Mayorly wrote there last, which
// stands on the event itself in a property nobody sees. So whoever changed it is plain, on every computer and after a
// restart, and what Mayorly wrote is never taken for a hand's.

const MIN = 60_000

// ---- Names ----

/** A session of the plan, or an event of yours, a pin among them. */
export type Kind = 'b' | 'e'
const LETTERS = '0123456789abcdefghijklmnopqrstuv'
const HEAD = 'm1'
/** Before the id of an event that was made in Google: it goes on there as the one it is. */
const TAKEN = 'goo:'
/** And of one that comes back, which stands there once for each time from then on. */
const TAKEN_SERIES = 'gor:'
const takenOf = (id: Id): string | null => /^goo:([a-z0-9_]{5,1024})$/.exec(id)?.[1] ?? null

/** The id something has at Google, the same from every computer: base32hex, all that Google takes. */
export function outId(kind: Kind, id: Id): string {
  const taken = kind === 'e' ? takenOf(id) : null
  if (taken) return taken
  let [out, bits, n] = ['', 0, 0]
  for (const byte of new TextEncoder().encode(`${HEAD}:${kind}:${id}`)) {
    bits = (bits << 8) | byte
    for (n += 8; n >= 5; n -= 5) out += LETTERS[(bits >> (n - 5)) & 31]
    bits &= (1 << n) - 1
  }
  return n ? out + LETTERS[(bits << (5 - n)) & 31] : out
}

/** What such an id is the name of here; null for one Google gave. */
export function ownOf(gid: string): { kind: Kind; id: Id } | null {
  const bytes: number[] = []
  let [bits, n] = [0, 0]
  for (const c of gid) {
    const v = LETTERS.indexOf(c)
    if (v < 0) return null
    bits = (bits << 5) | v
    if ((n += 5) >= 8) bytes.push((bits >> (n -= 8)) & 255)
    bits &= (1 << n) - 1
  }
  const m = /^m1:([be]):(.+)$/s.exec(new TextDecoder().decode(Uint8Array.from(bytes)))
  return m && { kind: m[1] as Kind, id: m[2] }
}

// ---- What it says ----

/** What is compared of an event: to the second, which is all Google keeps. */
export interface Says { start: Epoch; end: Epoch; title: string; note: string }

const sec = (t: number) => Math.floor(t / 1000)
/** A short sum of a text (FNV-1a). */
function sum(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
/** A tag with nothing in it but what a tag has, so "a <b and c> d" stays what it is. */
const TAG = /<\/?[a-z][a-z0-9-]*(?:\s+[a-z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))*\s*\/?>/gi
/** The words of a description: Google's own page writes one in HTML as soon as somebody types into it. */
function plain(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi, '\n')
    .replace(TAG, '')
    .replace(/&(?:([a-z]+)|#(\d{1,6}));/gi, (all, name: string | undefined, code: string | undefined) => (name ? ENTITIES[name.toLowerCase()] ?? all : Number(code) > 0 && Number(code) < 0x110000 ? String.fromCodePoint(Number(code)) : all))
}
const titled = (t: string) => cut(t.replace(/\s+/g, ' ').trim(), 300).trim()
// As much as an event here holds. A longer text there stays there as it is.
const noted = (t: string) => cut(plain(t).replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').trim(), 400).trim()

const sayOf = (x: Says) => [sec(x.start).toString(36), sec(x.end).toString(36), sum(x.title), sum(x.note)].join('.')
/** What stands on an event of Mayorly's. It names the event, since a copy somebody makes of it there takes the property along. */
const markOf = (gid: string, x: Says) => `1.${sum(gid)}.${sayOf(x)}`
const MARK = 'mayorly'

/** What Mayorly wrote there last: the moments, and sums of its words. */
interface Wrote { start: number; end: number; title: string; note: string }
const saidThen = (w: Wrote) => [w.start.toString(36), w.end.toString(36), w.title, w.note].join('.')

/** An event as Google has it. */
export interface GEvent extends Says {
  id: string
  etag: string
  /** When it was changed last, by anybody. */
  updated: Epoch
  was: Wrote | null
  /** Deleted there. */
  gone: boolean
  /** For whole days, with no times. */
  whole: boolean
  /** How it comes back, in Google's words; null for one that comes once. */
  rule: string[] | null
  zone: string | null
  /** One of a series that was changed or deleted by itself: which series, and when it was to be. */
  of: string | null
  from: Epoch | null
  /** The address of whoever made it, which is the account it is in. */
  by: string | null
}

/** All that is asked of the calendar, which holds nothing but what is Mayorly's or was put into it. */
export const OUT_FIELDS = 'id,etag,status,updated,summary,description,start,end,recurrence,recurringEventId,originalStartTime,extendedProperties/private,creator/email'

interface RawTime { date?: unknown; dateTime?: unknown; timeZone?: unknown }
interface Raw { id?: unknown; etag?: unknown; status?: unknown; updated?: unknown; summary?: unknown; description?: unknown; start?: RawTime; end?: RawTime; recurrence?: unknown; recurringEventId?: unknown; originalStartTime?: RawTime; extendedProperties?: { private?: Record<string, unknown> }; creator?: { email?: unknown } }
const word = (x: unknown): string => (typeof x === 'string' ? x : '')
const num = (x: number) => (Number.isFinite(x) ? x : 0)

export function outEvent(raw: unknown): GEvent | null {
  const e = raw as Raw | null
  if (!e || typeof e !== 'object' || !word(e.id)) return null
  const id = word(e.id)
  const m = /^1\.([0-9a-z]+)\.([0-9a-z]+)\.([0-9a-z]+)\.([0-9a-z]+)\.([0-9a-z]+)$/.exec(word(e.extendedProperties?.private?.[MARK]))
  return {
    id, etag: word(e.etag), updated: num(Date.parse(word(e.updated))),
    start: num(Date.parse(word(e.start?.dateTime))), end: num(Date.parse(word(e.end?.dateTime))),
    title: titled(word(e.summary)), note: noted(word(e.description)),
    was: m && m[1] === sum(id) ? { start: parseInt(m[2], 36), end: parseInt(m[3], 36), title: m[4], note: m[5] } : null,
    gone: e.status === 'cancelled', whole: !!word(e.start?.date),
    rule: Array.isArray(e.recurrence) && e.recurrence.length ? e.recurrence.map(word) : null, zone: word(e.start?.timeZone) || null,
    of: word(e.recurringEventId) || null, from: num(Date.parse(word(e.originalStartTime?.dateTime))) || null,
    by: word(e.creator?.email) || null,
  }
}
/** One that is known to be gone and nothing more. */
export const goneEvent = (id: string, at: Epoch): GEvent => ({ id, etag: '', updated: at, start: 0, end: 0, title: '', note: '', was: null, gone: true, whole: false, rule: null, zone: null, of: null, from: null, by: null })

// ---- What is to be there ----

export interface Item extends Says { gid: string; kind: Kind; id: Id }

/** What a session says of itself there. No due and no count of what is left: each change of those would be a write. */
export const SESSION_NOTE = 'Planned by Mayorly. Move it and it stays where you put it.'

const partOf = (b: CalBlock) => (b.of > 1 ? ` (${b.chunk} of ${b.of})` : '')
/** One that comes once, or one of a series; never a series as a whole, which stands there once for each time. */
const single = (e: EventOn | null): EventOn | null => (e && (e.series || !comesBack(e)) ? e : null)
const itemOf = (e: EventOn): Item => ({ gid: outId('e', e.id), kind: 'e', id: e.id, start: e.start, end: e.end, title: titled(e.title), note: noted(e.note ?? '') })

/** The plan from now to the end of its range: what the calendar shows as Mayorly's own. Never an outside calendar's event, never a birthday. */
export function planOut(s: MayorlyState, now: Epoch): Item[] {
  const titles = new Map(s.entries.map((e) => [e.id, e.title]))
  const out: Item[] = []
  for (const b of s.calendar.blocks) {
    const title = titles.get(b.entryId)
    if (title === undefined || b.end <= now || !(b.end > b.start)) continue
    out.push({ gid: outId('b', b.id), kind: 'b', id: b.id, start: b.start, end: b.end, title: titled(title + partOf(b)), note: SESSION_NOTE })
  }
  for (const e of eventsIn(s, now, Math.max(now, s.calendar.horizonEnd ?? 0))) if (single(e)) out.push(itemOf(e))
  return out.sort((a, b) => a.start - b.start || (a.gid < b.gid ? -1 : 1))
}

/** The event here that one of Google's is, beyond the range too; null where there is none any more. */
export function hereOf(s: MayorlyState, gid: string): Item | null {
  const own = ownOf(gid)
  if (own?.kind === 'b') return null
  const e = single(eventAt(s, own ? own.id : TAKEN + gid))
  return e && itemOf(e)
}

// ---- What came of it there ----

/** When something here was found to be another than what stands there, and what it was found to be. */
export type Noticed = Map<string, { say: string; at: Epoch }>

/** Looks which events were changed here since they were written. An event keeps no time of its own changes, so it counts from when this computer saw it. */
export function notice(items: Item[], have: Map<string, GEvent>, noticed: Noticed, now: Epoch): void {
  for (const x of items) {
    const g = have.get(x.gid)
    const say = sayOf(x)
    if (x.kind === 'b' || !g?.was || say === saidThen(g.was)) noticed.delete(x.gid)
    else if (noticed.get(x.gid)?.say !== say) noticed.set(x.gid, { say, at: now })
  }
}

export interface Look {
  have: Map<string, GEvent>
  /** The events of yours that were there when it was looked at last: one of them gone is one somebody deleted. */
  alive: ReadonlySet<string>
  /** What was taken from there already, by the etag it had: once, however long it takes until it is written again. */
  took: ReadonlyMap<string, string>
  noticed: Noticed
}
export interface Taken {
  /** The acts it comes to here, the very ones a hand uses. */
  actions: Action[]
  /** Whose etag has been dealt with. */
  took: string[]
  moved: number
  made: number
  deleted: number
  /** So many were gone at once that it was no hand's doing: they stay here and are written again. */
  spared: number
}
/** More deleted between two looks than anybody deletes one by one in a minute: a calendar emptied by another app is not to empty this one. */
export const MANY_GONE = 10

const DAY_NONE = /^\d{8}$/
/** How one comes back as an event here can; null for what none can (the second Tuesday, days listed one by one). */
function comesOf(g: GEvent, tz: string): { repeat: ChoreRepeat; tz: string; until?: string; times?: number } | null {
  const line = g.rule?.length === 1 && /^RRULE:/i.test(g.rule[0]) ? g.rule[0] : null
  if (!line) return null
  const zone = realZone(g.zone) ?? tz
  const first = dayAt(g.start, zone)
  const parts = line.replace(/^RRULE:/i, '').split(';')
  const as = ruleOf(`RRULE:${parts.filter((p) => !/^(?:UNTIL|COUNT|WKST)=/i.test(p)).join(';')}`, first, first)?.as
  if (!as) return null
  const [until, times] = ['UNTIL', 'COUNT'].map((k) => parts.find((p) => p.toUpperCase().startsWith(`${k}=`))?.slice(k.length + 1))
  const u = until && /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)Z?)?$/i.exec(until)
  const last = !u ? undefined : DAY_NONE.test(until) ? `${u[1]}-${u[2]}-${u[3]}` : dayAt(Date.UTC(+u[1], +u[2] - 1, +u[3], +u[4], +u[5], +u[6]), zone)
  return { repeat: as, tz: zone, ...(last ? { until: last } : {}), ...(Number(times) > 0 ? { times: Number(times) } : {}) }
}

/** An event here has times and is a day long at most. */
const held = (g: GEvent) => !g.whole && validSpan(g.start, g.end)
const timed = (a: { start: number; end: number }, b: Says) => a.start !== sec(b.start) || a.end !== sec(b.end)

/** What of an event of yours is changed as it is there: only what somebody changed there, and of what was changed on both sides only where theirs is the later. */
function changesOf(g: GEvent, here: Item, noticed: Noticed): EventPatch {
  const p: EventPatch = {}
  // Never written by Mayorly so far, as one just taken: whatever is another than here is their change.
  const was = g.was ?? { start: sec(here.start), end: sec(here.end), title: sum(here.title), note: sum(here.note) }
  const later = (noticed.get(g.id)?.at ?? 0) <= g.updated
  if (held(g) && timed(was, g) && timed({ start: sec(g.start), end: sec(g.end) }, here) && (later || !timed(was, here))) Object.assign(p, { start: g.start, end: g.end })
  if (g.title && sum(g.title) !== was.title && g.title !== here.title && (later || sum(here.title) === was.title)) p.title = g.title
  if (sum(g.note) !== was.note && g.note !== here.note && (later || sum(here.note) === was.note)) p.note = g.note
  return p
}
const any = (p: object) => Object.keys(p).length > 0

/** What somebody did in Google Calendar since, as acts here. */
export function takeBack(s: MayorlyState, look: Look, now: Epoch): Taken {
  const tz = s.settings.calendar.tz
  const out: Taken = { actions: [], took: [], moved: 0, made: 0, deleted: 0, spared: 0 }
  const gone: { gid: string; id: Id }[] = []
  for (const g of look.have.values()) {
    if (look.took.get(g.id) === g.etag || g.of) continue
    const own = ownOf(g.id)
    const act = (what: 'moved' | 'made', ...actions: Action[]) => {
      out.actions.push(...actions)
      out.took.push(g.id)
      out[what]++
    }
    if (own?.kind === 'b') {
      const a = !g.gone && g.was && !g.rule && held(g) && g.end > now && timed(g.was, g) ? pinOf(s, own.id, g, now) : null
      if (a) act('moved', a)
      continue
    }
    const here = hereOf(s, g.id)
    if (g.gone) {
      // Changed here after that: it stays, and is written again.
      if (here && look.alive.has(g.id) && (look.noticed.get(g.id)?.at ?? 0) <= g.updated) gone.push({ gid: g.id, id: here.id })
      continue
    }
    if (here) {
      // It was made to come back there: here too, unless it is one of a series or holds time for a task.
      const kept = g.rule && !linkOf(here.id) ? s.calendar.events.find((e) => e.id === here.id && e.entryId === null) : null
      const comes = kept ? comesOf(g, tz) : null
      const p = g.rule && !comes ? {} : { ...changesOf(g, here, look.noticed), ...(comes ? { repeat: comes.repeat, ...(comes.until ? { until: comes.until } : {}), ...(comes.times ? { times: comes.times } : {}) } : {}) }
      if (any(p)) act('moved', { type: 'calendar/event-update', id: here.id, patch: p })
      continue
    }
    // Mayorly wrote it and it is here no more: it was deleted here. Whole days and what lasts longer than one stay there alone.
    if (own || g.was || !held(g)) continue
    const title = g.title || 'Event'
    if (!g.rule) {
      act('made', { type: 'calendar/event-put', event: { id: TAKEN + g.id, title, start: g.start, end: g.end, ...(g.note ? { note: g.note } : {}) } })
      continue
    }
    const id = TAKEN_SERIES + g.id
    const comes = comesOf(g, tz)
    if (!comes || s.calendar.events.some((e) => e.id === id)) continue
    const { times, ...often } = comes
    act('made', { type: 'calendar/event-put', event: { id, title, start: g.start, end: g.end, ...(g.note ? { note: g.note } : {}), ...often } }, ...(times ? [{ type: 'calendar/event-update', id, scope: 'all', patch: { times } } as const] : []))
    // Those of it that were changed or deleted by themselves meanwhile.
    for (const x of look.have.values()) {
      if (x.of !== g.id || x.from === null) continue
      const one = `${id}@${dayAt(x.from, comes.tz)}`
      if (x.gone) out.actions.push({ type: 'calendar/event-delete', id: one, scope: 'one' })
      else if (held(x)) out.actions.push({ type: 'calendar/event-update', id: one, scope: 'one', patch: { start: x.start, end: x.end, title: x.title || title, note: x.note } })
    }
  }
  if (gone.length > MANY_GONE) return { ...out, spared: gone.length }
  for (const x of gone) {
    out.actions.push({ type: 'calendar/event-delete', id: x.id, ...(linkOf(x.id) ? { scope: 'one' as const } : {}) })
    out.took.push(x.gid)
    out.deleted++
  }
  return out
}

/** A session put somewhere else is a pin there. The plan may have cut its task anew since, so the pin may be of another of its sessions. */
function pinOf(s: MayorlyState, blockId: Id, g: GEvent, now: Epoch): Action | null {
  const entryId = s.calendar.blocks.find((b) => b.id === blockId)?.entryId ?? blockId.replace(/#\d+$/, '')
  if (!s.entries.some((e) => e.id === entryId && e.doneAt === null)) return null
  // Taken already, by the computer that wrote before this one.
  if (s.calendar.events.some((e) => e.entryId === entryId && sec(e.start) === sec(g.start) && sec(e.end) === sec(g.end))) return null
  const [start, end] = [Math.max(g.start, now), g.end]
  const mine = s.calendar.blocks.filter((b) => b.entryId === entryId && b.end > now)
  const b = mine.find((x) => x.id === blockId) ?? mine.sort((x, y) => Math.abs(x.start - g.start) - Math.abs(y.start - g.start))[0]
  return b ? { type: 'calendar/pin', blockId: b.id, start, end } : { type: 'calendar/event-add', title: '', entryId, start, end }
}

// ---- What is left to write ----

export type OutOp =
  | { do: 'insert' | 'patch'; id: string; body: Record<string, unknown>; etag?: string; say: string }
  | { do: 'delete'; id: string; etag?: string }

/** What an event is like once it was written: the same words again, and it is left alone, however Google wrote them down. */
export type Written = Map<string, { say: string; etag: string }>

/** All that is to be done there for it to be the plan. Nothing where it is. What is over stays as it was. */
export function writeOut(s: MayorlyState, look: Pick<Look, 'have' | 'took'>, wrote: Written, now: Epoch): OutOp[] {
  const zone = realZone(s.settings.calendar.tz)
  const at = (t: number) => ({ date: null, dateTime: new Date(sec(t) * 1000).toISOString(), ...(zone ? { timeZone: zone } : {}) })
  const items = planOut(s, now)
  const wanted = new Set(items.map((x) => x.gid))
  const drop: OutOp[] = []
  for (const g of look.have.values()) {
    if (g.gone || g.of || wanted.has(g.id)) continue
    const own = ownOf(g.id)
    // One that came back and was taken stands here now, each time by itself.
    const taken = g.rule && !own && (look.took.get(g.id) === g.etag || s.calendar.events.some((e) => e.id === TAKEN_SERIES + g.id))
    const here = own?.kind === 'b' ? null : hereOf(s, g.id)
    // Past the plan's range: written there when it was within, so it goes along.
    if (here) items.push(...(here.end > now || g.end > now ? [here] : []))
    else if (taken || ((own || g.was || look.took.get(g.id) === g.etag) && (g.end > now || g.rule))) drop.push({ do: 'delete', id: g.id, etag: g.etag })
  }
  const put: OutOp[] = []
  for (const x of items) {
    const g = look.have.get(x.gid)
    // Made to come back there in a way nothing here can: it stays as they made it.
    if (g && !g.gone && g.rule) continue
    // A session on now begins at now here, a minute later each minute. There it began when it began.
    const on = x.kind === 'b' && g && !g.gone && g.was?.start === sec(g.start) && g.start < x.start && x.start <= now + 5 * MIN && g.end > x.start
    const is: Says = on ? { ...x, start: g.start } : x
    const say = sayOf(is)
    const mark = { extendedProperties: { private: { [MARK]: markOf(x.gid, is) } } }
    const all = { summary: is.title, description: is.note, start: at(is.start), end: at(is.end), ...mark }
    if (!g) {
      const [start, end] = [at(is.start), at(is.end)].map(({ date: _d, ...t }) => t)
      put.push({ do: 'insert', id: x.gid, body: { id: x.gid, ...all, start, end }, say })
    } else if (g.gone) put.push({ do: 'patch', id: x.gid, body: { status: 'confirmed', ...all }, say })
    else {
      const w = wrote.get(x.gid)
      if (w && w.say === say && w.etag === g.etag) continue
      const p = {
        ...(is.title !== g.title ? { summary: is.title } : {}), ...(is.note !== g.note ? { description: is.note } : {}),
        ...(g.whole || timed({ start: sec(g.start), end: sec(g.end) }, is) ? { start: at(is.start), end: at(is.end) } : {}),
      }
      // Nothing to change but what it says it was: or their next change would be held against the one before.
      if (any(p) || !g.was || say !== saidThen(g.was)) put.push({ do: 'patch', id: x.gid, etag: g.etag, body: { ...p, ...mark }, say })
    }
  }
  return [...drop, ...put]
}

/** Whether what somebody made there stands here now. */
export const isHere = (s: MayorlyState, gid: string): boolean => s.calendar.events.some((e) => e.id === TAKEN + gid || e.id === TAKEN_SERIES + gid)

/** Whether what Google answered to a write says what was written; where not, that is Google's own way of keeping it and nobody's change. */
export const keptAs = (g: GEvent, say: string): boolean => sayOf(g) === say

/** Which computer writes: the one that has the desk, and with the desk on a phone the one used last before. */
export function writerOf(s: MayorlyState): Id | null {
  const d = s.desk.device
  if (!d) return null
  return isPhone(d.id) ? wordsOf(s).filter((w) => !isPhone(w.by)).at(-1)?.by ?? null : d.id
}

// ---- Many at once ----

export interface Call { method: 'GET' | 'POST' | 'PATCH' | 'DELETE'; path: string; etag?: string; body?: unknown }
export interface Answer { status: number; body: unknown }
/** Google takes a thousand; fewer are over sooner, and what a limit cuts off is less. */
export const BATCH_MOST = 50

/** Calls as one request, which is what Google asks for (multipart/mixed, a whole request in each part). */
export function batchOf(calls: Call[], boundary: string): string {
  return `${calls.map((c, i) => [
    `--${boundary}`, 'Content-Type: application/http', `Content-ID: <${i + 1}>`, '',
    `${c.method} ${c.path} HTTP/1.1`, ...(c.etag ? [`If-Match: ${c.etag}`] : []), ...(c.body === undefined ? [] : ['Content-Type: application/json; charset=UTF-8']), '',
    c.body === undefined ? '' : JSON.stringify(c.body),
  ].join('\r\n')).join('\r\n')}\r\n--${boundary}--\r\n`
}

/** What came back for each of them, by the number it was sent under; null for one that has no answer. */
export function answersOf(type: string | null, text: string, n: number): (Answer | null)[] {
  const out: (Answer | null)[] = Array(n).fill(null)
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(type ?? '')
  if (!m) return out
  let at = 0
  for (const part of text.split(`--${m[1] ?? m[2]}`).slice(1)) {
    const status = /HTTP\/[\d.]+ (\d{3})/.exec(part)
    if (!status) continue
    const id = /^content-id:\s*<?(?:response-)?(\d+)>?\s*$/im.exec(part.slice(0, status.index))
    const i = id ? Number(id[1]) - 1 : at
    at = i + 1
    const inner = part.slice(status.index)
    const from = /\r?\n\r?\n/.exec(inner)
    let body: unknown = null
    try {
      body = from ? JSON.parse(inner.slice(from.index).trim() || 'null') : null
    } catch { /* A part cut short still says how it went. */ }
    if (i >= 0 && i < n) out[i] = { status: Number(status[1]), body }
  }
  return out
}
