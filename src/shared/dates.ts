import { cut, dayAt, FEEDS_CAP, quietReaders, READER_RESTAMP_MS, readersOf, zonedEpoch, type Action, type CalFeed, type Epoch, type ExternalEvent, type FeedReader, type Id, type MayorlyState } from '../core/index'
import { ownOf } from './gcalout'

// The calendars a Mac and an iPhone have themselves, read as outside calendars (pure): what their readers say
// (main/dates.swift, DatesPlugin.swift), which calendars are read without being asked for, and what a reading comes to in
// the account. When it is read, and when the system is asked, is datesread.ts.
//
// A calendar read here is a feed like Google's (main/calendar/feeds.ts), with the devices that read it written on it
// (core/feeds.ts). One person's Mac and iPhone mostly have the same iCloud, and the same Google account besides, which may
// be signed in to here as well. So each reading first looks whether what it read is there already.

const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
/** What an address or a sign-in keeps is written by a device only once nobody else has for this long: every computer that could is off. */
export const STALE_MS = 2 * HOUR
/** What is there already is said to have been read again this often, and otherwise nothing is written. */
export const STAMP_MS = 6 * HOUR
/** As many events as the account keeps of one calendar. */
const EVENTS_MOST = 500

// ---- What the readers say ----

/** `writeOnly`: Mayorly may add events and see none, which macOS 14 and iOS 17 offer. */
export type DatesAccess = 'notDetermined' | 'restricted' | 'denied' | 'authorized' | 'writeOnly' | 'unknown'
const ACCESS: readonly DatesAccess[] = ['notDetermined', 'restricted', 'denied', 'authorized', 'writeOnly', 'unknown']

export interface OwnCal {
  /** The id the device has for it. */
  key: string
  name: string
  /** The account it is in, as the device calls it: iCloud, Work, On My Mac. It stays on the device. */
  account: string
  color: string | null
  /** Read without being ticked: one they write in themselves. */
  first: boolean
}
export interface OwnEvent {
  cal: string
  uid: string
  title: string
  start: Epoch
  end: Epoch
  allDay: boolean
  free: boolean
}
export interface DatesReading {
  access: DatesAccess
  cals?: OwnCal[]
  events?: OwnEvent[]
  error?: string
}

type Obj = Record<string, unknown>
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x)
const word = (x: unknown): string => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim() : '')
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

/** What Mayorly calls its own calendars, in Google (gcal.ts) and as an address (server/src/feed.ts): what stands in one is here already. */
const OURS = /^mayorly$/i

function calOf(x: unknown): OwnCal | null {
  if (!isObj(x) || !word(x.id)) return null
  const name = cut(word(x.title), 60) || 'Calendar'
  if (OURS.test(name)) return null
  return {
    key: cut(word(x.id), 200), name, account: cut(word(x.account), 60), color: typeof x.color === 'string' && /^#[0-9a-f]{6}$/i.test(x.color) ? x.color.toLowerCase() : null,
    // Birthdays, holidays, what they subscribed to and what somebody else shares with them to look at wait for a tick, as in Google.
    first: x.writable === true && x.subscribed !== true && x.kind !== 'birthday' && x.kind !== 'subscription',
  }
}

/** The id a calendar's server has for an event, however it was read: Google's own ids are the same without the mail address behind them, and one of a series has its day there. */
export function plainUid(uid: string): string {
  // "/RID=" is what macOS puts behind an occurrence that was changed by itself (from memory).
  return uid.trim().replace(/\/RID=.*$/i, '').replace(/@google\.com$/i, '').replace(/(?:_R?\d{8}(?:T\d{6}Z?)?)+$/i, '').toLowerCase()
}

/** One event, or null for what is none here: cancelled, one they said no to, or no time at all. `tz` is the calendar's zone, whose midnights an all-day one goes by. */
function eventOf(x: unknown, i: number, tz: string): OwnEvent | null {
  if (!isObj(x) || !word(x.cal) || x.canceled === true || x.declined === true) return null
  const days = [x.from, x.to].map((d) => /^(\d{4})-(\d{2})-(\d{2})$/.exec(word(d))?.slice(1).map(Number))
  const allDay = x.allDay === true && !!days[0] && !!days[1]
  const [[y, m, d] = [], [y2, m2, d2] = []] = days
  const start = allDay ? zonedEpoch(tz, y, m, d, 0) : num(x.start) ? Math.round(x.start) : NaN
  const end = allDay ? zonedEpoch(tz, y2, m2, d2 + 1, 0) : num(x.end) ? Math.round(x.end) : NaN
  if (!(end > start)) return null
  return { cal: cut(word(x.cal), 200), uid: cut(plainUid(word(x.uid)), 200) || `none${i}`, title: cut(word(x.title), 120) || 'Busy', start, end, allDay, free: x.free === true }
}

