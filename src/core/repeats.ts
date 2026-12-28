import { addDays, choreNext, choreSet, cleanRepeat, daysBetween } from './chores'
import { choreLine, repeatText } from './chorewords'
import type { ChoreRepeat, Entry, Epoch, Id, MayorlyState } from './model'
import { dayAt, epochOf, timeOf } from './when'
import { wallClock } from './zone'

// A task that comes back. Unlike a chore it is a task like any other: in a ledger, on the desk, with its tomatoes, its
// notes and its checklist. Cleared, it is done for good, with what it earned, and the next one takes its place, put off
// until its day. Nothing piles up: one missed stays the one to do, and once its next day has come it is for that one.

type Days = Pick<Entry, 'due' | 'notBefore' | 'remindAt' | 'ringMin'>
type Series = Days & Pick<Entry, 'repeat'>

/** The first one of a series: what its id is without the day. */
const rootOf = (id: Id): Id => /^again:(.+):\d{4}-\d\d-\d\d$/.exec(id)?.[1] ?? id
/** One name for all the tasks of a series, whichever of them this is. */
export const seriesOfTask = rootOf
/** The next one's id: the same on every device that clears it. */
export const againId = (id: Id, day: string): Id => `again:${rootOf(id)}:${day}`

/** The day a task is for: its due's, else the one it begins on. */
const dayOf = (e: Pick<Entry, 'due' | 'notBefore'>, tz: string): string | null => (e.due ? dayAt(e.due, tz) : e.notBefore ? dayAt(e.notBefore, tz) : null)

/** `t` so many days on, at its time of the day. */
const along = (t: Epoch, days: number, tz: string): Epoch => epochOf({ day: addDays(dayAt(t, tz), days), min: wallClock(t, tz).minutes }, tz)

/** The same task on another day: due at the same time, begun as long before it, and ringing at its own time, however often this one was put off. */
export function onDay(e: Days, day: string, today: string, tz: string): { due: Epoch; notBefore: Epoch; remindAt: Epoch | null } {
  const was = dayOf(e, tz) ?? today
  const days = daysBetween(was, day)
  const due = e.due ? along(e.due, days, tz) : epochOf({ day, min: null }, tz)
  const starts = e.notBefore ? along(e.notBefore, days, tz) : epochOf({ day, min: null }, tz, 'start')
  const rings = e.remindAt ? epochOf({ day: addDays(day, Math.max(-60, Math.min(0, daysBetween(was, dayAt(e.remindAt, tz))))), min: e.ringMin ?? wallClock(e.remindAt, tz).minutes }, tz) : null
  return { due, notBefore: Math.min(starts, due), remindAt: rings }
}

/** The days of the one after this: the first after today, or after its own day where that is still to come. */
export function nextDays(e: Series, now: Epoch, tz: string): ({ day: string } & ReturnType<typeof onDay>) | null {
  const repeat = cleanRepeat(e.repeat)
  if (!repeat) return null
  const [today, was] = [dayAt(now, tz), dayOf(e, tz)]
  const day = choreNext(repeat, was && was > today ? was : today)
  return { day, ...onDay(e, day, today, tz) }
}

/** The day it is for by then: its own, or the latest of its days that has come since, for one that was missed. */
export function dayBy(e: Series, day: string, tz: string): string | null {
  const [repeat, was] = [cleanRepeat(e.repeat), dayOf(e, tz)]
  if (!repeat || !was || was >= day) return was
  // Years on, the days between are of no interest: every pattern comes round within two of its months.
  let at = daysBetween(was, day) > 1500 ? addDays(day, -800) : was
  for (let next = choreNext(repeat, at); next <= day; next = choreNext(repeat, at)) at = next
  return at
}

/** Those that were missed, on the day they are for now. The same list where there is none. */
export function movedOn(entries: Entry[], now: Epoch, tz: string): Entry[] {
  if (!entries.some((e) => e.repeat && e.doneAt === null)) return entries
  const today = dayAt(now, tz)
  let any = false
  const to = entries.map((e) => {
    if (!e.repeat || e.doneAt !== null) return e
    const [was, day] = [dayOf(e, tz), dayBy(e, today, tz)]
    if (!day || day === was) return e
    any = true
    const at = onDay(e, day, today, tz)
    return { ...e, due: at.due, notBefore: at.notBefore, ...(at.remindAt ? { remindAt: at.remindAt } : {}) }
  })
  return any ? to : entries
}

