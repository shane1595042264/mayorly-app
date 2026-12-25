import type { Chore, ChoreRepeat, Epoch, Id, MayorlyState } from './model'
import { threeWay } from './same'
import { timersOf } from './scope'
import { wallClock } from './zone'

/**
 * Chores (MAYOR-75): a plain list, and each rest asks for one of them. Which one is worked out from
 * the state and the moment the rest began and nothing else, so a notification the phone writes ahead
 * names the chore the app will ask for. A chore earns no coin, costs none and is never counted: one
 * left unanswered goes to the back of the line.
 *
 * Most are done once, and off the list. A routine (MAYOR-109) comes onto it on its day and stays until it
 * is done, then comes back on its next one; missed, it is there once, however many of its days went by.
 */

/** Chores on the list at most, those that come up later included. */
export const CHORES_CAP = 100
/** A chore's length at most. */
export const CHORE_TITLE_MAX = 120
/** A chore taken off the list, or done for good, is remembered this long, so a device that has not heard yet never puts it back. */
export const CHORE_FORGET_MS = 30 * 86_400_000
/** A chore's day begins at four in the morning: what is done at one is still the evening's. */
export const CHORE_DAY_STARTS_MS = 4 * 3_600_000

/** A chore as it is kept: one line, cut to its length, whole characters only. */
export const choreTitle = (text: unknown): string =>
  typeof text === 'string' ? [...text.replace(/\s+/g, ' ').trim()].slice(0, CHORE_TITLE_MAX).join('').trim() : ''

/** Done for good: it was one to do once. */
export const choreOver = (c: Chore): boolean => !c.repeat && c.doneAt !== null

/** The list as you see it, in the order it was written: what is on it now and what comes up later, none that is done for good. */
export const choresOf = (s: Pick<MayorlyState, 'chores'>): Chore[] => s.chores.filter((c) => c.removedAt === null && !choreOver(c))

/** A chore's id comes from its name, so one written on two devices before they meet is one chore. */
export const choreId = (title: string): Id => `chore:${title.toLowerCase()}`

/** The chore of this name on a list, capitals or not; `but` is one that may have it. */
export const choreNamed = (list: Chore[], title: string, but?: Id): Chore | undefined => list.find((c) => c.id !== but && c.title.toLowerCase() === title.toLowerCase())

// ---- Its day ----

const DAY = 86_400_000
/** A day as a number, for counting, and back. */
const dayNo = (day: string): number => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / DAY
const dayOf = (n: number): string => new Date(n * DAY).toISOString().slice(0, 10)
/** `2026-12-27` and a day there is, else null. */
export const cleanDay = (v: unknown): string | null => (typeof v === 'string' && /^2\d{3}-\d\d-\d\d$/.test(v) && !Number.isNaN(dayNo(v)) && dayOf(dayNo(v)) === v ? v : null)
export const addDays = (day: string, n: number): string => dayOf(dayNo(day) + n)
export const daysBetween = (from: string, to: string): number => dayNo(to) - dayNo(from)
/** 0 is Sunday; the first of January 1970 was a Thursday. */
export const weekdayOf = (day: string): number => (dayNo(day) + 4) % 7
const weekOf = (n: number): number => Math.floor((n + 4) / 7)

/** The chores' day a moment falls in, by the account's own clock, so every device and the server mean the same one. */
export function choreDay(at: Epoch, tz: string): string {
  const w = wallClock(at - CHORE_DAY_STARTS_MS, tz)
  return `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`
}
export const choreToday = (s: Pick<MayorlyState, 'settings'>, at: Epoch): string => choreDay(at, s.settings.calendar.tz)

const whole = (v: unknown, least: number, most: number, or: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(most, Math.max(least, Math.round(v))) : or)

/** A repeat as it is kept, whoever wrote it; null when it is none. */
export function cleanRepeat(raw: unknown): ChoreRepeat | null {
  const r = raw as { every?: unknown; n?: unknown; days?: unknown; day?: unknown; from?: unknown } | null | undefined
  if (!r || typeof r !== 'object') return null
  const from = cleanDay(r.from)
  if (r.every === 'day') return { every: 'day', n: whole(r.n, 1, 365, 1) }
  const n = whole(r.n, 1, r.every === 'month' ? 24 : 52, 1)
  const kept = n > 1 && from ? { from } : {}
  if (r.every === 'month') return { every: 'month', n, day: whole(r.day, 1, 31, 1), ...kept }
  if (r.every !== 'week') return null
  const days = [...new Set(Array.isArray(r.days) ? r.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : [])].sort()
  return days.length ? { every: 'week', n, days, ...kept } : null
}