/** What a reader said, or null when that is no answer. */
export function datesReading(x: unknown, tz: string): DatesReading | null {
  if (!isObj(x) || typeof x.status !== 'string' || !ACCESS.includes(x.status as DatesAccess)) return null
  return {
    access: x.status as DatesAccess,
    ...(Array.isArray(x.calendars) ? { cals: x.calendars.flatMap((c) => calOf(c) ?? []).sort((a, b) => Number(b.first) - Number(a.first) || a.account.localeCompare(b.account) || a.name.localeCompare(b.name)) } : {}),
    ...(Array.isArray(x.events) ? { events: x.events.flatMap((e, i) => eventOf(e, i, tz) ?? []) } : {}),
    ...(typeof x.error === 'string' ? { error: x.error.slice(0, 200) } : {}),
  }
}

/** How far a reading goes: as every outside calendar's (Feeds.span). */
export const spanOf = (s: MayorlyState, now: Epoch): { lo: Epoch; hi: Epoch } => ({ lo: now - DAY, hi: now + (s.settings.calendar.horizonDays + 7) * DAY })

// ---- What this device keeps ----

/** The person's choice on this device, and what became of it. In a file of this device's own, never in the account. */
export interface Kept {
  /** Whether this device's calendars are read at all. */
  on: boolean
  /** When the system was asked. */
  askedAt: number | null
  /** What was ticked or unticked by hand; the others are as `first` says. */
  ticks: Record<string, boolean>
  /** The calendars that had a feed when they were last read: one whose feed is gone since was taken off on another device. */
  held: string[]
}
export const FRESH: Kept = { on: true, askedAt: null, ticks: {}, held: [] }

export function keptOf(x: unknown): Kept {
  if (!isObj(x)) return FRESH
  return {
    on: x.on !== false, askedAt: num(x.askedAt) ? x.askedAt : null,
    ticks: isObj(x.ticks) ? Object.fromEntries(Object.entries(x.ticks).filter((e): e is [string, boolean] => typeof e[1] === 'boolean')) : {},
    held: Array.isArray(x.held) ? x.held.filter((k): k is string => typeof k === 'string') : [],
  }
}

export const isTicked = (c: Pick<OwnCal, 'key' | 'first'>, kept: Kept): boolean => kept.on && (kept.ticks[c.key] ?? c.first)

// ---- One calendar read in two ways ----

/** What an event is known again by, on another device and out of another program: its id and when it is, or its name and when. */
function marks(e: { uid: string; title: string; start: Epoch; end: Epoch; allDay: boolean }, tz: string, titles: boolean): [string, string] {
  // An all-day one begins at midnight where it was read, which is the same day half a day later wherever this is.
  const when = e.allDay ? dayAt(e.start + DAY / 2, tz) : String(Math.round(e.start / MIN))
  return [`${e.uid}|${when}`, `${titles ? e.title.toLowerCase() : ''}|${when}|${Math.round((e.end - e.start) / MIN)}`]
}
/** The id its server has for an event in the account, out of the id it has here. */
const uidIn = (x: ExternalEvent): string => plainUid(x.id.slice(x.feedId.length + 1).replace(/:-?\d+$/, ''))

/** A feed as a reading goes through them, changed as it decides. */
interface Feed {
  id: Id
  names: string[]
  own: boolean
  titles: boolean
  by: Record<Id, FeedReader>
  createdAt: Epoch
  at: Epoch | null
  error: string | null
  events: ExternalEvent[]
}

/** How many events two readings of one stretch of time have, the fuller of them, and how many both do. */
function overlap(f: Feed, its: OwnEvent[], s: MayorlyState, now: Epoch): { both: number; most: number; least: number } {
  const tz = s.settings.calendar.tz
  // As far as the older of the two looked ahead.
  const until = (f.at === null ? now : Math.min(f.at, now)) + (s.settings.calendar.horizonDays + 7) * DAY
  const seen = <T extends { start: Epoch }>(xs: T[]) => xs.filter((x) => x.start >= now && x.start < until)
  const there = seen(f.events).map((x) => marks({ ...x, uid: uidIn(x) }, tz, f.titles))
  const here = seen(its).map((x) => marks(x, tz, f.titles))
  const known = [0, 1].map((i) => new Set(there.map((m) => m[i])))
  const again = [0, 1].map((i) => new Set(here.map((m) => m[i])))
  const both = Math.min(here.filter((m) => known[0].has(m[0]) || known[1].has(m[1])).length, there.filter((m) => again[0].has(m[0]) || again[1].has(m[1])).length)
  return { both, most: Math.max(there.length, here.length), least: Math.min(there.length, here.length) }
}

