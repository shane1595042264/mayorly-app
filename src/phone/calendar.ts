import {
  birthdaysOn, openFlow,
  type BirthdayIndex, type CalBlock, type Entry, type ExternalEvent, type MayorlyState,
} from '@core/index'
import { eventsIn, type EventOn } from '@core/calevents'
import { addDays, dateOf, DAY, DAY_MIN, format, type Worked } from '../shared/daylayout'

// The phone's calendar, the part with no screen: what a day holds, and how the page names days. One
// day at a time, in the calendar's own zone (settings.calendar.tz) as the desktop's week grid is, so a
// phone in another zone still shows the plan's days. What the two share is shared/daylayout.ts, handed
// on from here: the days of a week, where each thing sits on its day, a new event's times, what the
// plan could not do.

export {
  addDays, atMinutes, BLOCKED_HELP, blockedWords, bothAt, dateOf, DAY, DAY_MIN, dayTimeLabel, eventKind, eventProblem, firstWeekday, fromFields, hasWork, hourLabel, hoursOn, instantsAt, layoutDay, lengthLabel, MIN, minuteOn,
  newEventTimes, openingMinute, rangeLabel, runningOn, shortDate, SLOT_MIN, shownTwice, startEntry, timeLabel, toFields, troubles, wallMinutes, wallTimeLabel, weekDays, weekdayNames, weekdayShort, weekStart, whenLabel, workedDay, workedMs,
  WORK_TASKS, WORK_TASKS_HELP, zoneAt, type Placed, type Trouble, type Worked,
} from '../shared/daylayout'

// ------------------------------------------------------------------ how the page says them

/** Saturday, December 19. */
export function longDate(day: number, tz: string): string {
  return format(tz, { weekday: 'long', month: 'long', day: 'numeric' }).format(day + DAY / 2)
}

/** Sat, Dec 19: where something stands beside it. */
export function midDate(day: number, tz: string): string {
  return format(tz, { weekday: 'short', month: 'short', day: 'numeric' }).format(day + DAY / 2)
}

/** The weekday's first letter for the week strip: S M T W T F S, in the person's language. */
export function weekdayLetter(day: number, tz: string): string {
  return format(tz, { weekday: 'narrow' }).format(day + DAY / 2)
}

/** The month a day is in, as a calendar's title: December, or December 2027 outside this year. */
export function monthTitle(day: number, today: number, tz: string): string {
  const year = dateOf(day, tz).y !== dateOf(today, tz).y
  return format(tz, year ? { month: 'long', year: 'numeric' } : { month: 'long' }).format(day + DAY / 2)
}

/** A zone as people say it: America/New_York is New York. */
export function zoneName(tz: string): string {
  return (tz.split('/').pop() ?? tz).replace(/_/g, ' ')
}

/** Monday, in the person's language. */
export function weekdayName(day: number, tz: string): string {
  return format(tz, { weekday: 'long' }).format(day + DAY / 2)
}

/** December 21. */
export function monthDay(day: number, tz: string): string {
  return format(tz, { month: 'long', day: 'numeric' }).format(day + DAY / 2)
}

