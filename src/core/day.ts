import { startOfDayIn } from './zone'
import { eventsIn } from './calevents'
import { addDays } from './chores'
import { byLevel } from './levels'
import { dayAt, epochOf } from './when'
import { openFlow } from './planner'
import type { Entry, Epoch, Interval, MayorlyState } from './model'

// A day of tasks: which are today's, which come up and when, and which have no day at all. One rule for the deck, the
// phone, the planner and the flow run for today alone. Pure: the moment and the zone come in.

/** Where an open task stands: its due has passed; it is for today; it was for a day before and is still open; it is for a day to come; no day was ever said. */
export type DayPlace = 'late' | 'today' | 'earlier' | 'coming' | 'none'

/** Today, by the calendar's clock: from its first moment up to tomorrow's. */
export function dayEdges(now: Epoch, tz: string): Interval {
  const start = startOfDayIn(now, tz)
  // Thirty hours on is tomorrow whatever the clocks did in the night.
  return { start, end: startOfDayIn(start + 30 * 3_600_000, tz) }
}

type Dated = Pick<Entry, 'due' | 'notBefore' | 'rush'>
export function dayPlace(e: Dated, now: Epoch, today: Interval): DayPlace {
  const from = e.notBefore ?? null
  // Put off is put off, whatever it was due by.
  if (from !== null && from >= today.end) return 'coming'
  if (e.due && e.due < now) return 'late'
  if (e.rush || (e.due && e.due < today.end) || (from !== null && from >= today.start)) return 'today'
  if (from !== null) return 'earlier'
  return e.due ? 'coming' : 'none'
}
/** Late ones and those left from a day before are today's as well: until they are done, or put off. */
export const isTodays = (e: Dated, now: Epoch, today: Interval): boolean => ['late', 'today', 'earlier'].includes(dayPlace(e, now, today))

/** The day a task that comes up is for: the one it may begin on, else its due's. */
export const dayOfTask = (e: Dated, now: Epoch, tz: string): string => dayAt(e.notBefore && e.notBefore > now ? e.notBefore : e.due ?? now, tz)

/** The last moment of the day a task is for, for the planner: today for one left from before. Null where nobody said a day, or its deadline comes first. */
export function dayMeant(e: Dated, now: Epoch, tz: string): Epoch | null {
  if (!e.notBefore) return null
  const end = epochOf({ day: dayAt(Math.max(e.notBefore, now), tz), min: null }, tz)
  return e.due && e.due <= end ? null : end
}

export interface Today {
  late: Entry[]
  /** For today, and those left from days before, in the flow's order. */
  today: Entry[]
  /** Nobody said a day for these, but the calendar has them on today, by when. */
  planned: { e: Entry; start: Epoch }[]
}
export function todayOf(s: MayorlyState, now: Epoch): Today {
  const edges = dayEdges(now, s.settings.calendar.tz)
  const out: Today = { late: [], today: [], planned: [] }
  const next = new Map<string, Epoch>()
  for (const b of s.calendar.blocks) if (b.end > now && b.start < edges.end && !b.pulled && !next.has(b.entryId)) next.set(b.entryId, b.start)
  for (const e of openFlow(s)) {
    const at = dayPlace(e, now, edges)
    if (at === 'late') out.late.push(e)
    else if (at === 'today' || at === 'earlier') out.today.push(e)
    else if (next.has(e.id)) out.planned.push({ e, start: next.get(e.id)! })
  }
  // What has been due for longest first.
  out.late.sort((a, b) => a.due! - b.due! || a.order - b.order)
  out.planned.sort((a, b) => a.start - b.start || a.e.order - b.e.order)
  return out
}

/** What comes up, a day at a time, the nearest first. */
export function comingDays(s: MayorlyState, now: Epoch): { day: string; tasks: Entry[] }[] {
  const tz = s.settings.calendar.tz
  const edges = dayEdges(now, tz)
  const days = new Map<string, Entry[]>()
  for (const e of openFlow(s)) {
    if (dayPlace(e, now, edges) !== 'coming') continue
    const day = dayOfTask(e, now, tz)
    days.set(day, [...(days.get(day) ?? []), e])
  }
  return [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, tasks]) => ({ day, tasks }))
}

/** Your events and the ones of outside calendars that are still to come today or are on now; all day ones first. */
export function agendaOf(s: MayorlyState, now: Epoch): { id: string; title: string; start: Epoch; end: Epoch; allDay: boolean }[] {
  const { start, end } = dayEdges(now, s.settings.calendar.tz)
  const yours = eventsIn(s, now, end).filter((x) => x.entryId === null).map((x) => ({ id: x.id, title: x.title, start: x.start, end: x.end, allDay: false }))
  const theirs = s.calendar.external.filter((x) => x.end > (x.allDay ? start : now) && x.start < end).map((x) => ({ id: x.id, title: x.title, start: x.start, end: x.end, allDay: !!x.allDay }))
  const seen = new Set<string>()
  return [...yours, ...theirs]
    .filter((x) => { const k = `${x.title}|${x.start}|${x.end}`; return !seen.has(k) && !!seen.add(k) })
    .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start || (a.title < b.title ? -1 : 1))
}

/** How many of a day's tasks somebody is asked about at most as they plan it: a minute's work. */
export const PLAN_MOST = 20
/**
 * What to look at to plan the day: what is late, what is for today already, what is due in the next three days, and then
 * the top of the flow, the tray first since nobody has looked at those yet. Of those that nothing else tells apart, what
 * matters more comes first; the flow and the day's own list stay in the order they are in.
 */
export function toPlan(s: MayorlyState, now: Epoch): Entry[] {
  const tz = s.settings.calendar.tz
  const day = todayOf(s, now)
  const byDue = (a: Entry, b: Entry) => a.due! - b.due! || byLevel(a, b) || a.order - b.order
  const [late, today] = [[...day.late].sort(byDue), [...day.today].sort(byLevel)]
  const soon = epochOf({ day: addDays(dayAt(now, tz), 3), min: null }, tz)
  const had = new Set([...late, ...today].map((e) => e.id))
  const rest = openFlow(s).filter((e) => !had.has(e.id) && !(e.notBefore && e.notBefore > now))
  const due = rest.filter((e) => e.due && e.due <= soon).sort(byDue)
  const free = rest.filter((e) => !e.due).sort(byLevel)
  const first = [...late, ...today, ...due]
  const more = [...free.filter((e) => e.ledgerId === null), ...free.filter((e) => e.ledgerId !== null)]
  return [...first, ...more.slice(0, Math.max(0, PLAN_MOST - first.length))].slice(0, 60)
}
/** What is left of today, to be put off or left as the day is closed. */
export const toClose = (s: MayorlyState, now: Epoch): Entry[] => { const t = todayOf(s, now); return [...t.late, ...t.today] }