/** The first of a routine's days after this one. */
export function choreNext(r: ChoreRepeat, after: string): string {
  const start = dayNo(after)
  if (r.every === 'day') return dayOf(start + r.n)
  const from = dayNo(r.from ?? after)
  if (r.every === 'week') {
    for (let d = start + 1; d <= start + 7 * (r.n + 1); d++) if (r.days.includes((d + 4) % 7) && (((weekOf(d) - weekOf(from)) % r.n) + r.n) % r.n === 0) return dayOf(d)
    return dayOf(start + 7 * r.n)
  }
  const month = (n: number) => { const d = new Date(n * DAY); return d.getUTCFullYear() * 12 + d.getUTCMonth() }
  for (let m = month(start); ; m++) {
    if ((((m - month(from)) % r.n) + r.n) % r.n !== 0) continue
    const last = new Date(Date.UTC(Math.floor(m / 12), (m % 12) + 1, 0)).getUTCDate()
    const d = Date.UTC(Math.floor(m / 12), m % 12, Math.min(r.day, last)) / DAY
    if (d > start) return dayOf(d)
  }
}

/** When a routine that was just written comes up first: today where today is one of its days, but not a second time on a day it was done. */
export function choreFirst(r: ChoreRepeat, today: string, done?: string | null): string {
  if (r.every === 'day') return done && addDays(done, r.n) > today ? addDays(done, r.n) : today
  const first = choreNext(r.n > 1 && !r.from ? { ...r, n: 1 } : r, addDays(today, -1))
  return first === today && done === today ? choreNext(r, today) : first
}

/** A repeat and the day it comes up, as a chore keeps them. `due`: the day somebody named, else the first there is. */
export function choreSet(raw: ChoreRepeat | null | undefined, due: string | null | undefined, today: string, done?: string | null): Pick<Chore, 'repeat' | 'due'> {
  const [r, day] = [cleanRepeat(raw), cleanDay(due)]
  if (!r) return { repeat: null, due: day && day > today ? day : null }
  const first = day ?? choreFirst(r, today, done)
  return { repeat: r.every !== 'day' && r.n > 1 && !r.from ? { ...r, from: first } : r, due: first }
}

/** On the list on this day: to do now, and what a rest may ask for. */
export const choreDue = (c: Chore, today: string): boolean => c.removedAt === null && !choreOver(c) && (!c.due || c.due <= today)

/** What is on the list now, in the order it was written. */
export const choresNow = (s: Pick<MayorlyState, 'chores' | 'settings'>, now: Epoch): Chore[] => ((today) => choresOf(s).filter((c) => choreDue(c, today)))(choreToday(s, now))
/** What comes up later, the soonest first. */
export const choresAhead = (s: Pick<MayorlyState, 'chores' | 'settings'>, now: Epoch): Chore[] =>
  ((today) => choresOf(s).filter((c) => !choreDue(c, today)).sort((a, b) => (a.due! < b.due! ? -1 : a.due! > b.due! ? 1 : 0)))(choreToday(s, now))
/** What was done today, the last one first. */
export const choresDone = (s: Pick<MayorlyState, 'chores' | 'settings'>, now: Epoch): Chore[] =>
  ((today) => s.chores.filter((c) => c.removedAt === null && c.doneAt !== null && choreToday(s, c.doneAt) === today).sort((a, b) => b.doneAt! - a.doneAt!))(choreToday(s, now))

/** The same chore, done at this moment: a routine's next day is the one after the day it was for, done early included. */
export function choreFinish(c: Chore, at: Epoch, tz: string): Chore {
  const today = choreDay(at, tz)
  // Said twice on one day, it was done once.
  if (c.repeat && c.doneAt !== null && c.due && c.due > today && choreDay(c.doneAt, tz) === today) return { ...c, doneAt: at }
  const before = { doneAt: c.doneAt, due: c.due ?? null }
  if (!c.repeat) return { ...c, doneAt: at, before }
  return { ...c, doneAt: at, before, due: choreNext(c.repeat, c.repeat.every !== 'day' && c.due && c.due > today ? c.due : today) }
}

/**
 * A chore of another copy's. One an app from before routines wrote lost its repeat and its day there: what this copy knows
 * of them stands, and what was done over there, or taken back, moves its day as it would have here. Of one nobody knows more of,
 * an old list had what was done come back the next day.
 */
export function withRoutine(theirs: Chore, mine: Chore | undefined, tz: string): Chore {
  if (theirs.repeat !== undefined) return theirs
  if (mine?.repeat === undefined) return { ...theirs, repeat: theirs.doneAt === null ? null : { every: 'day', n: 1 }, due: null }
  const both = { ...theirs, repeat: mine.repeat, due: mine.due ?? null, before: mine.before ?? null }
  if (theirs.doneAt === mine.doneAt) return both
  if (theirs.doneAt === null) return { ...both, due: mine.before?.due ?? both.due, before: null }
  return theirs.doneAt > (mine.doneAt ?? 0) ? choreFinish({ ...both, doneAt: mine.doneAt }, theirs.doneAt, tz) : both
}