const isMail = (x: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)

/**
 * Whether a feed is this very calendar. The account's own calendar in Google is called by its mail address wherever it is
 * read, and an id two devices have in common is one calendar. Else it is by what is on it: one of the same name with half
 * of its events in common, or, whatever it is called, one with nearly all of them, and three at the least.
 */
function isSame(f: Feed, c: OwnCal, its: OwnEvent[], s: MayorlyState, now: Epoch): boolean {
  const { both, most, least } = overlap(f, its, s, now)
  if (!both && least >= 2) return false
  const named = f.names.includes(c.name.toLowerCase())
  if ((named && isMail(c.name)) || Object.values(f.by).some((r) => r.cals.includes(c.key))) return true
  return named ? both >= 1 && both * 2 >= most : both >= 3 && both * 5 >= most * 4
}

/** Which of two feeds of one calendar stays: one with an address or a sign-in, else the older one, so that every device decides the same. */
const before = (a: Feed, b: Feed): number => Number(a.own) - Number(b.own) || a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)

// ---- What a reading comes to ----

export interface Steps {
  actions: Action[]
  kept: Kept
  /** The feed each calendar is read into. */
  of: Record<string, Id>
  /** One that is ticked and has something on it found no room. */
  full: boolean
}

/**
 * What this device does in the account with what it read: `cals` are all it has, `events` those of the ticked ones. With
 * nothing ticked, or `kept.on` off, it takes back what it alone gave. `known`: the ids and addresses this computer knows
 * the other feeds by (Feeds.known). `newId` makes the id of a new feed.
 */
export function stepsOf(s: MayorlyState, me: { id: Id; name: string }, kept: Kept, cals: OwnCal[], events: OwnEvent[], now: Epoch, newId: () => Id, known: Record<Id, string> = {}): Steps {
  const actions: Action[] = []
  const feeds: Feed[] = s.calendar.feeds.map((f) => ({
    id: f.id, names: [f.label, known[f.id] ?? ''].map((n) => n.toLowerCase()).filter(Boolean), own: !!f.own, titles: f.titles, by: Object.fromEntries(readersOf(f)), createdAt: f.createdAt, at: f.lastFetchedAt, error: f.error,
    events: s.calendar.external.filter((x) => x.feedId === f.id),
  }))
  const mine = (f: Feed, key: string) => !!f.by[me.id]?.cals.includes(key)
  /** Later than anything this device said of itself there, also after its clock went back. */
  const stamp = (f: Feed) => Math.max(now, (f.by[me.id]?.at ?? 0) + 1, (s.calendar.feeds.find((x) => x.id === f.id)?.by?.[me.id]?.at ?? 0) + 1)

  // What Mayorly itself put into a calendar, that of the plan or any other, is here already.
  const taken = new Set(s.calendar.events.flatMap((e) => /^go[or]:(.+)$/.exec(e.id)?.[1] ?? []).map(plainUid))
  const theirs = events.filter((e) => !/@mayorly$/.test(e.uid) && !ownOf(e.uid) && !taken.has(e.uid))

  // One whose feed is gone was taken off somewhere else, and stays off here until it is ticked again.
  const off = kept.held.filter((key) => !feeds.some((f) => mine(f, key)))
  const ticks = off.length ? { ...kept.ticks, ...Object.fromEntries(off.map((key) => [key, false])) } : kept.ticks
  const chosen = { ...kept, ticks }

  const of = new Map<string, Feed>()
  let full = false
  /** One feed gives way to another of the same calendar, and whoever read it reads that one. */
  const fold = (f: Feed, into: Feed) => {
    into.by = { ...f.by, ...into.by, ...(f.by[me.id] && into.by[me.id] ? { [me.id]: { ...into.by[me.id], cals: [...new Set([...into.by[me.id].cals, ...f.by[me.id].cals])] } } : {}) }
    // Titles kept out of the account stay out of it.
    const hide = into.titles && !f.titles
    if (hide) into.titles = false
    actions.push({ type: 'calendar/feed-update', id: into.id, patch: { by: into.by, ...(hide ? { titles: false } : {}) } }, { type: 'calendar/feed-remove', id: f.id })
    feeds.splice(feeds.indexOf(f), 1)
    for (const [key, x] of of) if (x === f) of.set(key, into)
  }
  // Those read already go first, or a new one of the same name could take their place.
  const wanted = cals.filter((c) => isTicked(c, chosen)).sort((a, b) => Number(feeds.some((f) => mine(f, b.key))) - Number(feeds.some((f) => mine(f, a.key))))
  for (const c of wanted) {
    const its = theirs.filter((e) => e.cal === c.key)
    let f = feeds.find((x) => mine(x, c.key))
    // Others give it too, and what they read has nothing in common with this any more: it was two calendars all along.
    if (f && (!f.own || Object.keys(f.by).length > 1)) {
      const { both, least } = overlap(f, its, s, now)
      if (!both && least >= 2) f = undefined
    }
    // All that are this calendar come together in one, those another device made before it had heard of this one too.
    const twins = feeds.filter((x) => x !== f && isSame(x, c, its, s, now)).sort(before)
    const best: Feed | undefined = f && (!f.own || !twins.length || before(f, twins[0]) < 0) ? f : twins[0]
    for (const x of [f, ...twins]) if (x && x !== best && x.own) fold(x, best)
    f = best
    if (!f && its.length) {
      if (feeds.length >= FEEDS_CAP) full = true
      else {
        f = { id: newId(), names: [c.name.toLowerCase()], own: true, titles: true, by: { [me.id]: { at: now, from: me.name, cals: [c.key] } }, createdAt: now, at: null, error: null, events: [] }
        feeds.push(f)
        actions.push({ type: 'calendar/feed-add', id: f.id, label: c.name, titles: true, by: f.by, ...(c.color ? { color: c.color } : {}) })
      }
    }
    if (f) of.set(c.key, f)
  }

  for (const f of [...feeds]) {
    const keys = [...of].filter(([, x]) => x === f).map(([key]) => key).sort()
    const had = f.by[me.id]
    // What this device says of itself, when that is news or a week old.
    if ((keys.length || had) && (keys.join('\n') !== (had?.cals ?? []).join('\n') || had?.from !== me.name || now - had.at >= READER_RESTAMP_MS)) actions.push({ type: 'calendar/feed-update', id: f.id, patch: { by: { [me.id]: { at: stamp(f), from: me.name, cals: keys } } } })
    const quiet = quietReaders({ by: f.by }, me.id, now)
    if (quiet) actions.push({ type: 'calendar/feed-update', id: f.id, patch: { by: quiet } })
    if (!keys.length || (!f.own && f.at !== null && now - f.at < STALE_MS)) continue
    const next = eventsFor(f, theirs.filter((e) => keys.includes(e.cal)), s, now)
    if (f.at === null || f.error || now - f.at >= STAMP_MS || !sameEvents(next, f.events, now)) actions.push({ type: 'calendar/external', feedId: f.id, events: next, fetchedAt: now, error: null })
  }
  return { actions, kept: { ...chosen, held: [...of.keys()].sort() }, of: Object.fromEntries([...of].map(([key, f]) => [key, f.id])), full }
}