/** Every time it is due and rings from its own day on, up to `to`: what a phone sets ahead, since nothing runs there to do it later. */
export function comings(e: Series, to: Epoch, tz: string): { due: Epoch | null; remindAt: Epoch | null }[] {
  const out = [{ due: e.due ?? null, remindAt: e.remindAt ?? null }]
  const [repeat, was] = [cleanRepeat(e.repeat), dayOf(e, tz)]
  if (!repeat || !was) return out
  const end = dayAt(to, tz)
  for (let day = choreNext(repeat, was), i = 0; day <= end && i < 60; day = choreNext(repeat, day), i++) out.push(onDay(e, day, was, tz))
  return out
}

/** The one after this, as it goes onto the list the moment this one is cleared. */
export function nextRound(e: Entry, now: Epoch, tz: string): Entry | null {
  const at = nextDays(e, now, tz)
  if (!at) return null
  const next: Entry = {
    id: againId(e.id, at.day), title: e.title, ledgerId: e.ledgerId, estimateMin: e.estimateMin, order: e.order, createdAt: now, doneAt: null, tomatoes: 0,
    repeat: e.repeat, due: at.due, notBefore: at.notBefore,
  }
  if (at.remindAt) next.remindAt = at.remindAt
  // Its steps are all to do again. They keep their ids: two devices that clear it make one list of them.
  if (e.subtasks?.length) next.subtasks = e.subtasks.map((t) => ({ ...t, done: false }))
  for (const k of ['notes', 'files', 'splittable', 'minChunkMin', 'maxChunkMin', 'offCalendar', 'cues', 'watch', 'alarm', 'place', 'level', 'sectionId'] as const) if (e[k] !== undefined) (next as unknown as Record<string, unknown>)[k] = structuredClone(e[k])
  return next
}

/** The one this left behind as it was cleared, as long as nobody has touched it: it goes when this one is opened again. */
export const untouchedNext = (s: Pick<MayorlyState, 'entries' | 'segments' | 'desk'>, e: Entry): Entry | undefined => {
  if (!e.repeat || e.doneAt === null) return undefined
  const root = rootOf(e.id)
  return s.entries.find((x) => x.id !== e.id && x.doneAt === null && x.createdAt === e.doneAt && rootOf(x.id) === root && s.desk.block?.entryId !== x.id && !s.segments.some((g) => g.entryId === x.id))
}

/**
 * Two devices that each cleared one of a series before they heard of the other each left the next: the later one stands,
 * since what the earlier was for has been done. One somebody has worked on stays.
 */
export function oneEach(entries: Entry[], worked: (id: Id) => boolean): Entry[] {
  const last = new Map<Id, Entry>()
  for (const e of entries) {
    if (!e.repeat || e.doneAt !== null || !e.id.startsWith('again:')) continue
    const root = rootOf(e.id)
    // One series, so the ids differ by their day alone.
    if (e.id > (last.get(root)?.id ?? '')) last.set(root, e)
  }
  const gone = new Set(entries.filter((e) => e.repeat && e.doneAt === null && e.id.startsWith('again:') && last.get(rootOf(e.id)) !== e && !worked(e.id)).map((e) => e.id))
  return gone.size ? entries.filter((e) => !gone.has(e.id)) : entries
}

/** The first of its days from this one on, with where every other week and the like count from. */
export function firstFrom(raw: ChoreRepeat, day: string): { repeat: ChoreRepeat; day: string } {
  const { from: _from, ...r } = raw as ChoreRepeat & { from?: string }
  const { repeat, due } = choreSet(r as ChoreRepeat, null, day)
  return { repeat: repeat ?? raw, day: due ?? day }
}

/**
 * How often a task comes, set by hand. With no day of its own yet it gets the first one, today where that is one, and one
 * that came on other days until now goes to the first of the new ones. `own`: a day somebody gave it, which stays.
 */
export function repeatSet(e: Series, raw: ChoreRepeat | null | undefined, now: Epoch, tz: string, own = false): { repeat: ChoreRepeat | null; due?: Epoch; notBefore?: Epoch | null; remindAt?: Epoch } {
  const repeat = cleanRepeat(raw)
  if (!repeat) return { repeat: null }
  const today = dayAt(now, tz)
  const was = dayOf(e, tz)
  const had = cleanRepeat(e.repeat)
  const same = had && repeatText(had) === repeatText(repeat)
  if (was && same) return { repeat: had }
  // Every other week and the like count from its own day.
  if (was && (own || !had)) return { repeat: choreSet(repeat, was, today).repeat ?? null }
  const first = firstFrom(repeat, today)
  if (!was) return { repeat: first.repeat, due: epochOf({ day: first.day, min: null }, tz), ...(first.day > today ? { notBefore: epochOf({ day: first.day, min: null }, tz, 'start') } : {}) }
  const at = onDay(e, first.day, today, tz)
  return { repeat: first.repeat, due: at.due, notBefore: at.notBefore, ...(at.remindAt ? { remindAt: at.remindAt } : {}) }
}

