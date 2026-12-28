import type { Action, Entry, LeisureItem, MayorlyState } from '@core/index'
import { foldSearch, openFlow } from '@core/index'
import { startOfDayIn } from '../shared/windows'
import { addDays, atMinutes, dateOf, DAY_MIN, dayTimeLabel, longDate, nearDay, shortDate, timeLabel, wallMinutes, weekdayShort } from './calendar'

// A task on the phone, the part with no screen: what its row says it has, the days its sheet offers,
// what Tomorrow writes and what puts that back, and a pasted list as its lines. Days are the
// calendar's own (settings.calendar.tz), as everywhere else on the phone.

// ------------------------------------------------------------------ when it is due

/** A day with no time said is due as it ends, as the connector and voice write it (parseTime in shared/edits.ts). */
export const endOf = (day: number, tz: string): number => atMinutes(day, DAY_MIN - 1, tz)
const isDayAlone = (t: number, tz: string) => wallMinutes(t, tz) === DAY_MIN - 1

/** A day near today, inside a sentence: today, tomorrow, Fri, else Jan 12. */
export function dayWord(day: number, today: number, tz: string): string {
  if (day === today) return 'today'
  if (day === addDays(today, 1, tz)) return 'tomorrow'
  if (day === addDays(today, -1, tz)) return 'yesterday'
  // A weekday's name means the nearest one, either way: past six days it would be the wrong one.
  return day > addDays(today, -7, tz) && day < addDays(today, 7, tz) ? weekdayShort(day, tz) : shortDate(day, tz)
}

/** When a task is due, as a chip on its row: today, today 5:00 PM, Fri, late. `said` is the same for somebody who hears the row. */
export interface DueChip { text: string; said: string; late: boolean }
export function dueChip(due: number, now: number, tz: string): DueChip {
  const [day, today] = [startOfDayIn(due, tz), startOfDayIn(now, tz)]
  const text = `${dayWord(day, today, tz)}${day === today && !isDayAlone(due, tz) ? ` ${timeLabel(due, tz)}` : ''}`
  return due < now ? { text: 'late', said: `late, was due ${text}`, late: true } : { text, said: `due ${text}`, late: false }
}
/** When a task is due, for its sheet: Tomorrow, or Tue, Dec 29, 5:00 PM; the time only where it has one. */
export function dueLabel(due: number, now: number, tz: string): string {
  const day = startOfDayIn(due, tz)
  if (!isDayAlone(due, tz)) return dayTimeLabel(due, tz)
  return nearDay(day, startOfDayIn(now, tz), tz) ?? longDate(day, tz)
}

/** What a row shows of a task beside its title: its day, the day it waits for, its notes and how far its checklist is. */
export interface Has { due: DueChip | null; from: string | null; notes: boolean; steps: { done: number; of: number } | null }
export function hasOf(t: Pick<Entry, 'due' | 'notBefore' | 'notes' | 'subtasks'>, now: number, tz: string): Has {
  const steps = t.subtasks ?? []
  const first = isPutOff(t, now) ? startOfDayIn(t.notBefore!, tz) : null
  return {
    due: t.due != null ? dueChip(t.due, now, tz) : null,
    // Due on the very day it waits for, the day is said once.
    from: first !== null && (t.due == null || startOfDayIn(t.due, tz) !== first) ? `from ${dayWord(first, startOfDayIn(now, tz), tz)}` : null,
    notes: !!t.notes,
    steps: steps.length ? { done: steps.filter((x) => x.done).length, of: steps.length } : null,
  }
}

/** The Monday a week's work starts again on; never tomorrow, which has a button of its own. */
export function nextWeek(today: number, tz: string): number {
  const ahead = (8 - dateOf(today, tz).weekday) % 7 || 7
  return addDays(today, ahead === 1 ? 8 : ahead, tz)
}
/** The days a task's sheet offers with one tap. */
export function daysOffered(now: number, tz: string): { label: string; day: number }[] {
  const today = startOfDayIn(now, tz)
  return [{ label: 'Today', day: today }, { label: 'Tomorrow', day: addDays(today, 1, tz) }, { label: 'Next week', day: nextWeek(today, tz) }]
}

// ------------------------------------------------------------------ tomorrow

type Days = Partial<Pick<Entry, 'due' | 'notBefore'>>
export interface PutOff { patch: Days; back: Days; dueToo: boolean }
/**
 * Off until a day: the plan gives the task no time before that day begins. A due that comes before it goes
 * along, to the same time on that day: the account keeps no first day later than the due (planPatch in the
 * reducer), and a task put off until after it was due would be back today without a word.
 */