/** Minutes since midnight as a time field's value, HH:MM. */
export function hhmm(minutes: number): string {
  const m = Math.max(0, Math.min(DAY_MIN - 1, Math.round(minutes)))
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** A time field's value as minutes since midnight, or NaN. */
export function minutesOf(value: string): number {
  const t = /^(\d{1,2}):(\d{2})/.exec(value)
  if (!t) return NaN
  const [h, m] = [Number(t[1]), Number(t[2])]
  return h <= 23 && m <= 59 ? h * 60 + m : NaN
}

/** Today, Tomorrow or Yesterday; null for any other day. */
export function nearDay(day: number, today: number, tz: string): string | null {
  if (day === today) return 'Today'
  if (day === addDays(today, 1, tz)) return 'Tomorrow'
  if (day === addDays(today, -1, tz)) return 'Yesterday'
  return null
}

// ------------------------------------------------------------------ what a day holds

export type CalItem =
  /** A planned session, or a run of one entry's sessions back to back drawn as one (`parts`, in order; the block alone when it is one). */
  | { kind: 'block'; id: string; start: number; end: number; block: CalBlock; entry: Entry; parts: CalBlock[] }
  /** One of yours; of one that comes back, that of the day, by an id of its own (core/calevents.ts). */
  | { kind: 'event'; id: string; start: number; end: number; event: EventOn; entry: Entry | null }
  | { kind: 'outside'; id: string; start: number; end: number; outside: ExternalEvent }

/**
 * Everything timed on the day [day, next): the plan's blocks still ahead (a block already over is
 * one the replan has not caught up with yet), your events and the outside calendars' timed ones.
 * All-day outside events go on the day's head instead (allDayOn).
 */
export function itemsOn(s: MayorlyState, day: number, next: number, now: number): CalItem[] {
  const open = new Map(openFlow(s).map((e) => [e.id, e]))
  const out: CalItem[] = []
  // One entry's sessions back to back (a long one cut at the longest session) read as one thing,
  // with a line where each part ends; a tap opens the part under the finger.
  const shown = s.calendar.blocks.filter((b) => open.has(b.entryId) && b.end > now && b.end > day && b.start < next).sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1))
  const runs = new Map<string, CalBlock[]>()
  for (const b of shown) {
    const run = runs.get(b.entryId)
    if (run && run[run.length - 1].end === b.start) run.push(b)
    else {
      if (run) out.push(blockItem(run, open.get(run[0].entryId)!))
      runs.set(b.entryId, [b])
    }
  }
  for (const run of runs.values()) out.push(blockItem(run, open.get(run[0].entryId)!))
  for (const e of eventsIn(s, day, next)) {
    out.push({ kind: 'event', id: e.id, start: e.start, end: e.end, event: e, entry: e.entryId ? open.get(e.entryId) ?? null : null })
  }
  for (const x of s.calendar.external) {
    if (!x.allDay && x.end > day && x.start < next) out.push({ kind: 'outside', id: x.id, start: x.start, end: x.end, outside: x })
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : 1))
}

/** A run of one entry's sessions as one item: from the first's start to the last's end, late or guessed if any part is. */
function blockItem(parts: CalBlock[], entry: Entry): CalItem {
  const first = parts[0]
  const last = parts[parts.length - 1]
  const block: CalBlock = parts.length === 1 ? first : { ...first, end: last.end, late: parts.some((p) => p.late), assumed: parts.some((p) => p.assumed) }
  return { kind: 'block', id: first.id, start: first.start, end: last.end, block, entry, parts }
}

/** What a stretch that was worked is called, and what a tap on it opens: the task, cleared or in the trash all the same, else the ledger the time went to, else nothing. */
export function workedOn(s: MayorlyState, w: Worked): { title: string; opens: 'task' | 'ledger' | null } {
  const task = w.entryId ? s.entries.find((e) => e.id === w.entryId) ?? s.trash.find((e) => e.id === w.entryId) : undefined
  if (task) return { title: task.title, opens: 'task' }
  const ledger = s.ledgers.find((l) => l.id === w.ledgerId)
  return ledger ? { title: ledger.name, opens: 'ledger' } : { title: 'Focus with no task', opens: null }
}

/** The outside calendars' all-day events touching the day. */
export function allDayOn(s: MayorlyState, day: number, next: number): ExternalEvent[] {
  return s.calendar.external.filter((x) => x.allDay && x.end > day && x.start < next).sort((a, b) => a.start - b.start || (a.title < b.title ? -1 : 1))
}

/** Who has a birthday on the day, each person once, by the calendar's date of it. */
export function birthdaysFor(ix: BirthdayIndex, day: number, tz: string): string[] {
  const { y, m, d } = dateOf(day, tz)
  return birthdaysOn(ix, y, m, d)
}