/** A time of the day in the words of how often: "every Friday at 5pm", "9am every weekday". */
const TIME = /(?:^|[\s,])((?:at|@) ?\d{1,2}(?:[:.]\d{2})?(?: ?[ap]\.?m?\.?)?(?: ?o'?clock)?|\d{1,2}(?:[:.]\d{2})? ?[ap]\.?m\.?|\d{1,2}:\d{2}|(?:at )?(?:noon|midnight))(?=$|[\s,])/i
const OFTEN = /\b(?:every|each|daily|weekly|bi-?weekly|fortnightly|monthly|quarterly|yearly|annually|nightly|once a (?:day|week|month|year))\b|\bon (?:(?:sun|mon|tues|wednes|thurs|fri|satur)days|week ?days|week ?ends)\b|\u6bcf/i
/** The part of the day it is said for, which only a reminder goes by: a task is not late by an evening. */
const PART: Record<string, number> = { afternoon: 14 * 60, evening: 18 * 60, night: 20 * 60, nightly: 20 * 60 }

/** A line that says how often: what is left of it, and the first of its days. Null for one that does not. */
export interface RepeatLine { title: string; repeat: ChoreRepeat; due: Epoch; notBefore?: Epoch; day: string; said: string; /** Its time of the day, in minutes. */ min: number | null; /** "every evening". */ part: number | null }
export function repeatLine(text: string, now: Epoch, tz: string): RepeatLine | null {
  const all = text.replace(/\s+/g, ' ').trim()
  // A name, by its capitals: Every Day Carry.
  if (!OFTEN.test(all) || /^(?:Every|Each) Day \p{Lu}/u.test(all)) return null
  const today = dayAt(now, tz)
  const m = TIME.exec(all)
  const at = m && timeOf(m[1].toLowerCase())
  const read = (line: string) => ((x) => (x.when?.repeat && x.title ? { title: x.title, repeat: x.when.repeat } : null))(choreLine(line, today))
  // With its time taken out first, where that leaves how often: "every Friday at 5pm".
  const without = at ? read(`${all.slice(0, m.index)} ${all.slice(m.index + m[0].length)}`.replace(/\s+/g, ' ').trim()) : null
  const x = without ?? read(all)
  if (!x) return null
  const min = without && at ? (at.loose && at.min < 7 * 60 ? at.min + 12 * 60 : at.min) : null
  const clock = wallClock(now, tz).minutes
  // Its time gone by today already, it begins with the next.
  const from = firstFrom(x.repeat, today)
  const { repeat, day } = from.day === today && min !== null && min <= clock ? firstFrom(x.repeat, addDays(today, 1)) : from
  // "every evening": a day alone, since a word like that is no time to be late by.
  const part = /\b(?:every|each) (afternoon|evening|night)\b|\b(nightly)\b/i.exec(all)
  // As it was typed: a chore's line gets a capital of its own.
  const title = x.title.length && all.toLowerCase().includes(x.title.toLowerCase()) ? all.slice(all.toLowerCase().indexOf(x.title.toLowerCase())).slice(0, x.title.length) : x.title
  return {
    title, repeat, day, due: epochOf({ day, min }, tz), ...(day > today ? { notBefore: epochOf({ day, min: null }, tz, 'start') } : {}), min,
    part: part ? PART[(part[1] ?? part[2]).toLowerCase()] : null, said: 'every',
  }
}

/** How often, typed into a box of its own: "every friday at 5", "weekdays", "every 3 days", "once". Undefined where it cannot be read. */
export function oftenOf(text: string, now: Epoch, tz: string): { repeat: ChoreRepeat | null; due?: Epoch; notBefore?: Epoch | null } | undefined {
  const t = text.replace(/\s+/g, ' ').trim().toLowerCase().replace(/^(?:repeats?|comes back) /, '')
  if (!t || /^(?:once|one[ -]time|just once|never|no|none|off|stop|not again)$/.test(t)) return { repeat: null }
  const x = [t, `every ${t}`, `on ${t}`].map((w) => repeatLine(`x ${w}`, now, tz)).find((r) => r?.title === 'x')
  return x ? { repeat: x.repeat, ...(x.min !== null ? { due: x.due, notBefore: x.notBefore ?? null } : {}) } : undefined
}
/** "every other Sunday", in the middle of a sentence; '' for one that comes once. */
export const oftenSaid = (r: ChoreRepeat | null | undefined): string => (r ? ((t) => t[0].toLowerCase() + t.slice(1))(repeatText(r)) : '')
/** Another word for a day that cannot be read, for whoever wrote it. */
export const OFTEN_HOW = 'every friday, weekdays, every 3 days, every 2 weeks on mon, monthly on the 1st, or once'