export function putOffTo(e: Pick<Entry, 'due' | 'notBefore'>, day: number, tz: string): PutOff {
  const dueToo = e.due != null && e.due <= day
  const minutes = dueToo ? wallMinutes(e.due!, tz) : 0
  return {
    patch: { notBefore: day, ...(dueToo ? { due: atMinutes(day, minutes || DAY_MIN - 1, tz) } : {}) },
    back: { notBefore: e.notBefore ?? null, ...(dueToo ? { due: e.due } : {}) },
    dueToo,
  }
}
export const tomorrowOf = (e: Pick<Entry, 'due' | 'notBefore'>, now: number, tz: string): PutOff => putOffTo(e, addDays(startOfDayIn(now, tz), 1, tz), tz)
/** Whether a task waits for a later day already. */
export const isPutOff = (e: Pick<Entry, 'notBefore'>, now: number): boolean => e.notBefore != null && e.notBefore > now

/**
 * What an idle desk offers to start: the first task of the flow, passing over those put off until a later
 * day, which would sit under Start all day; with nothing else left, the first one all the same.
 */
export function firstUp(s: MayorlyState, now: number): Entry | null {
  const flow = openFlow(s)
  return flow.find((e) => !isPutOff(e, now)) ?? flow[0] ?? null
}

// ------------------------------------------------------------------ a list

/**
 * What a line begins with in a list copied from somewhere else: a bullet or a number, then a box, ticked or
 * not. The same as the chores' (shared/chores.ts), whose own reader takes the days out of a line too: "call
 * the plumber on Monday" keeps its Monday here.
 */
const MARK = /^\s*(?:(?:[-*+\u2022\u25e6\u25aa\u2023\u2043\u2013\u2014]|\d{1,3}[.)])\s+)?(?:(?:\[[ xX]?\]|[\u2610\u2611\u2612\u25a1\u2705\u2713\u2714]\ufe0f?)\s+)?/
/** A line across the page, or a bullet with nothing after it. */
const RULE = /^[-*+_=\u2022\u2013\u2014\s]*$/

/** Pasted text as its lines, none twice, without what a list puts before each. */
export function listLines(text: string): string[] {
  const seen = new Set<string>()
  return text.split(/\r?\n/).map((l) => (RULE.test(l) ? '' : l.replace(MARK, '').replace(/\s+/g, ' ').trim())).filter((l) => l !== '' && !seen.has(l.toLowerCase()) && !!seen.add(l.toLowerCase()))
}
/** The same, without what is on the list already, in the flow or on the couch. */
export function newLines(s: MayorlyState, text: string): string[] {
  const has = new Set([...openFlow(s).map((e) => e.title), ...s.leisure.filter((x) => x.archivedAt === null).map((x) => x.title)].map(foldSearch))
  return listLines(text).filter((l) => !has.has(foldSearch(l)))
}
/** What `actions` put into the account, taken back: only what is still there and open. */
export function takenBack(was: MayorlyState, is: MayorlyState): Action[] {
  const fresh = <T extends { id: string }>(a: T[], b: T[]) => { const had = new Set(b.map((x) => x.id)); return a.filter((x) => !had.has(x.id)).map((x) => x.id) }
  return [
    ...fresh(is.entries, was.entries).map((id): Action => ({ type: 'entry/delete', id })),
    ...fresh(is.leisure, was.leisure).map((id): Action => ({ type: 'leisure/delete', id })),
    ...fresh(is.chores ?? [], was.chores ?? []).map((id): Action => ({ type: 'chore/remove', id })),
  ]
}

// ------------------------------------------------------------------ its place in the flow

/** Where a task stands in the flow, and what it comes after. */
export function placeOf(flow: Entry[], id: string): { index: number; of: number; words: string } | null {
  const index = flow.findIndex((e) => e.id === id)
  if (index < 0) return null
  return { index, of: flow.length, words: index === 0 ? `First of ${flow.length}` : `${index + 1} of ${flow.length}, after ${flow[index - 1].title}` }
}

/** A task of the flow or a thing on the couch, by its id; both have notes, a checklist and switch rules. */
export function taskById(s: MayorlyState, id: string): { kind: 'entry'; it: Entry } | { kind: 'couch'; it: LeisureItem } | null {
  const e = s.entries.find((x) => x.id === id)
  if (e) return { kind: 'entry', it: e }
  const x = s.leisure.find((y) => y.id === id)
  return x ? { kind: 'couch', it: x } : null
}
