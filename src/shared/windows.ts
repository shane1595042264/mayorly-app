import type { CalendarSettings, HoursWindow, Interval, WorkMark } from '../core/model'
import { startOfDayIn, wallClock, zonedEpoch } from '../core/zone'
import { usHolidayOn } from './holidays'

export { startOfDayIn, wallClock, zonedEpoch }

// Work hours as absolute intervals, expanded in the calendar's own zone with Intl, so two
// machines in different places agree on the same windows. Outside core on purpose: core knows
// epochs, and of wall clocks only which day it is (core/zone.ts), for the chores.

const DAY = 86_400_000

/** The windows from the day of `from` through `days` days, absolute, sorted; the planner clips them to its horizon. */
export function windowsFor(cal: CalendarSettings, from: number, days: number): Interval[] {
  const out: Interval[] = []
  let day = startOfDayIn(from, cal.tz)
  for (let i = 0; i < days + 1; i++) {
    const w = wallClock(day + DAY / 2, cal.tz)
    for (const h of cal.hours[w.weekday] ?? []) {
      const start = zonedEpoch(cal.tz, w.y, w.m, w.d, h.start)
      const end = zonedEpoch(cal.tz, w.y, w.m, w.d, h.end)
      if (end > start) out.push({ start, end })
    }
    day = startOfDayIn(day + DAY + DAY / 2, cal.tz)
  }
  return out.sort((a, b) => a.start - b.start)
}

/** Where the plan ends: the end of the last of `horizonDays` days, today the first. */
export function horizonEndFor(cal: CalendarSettings, now: number): number {
  const days = Math.max(1, Math.round(cal.horizonDays) || 1)
  let day = startOfDayIn(now, cal.tz)
  for (let i = 0; i < days; i++) day = startOfDayIn(day + DAY + DAY / 2, cal.tz)
  return day
}

export function machineZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

const pad2 = (n: number) => String(n).padStart(2, '0')

/** YYYY-MM-DD of the day `t` falls in, in the zone. */
export function dayKey(t: number, tz: string): string {
  const w = wallClock(t, tz)
  return `${w.y}-${pad2(w.m)}-${pad2(w.d)}`
}

/** The hours of a day that has none in the week and is worked all the same: those of the last day before it that has some, as a Saturday goes by its Friday. */
const usualHours = (week: HoursWindow[][], weekday: number): HoursWindow[] => {
  for (let i = 1; i < 7; i++) {
    const day = week[(weekday + 7 - i) % 7] ?? []
    if (day.length) return day
  }
  return []
}

/**
 * Your job on one day: the work schedule's hours for its weekday, none on a US federal
 * holiday (when that is on) or a day you marked off; a day you put on works, holiday or
 * not, and one that has no hours in the week takes the usual ones. `day` is any instant inside it.
 */
export function workOn(cal: CalendarSettings, marks: WorkMark[] | undefined, day: number): { hours: HoursWindow[]; scheduled: boolean; holiday: string | null; off: boolean } {
  const w = wallClock(day, cal.tz)
  const own = cal.work?.hours[w.weekday] ?? []
  const key = `${w.y}-${pad2(w.m)}-${pad2(w.d)}`
  const holiday = own.length && cal.work?.usHolidays ? usHolidayOn(key) : null
  const mark = marks?.find((m) => m.day === key)
  const off = mark ? mark.off : holiday !== null
  const hours = own.length || !mark || off ? own : usualHours(cal.work?.hours ?? [], w.weekday)
  return { hours: off ? [] : hours, scheduled: hours.length > 0, holiday, off }
}

/**
 * What a day is marked as (`off`) to be again what it is by itself: a holiday stays off, a day with hours in the week
 * has them, one with none has none. With no hours in the week at all it is on, for the day there are some.
 */
export const byItself = (cal: CalendarSettings, day: number): boolean => cal.work.hours.some((d) => d.length > 0) && !workOn(cal, undefined, day).hours.length

/** Work time from the day of `from` through `days` days, absolute, sorted. */
export function workWindowsFor(cal: CalendarSettings, marks: WorkMark[] | undefined, from: number, days: number): Interval[] {
  const out: Interval[] = []
  if (!cal.work?.hours.some((d) => d.length > 0)) return out
  let day = startOfDayIn(from, cal.tz)
  for (let i = 0; i < days + 1; i++) {
    const w = wallClock(day + DAY / 2, cal.tz)
    for (const h of workOn(cal, marks, day + DAY / 2).hours) {
      const start = zonedEpoch(cal.tz, w.y, w.m, w.d, h.start)
      const end = zonedEpoch(cal.tz, w.y, w.m, w.d, h.end)
      if (end > start) out.push({ start, end })
    }
    day = startOfDayIn(day + DAY + DAY / 2, cal.tz)
  }
  return out.sort((a, b) => a.start - b.start)
}

/**
 * Whether a daily recipe runs on the day `t` falls in. workdays: the work schedule's days with
 * work (holidays and days off already out), or Monday to Friday without a schedule; weekdays:
 * Monday to Friday. Either skips US federal holidays unless the recipe keeps them.
 */
export function recipeRunsOn(cal: CalendarSettings, marks: WorkMark[] | undefined, when: { days: 'workdays' | 'weekdays' | 'everyday'; holidays: boolean }, t: number): boolean {
  if (when.days === 'everyday') return true
  const w = wallClock(t, cal.tz)
  const holiday = usHolidayOn(`${w.y}-${pad2(w.m)}-${pad2(w.d)}`) !== null
  if (holiday && !when.holidays) return false
  if (when.days === 'workdays' && cal.work?.hours.some((d) => d.length > 0)) return workOn(cal, marks, t).hours.length > 0 || (holiday && when.holidays && (cal.work.hours[w.weekday] ?? []).length > 0)
  return w.weekday >= 1 && w.weekday <= 5
}

/** The replan every platform asks for: your hours, work time and where the plan ends, expanded in the calendar's zone. */
export function replanAction(s: { settings: { calendar: CalendarSettings }; calendar: { workMarks?: WorkMark[] } }, now: number): { type: 'schedule/replan'; windows: Interval[]; work: Interval[]; horizonEnd: number } {
  const cal = s.settings.calendar
  return {
    type: 'schedule/replan',
    windows: windowsFor(cal, now, cal.horizonDays + 1),
    work: workWindowsFor(cal, s.calendar.workMarks, now, cal.horizonDays + 1),
    horizonEnd: horizonEndFor(cal, now),
  }
}
