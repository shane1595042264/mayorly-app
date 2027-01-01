import type { CalendarSettings, HoursWindow } from './model'
import { normalize, subtract } from './schedule'
import { sameValue as same } from './same'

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

/** Kept extensions from a save. Bad or unknown days cannot change a day's hours later. */
export function cleanHoursBeforeBlocked(value: unknown): CalendarSettings['hoursBeforeBlocked'] {
  if (value === undefined) return undefined
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const windows = (v: unknown): v is HoursWindow[] => Array.isArray(v) && v.length <= 48 && v.every((w) => w && Number.isInteger(w.start) && Number.isInteger(w.end) && w.start >= 0 && w.end <= 1440 && w.end > w.start)
  return Object.fromEntries(Object.entries(value).flatMap(([d, v]) =>
    /^[0-6]$/.test(d) && v && windows(v.before) && windows(v.after)
      ? [[d, { before: normalize(v.before), after: normalize(v.after) }]] : []))
}

/** Changed hours are the person's. Otherwise an automatic extension follows its blocks and goes with them. */
export function blockedNow(was: CalendarSettings, next: CalendarSettings): CalendarSettings {
  const saved = next.hoursBeforeBlocked ?? was.hoursBeforeBlocked
  const kept = { ...saved }
  const hours = next.hours.map((yours, d) => {
    const had = was.hoursBeforeBlocked?.[d] ?? saved?.[d]
    if (!same(was.hours[d], yours) || (had && !same(had.after, yours))) {
      // Undo can bring back both the extension and its original hours in the same patch.
      const brought = next.hoursBeforeBlocked?.[d]
      if (!brought || same(brought, was.hoursBeforeBlocked?.[d]) || !same(brought.after, yours)) delete kept[d]
      return yours
    }
    if (same(was.work.hours[d], next.work.hours[d])) return yours
    const before = had?.before ?? yours
    const after = roomBeside(before, next.work.hours[d] ?? [])
    if (same(before, after)) delete kept[d]
    else kept[d] = { before, after }
    return after
  })
  const history = next.hoursBeforeBlocked !== undefined || Object.keys(saved ?? {}).length || Object.keys(kept).length ? kept : undefined
  return same(hours, next.hours) && same(history, next.hoursBeforeBlocked) ? next : { ...next, hours, ...(history === undefined ? {} : { hoursBeforeBlocked: history }) }
}

/** An older device knows the displayed hours but not why they were lengthened. */
export function blockedBack(was: CalendarSettings, next: CalendarSettings): CalendarSettings {
  return next.hoursBeforeBlocked === undefined && was.hoursBeforeBlocked !== undefined
    ? blockedNow(was, { ...next, hoursBeforeBlocked: was.hoursBeforeBlocked }) : next
}

/** A calendar from before the hours of a job were blocked: keep every day before making room beside them. */
export function blockedFrom(c: CalendarSettings): CalendarSettings {
  if (c.hoursBeforeBlocked !== undefined) c = { ...c, hoursBeforeBlocked: cleanHoursBeforeBlocked(c.hoursBeforeBlocked) }
  if (c.work?.tasks) return c
  const next = { ...c, work: { ...c.work, tasks: 'around' as const } }
  return Array.isArray(c.hours) && Array.isArray(next.work.hours)
    ? blockedNow({ ...c, work: { ...next.work, hours: Array.from({ length: 7 }, () => []) } }, next) : next
}