/** What was read as the feed keeps it. An event that is there already keeps its id, which is what a reminder of it goes by. */
function eventsFor(f: Feed, its: OwnEvent[], s: MayorlyState, now: Epoch): ExternalEvent[] {
  const tz = s.settings.calendar.tz
  const { lo, hi } = spanOf(s, now)
  const there = new Map<string, Id>()
  for (const x of f.events) for (const m of marks({ ...x, uid: uidIn(x) }, tz, f.titles)) if (!there.has(m)) there.set(m, x.id)
  const out = new Map<Id, ExternalEvent>()
  const had = new Set<string>()
  for (const e of [...its].sort((a, b) => a.start - b.start || (a.uid < b.uid ? -1 : 1))) {
    if (e.end <= lo || e.start >= hi) continue
    const [uid, name] = marks(e, tz, f.titles)
    // In two calendars of this device that are one.
    if (had.has(uid)) continue
    had.add(uid)
    const was = there.get(uid) ?? there.get(name)
    const id = was && !out.has(was) ? was : `${f.id}:${e.uid}:${e.start}`
    if (!out.has(id)) out.set(id, { id, feedId: f.id, title: f.titles ? e.title : 'Busy', start: e.start, end: e.end, allDay: e.allDay, free: e.free })
  }
  return [...out.values()].slice(0, EVENTS_MOST)
}

/** Whether a reading says what is there, but for what was over a day ago, which the account drops by itself. */
function sameEvents(a: ExternalEvent[], b: ExternalEvent[], now: Epoch): boolean {
  const said = (xs: ExternalEvent[]) => xs.filter((x) => x.end > now - DAY).map((x) => [x.id, x.title, x.start, x.end, x.allDay, x.free].join('|')).sort().join('\n')
  return said(a) === said(b)
}

// ---- In words ----

/** The other devices that give a calendar, for whoever looks at it here. */
export const alsoFrom = (f: Pick<CalFeed, 'by'>, self: Id | null): string[] => [...new Set(readersOf(f).filter(([id]) => id !== self).map(([, r]) => r.from ?? 'another device'))]
