import type { CalendarSettings, HoursWindow } from './model'
import { normalize, subtract } from './schedule'

// The hours nothing is planned in, a job's as a rule (`calendar.work`). Until 2026-12-31 only the tasks of the job were
// planned in them; whoever is at work wants nothing planned there at all. And whoever has a job rarely says that they
// have time in the evening: with the 9 to 5 the calendar comes with, the job's hours left no room on any weekday.

/** Less room than this on a day, and its own hours go on into the evening. */
const ROOM_MIN = 60
const EVENING = 22 * 60
const LATE = 23 * 60

/** A day's own hours beside its blocked ones. Where next to nothing is left of them they reach to ten at night, or to eleven after a late job. A day with none stays off. */
export function roomBeside(yours: HoursWindow[], blocked: HoursWindow[]): HoursWindow[] {
  const last = yours.at(-1)
  if (!last || !blocked.length) return yours
  const left = subtract(normalize(yours), normalize(blocked)).reduce((n, w) => n + w.end - w.start, 0)
  if (left >= ROOM_MIN) return yours
  const over = Math.max(...blocked.map((w) => w.end))
  const end = Math.max(last.end, over > EVENING - 2 * ROOM_MIN ? LATE : EVENING)
  return end === last.end ? yours : [...yours.slice(0, -1), { start: last.start, end }]
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Hours were blocked just now: the days they are new on get their room beside them, unless your own hours were set along with them. */
export function blockedNow(was: CalendarSettings, next: CalendarSettings): CalendarSettings {
  if (same(was.work.hours, next.work.hours)) return next
  const hours = next.hours.map((yours, d) => (same(was.work.hours[d], next.work.hours[d]) || !same(was.hours[d], yours) ? yours : roomBeside(yours, next.work.hours[d] ?? [])))
  return same(hours, next.hours) ? next : { ...next, hours }
}

/** A calendar from before the hours of a job were blocked: they are from now on, and each day has room beside them. */
export function blockedFrom(c: CalendarSettings): CalendarSettings {
  if (c.work?.tasks) return c
  const work = { ...c.work, tasks: 'around' as const }
  return Array.isArray(c.hours) && Array.isArray(work.hours) ? { ...c, work, hours: c.hours.map((yours, d) => roomBeside(yours ?? [], work.hours[d] ?? [])) } : { ...c, work }
}