/** A number from the rest and the chore: the shuffle is the same wherever it is worked out. */
function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  // The last characters of two ids that differ only there still land far apart.
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  return (h ^ (h >>> 13)) >>> 0
}

/** What a rest that began at `at` can ask for, the first one first: in turn (the one asked longest ago), or shuffled. */
function line(s: MayorlyState, at: Epoch): Chore[] {
  const list = choresNow(s, at)
  if (timersOf(s).chores.pick !== 'random') return list.map((c, i) => ({ c, i })).sort((a, b) => (a.c.askedAt ?? 0) - (b.c.askedAt ?? 0) || a.i - b.i).map((x) => x.c)
  return list.map((c) => ({ c, h: hash(`${at}:${c.id}`) })).sort((a, b) => a.h - b.h || (a.c.id < b.c.id ? -1 : 1)).map((x) => x.c)
}

/** The chore a rest that begins at `at` asks for; null when you are to choose one; undefined when there is nothing to ask. */
export function choreFor(s: MayorlyState, at: Epoch): Chore | null | undefined {
  if (!timersOf(s).chores.on) return undefined
  const l = line(s, at)
  if (l.length === 0) return undefined
  if (timersOf(s).chores.pick === 'choose') return null
  // Shuffled, never the one the last rest asked for while there is another.
  const last = timersOf(s).chores.pick === 'random' ? Math.max(...choresOf(s).map((c) => c.askedAt ?? 0)) : 0
  return (last > 0 && l.find((c) => c.askedAt !== last)) || l[0]
}

export interface AskedChore {
  /** When the rest asked. */
  at: Epoch
  /** The chore asked for; null when you are to choose one of `others`. */
  chore: Chore | null
  /** You did it, in this rest. */
  done: boolean
  /** The others this rest can ask for instead, first the one Another brings. */
  others: Chore[]
}

/** What the rest on the desk is asking for, for every screen: null outside a rest, once it was put off or taken off the list, and with the asking turned off on the device whose rest it is. */
export function askedChore(s: MayorlyState): AskedChore | null {
  const b = s.desk.block
  if (!timersOf(s).chores.on || s.desk.status === 'idle' || b?.kind !== 'rest' || !b.chore) return null
  const { id, at } = b.chore
  // One done for good a moment ago still shows, with Undo.
  const chore = id === null ? null : s.chores.find((c) => c.id === id && c.removedAt === null) ?? null
  if (id !== null && !chore) return null
  const l = line(s, at)
  // Shuffled, the line goes round from where it is, so Another brings every one of them once.
  const here = timersOf(s).chores.pick === 'random' ? l.findIndex((c) => c.id === id) + 1 : 0
  const others = [...l.slice(here), ...l.slice(0, here)].filter((c) => c.id !== id)
  if (!chore && others.length === 0) return null
  return { at, chore, done: !!chore && chore.doneAt !== null && (chore.doneAt >= at || choreOver(chore)), others }
}

/** How long a chore you did stays on the screen, with Undo. */
export const CHORE_DONE_MS = 4000

/** Whether a screen shows what the rest asks for: until you answer, and a moment longer once it is done. */
export function choreShows(s: MayorlyState, now: Epoch): boolean {
  const a = askedChore(s)
  return !!a && (!a.done || now - (a.chore!.doneAt ?? 0) < CHORE_DONE_MS)
}

/**
 * One chore from two devices' copies: what each changed since `was`, the copy both had, the later change
 * where they disagree, and the last time it was asked for anywhere. Without `was`, the later change whole.
 */
export function mergeChore(mine: Chore, theirs: Chore, was?: Chore): Chore {
  const [first, later] = mine.seq > theirs.seq ? [theirs, mine] : [mine, theirs]
  const both = was ? { ...threeWay(was, first, later), seq: later.seq } : later
  const askedAt = Math.max(mine.askedAt ?? 0, theirs.askedAt ?? 0) || null
  return askedAt === both.askedAt ? both : { ...both, askedAt }
}

const epoch = (v: unknown): Epoch | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** A list from a save or a sync, whatever wrote it. */
export function cleanChores(raw: unknown): Chore[] {
  const seen = new Set<Id>()
  return (Array.isArray(raw) ? raw : []).flatMap((x: Partial<Chore> | null): Chore[] => {
    const title = choreTitle(x?.title)
    if (!x || typeof x.id !== 'string' || !x.id || seen.has(x.id) || !title) return []
    seen.add(x.id)
    const known = x.repeat === undefined ? {} : { repeat: cleanRepeat(x.repeat), due: cleanDay(x.due), before: x.before ? { doneAt: epoch(x.before.doneAt), due: cleanDay(x.before.due) } : null }
    return [{ id: x.id, title, ...known, createdAt: epoch(x.createdAt) ?? 0, seq: epoch(x.seq) ?? 0, askedAt: epoch(x.askedAt), doneAt: epoch(x.doneAt), removedAt: epoch(x.removedAt) }]
  })
}
