import {
  birthdaysOn, onDeskId, openFlow, span, switchToAction,
  type Action, type BirthdayIndex, type CalBlock, type CalEvent, type Entry, type ExternalEvent, type HoursWindow, type Id, type MayorlyState, type Overflow,
} from '@core/index'
import { startOfDayIn, wallClock, workOn, zonedEpoch } from '../shared/windows'

// The phone's calendar, the part with no screen: the days a week holds, what a day holds and where
// each thing sits on it, the times a new event starts from, and what Start now sends. One day at a
// time, in the calendar's own zone (settings.calendar.tz) as the desktop's week grid is, so a phone
// in another zone still shows the plan's days. An item sits by the wall clock of its zone, on the
// line its time is written on, the days the clocks change included.

export const MIN = 60_000
export const DAY = 86_400_000
/** Minutes in a day's column: the timeline always shows the whole day. */
export const DAY_MIN = 24 * 60
/** A tap on an empty part of the day starts a new event on this grid. */
export const SLOT_MIN = 15

// ------------------------------------------------------------------ days

/** The midnight starting the day `n` days after (or before) `day`, in the zone; whole days, clock changes or not. */
export function addDays(day: number, n: number, tz: string): number {
  return startOfDayIn(day + n * DAY + DAY / 2, tz)
}

/** The Sunday that starts the week `day` falls in, as the desktop's week starts. */
export function weekStart(day: number, tz: string): number {
  return addDays(day, -wallClock(day + DAY / 2, tz).weekday, tz)
}

/** The seven midnights of the week starting at `sunday`. */
export function weekDays(sunday: number, tz: string): number[] {
  const out = [sunday]
  for (let i = 1; i < 7; i++) out.push(addDays(out[i - 1], 1, tz))
  return out
}

/** A day's date in the zone: year, month 1 to 12, day of the month, weekday 0 for Sunday. */
export function dateOf(day: number, tz: string): { y: number; m: number; d: number; weekday: number } {
  const { y, m, d, weekday } = wallClock(day + DAY / 2, tz)
  return { y, m, d, weekday }
}

/** The instant a wall time of this day stands for: `minutes` since its midnight, in the zone. */
export function atMinutes(day: number, minutes: number, tz: string): number {
  const { y, m, d } = dateOf(day, tz)
  return zonedEpoch(tz, y, m, d, minutes)
}

// One formatter per zone and pattern: Intl builds them slowly, and a day's timeline asks for many.
const formats = new Map<string, Intl.DateTimeFormat>()
function format(tz: string, opts: Intl.DateTimeFormatOptions, locale: string | undefined = undefined): Intl.DateTimeFormat {
  const key = `${locale ?? ''}|${tz}|${JSON.stringify(opts)}`
  let f = formats.get(key)
  if (!f) {
    try {
      f = new Intl.DateTimeFormat(locale, { ...opts, timeZone: tz || undefined })
    } catch {
      // A zone this device does not know: its own, as windows.ts falls back.
      f = new Intl.DateTimeFormat(locale, opts)
    }
    formats.set(key, f)
  }
  return f
}

/** Minutes since midnight on the zone's wall clock. */
export function wallMinutes(t: number, tz: string): number {
  let h = 0
  let m = 0
  for (const p of format(tz, { hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }, 'en-US').formatToParts(t)) {
    if (p.type === 'hour') h = Number(p.value) % 24
    else if (p.type === 'minute') m = Number(p.value)
  }
  return h * 60 + m
}

/** 9:30 AM, as the person's locale writes a time, in the zone. */
export function timeLabel(t: number, tz: string): string {
  return format(tz, { hour: 'numeric', minute: '2-digit' }).format(t)
}

/** 9:30 to 10:15 AM, in the zone; an item that runs into another day says so. */
export function rangeLabel(start: number, end: number, tz: string): string {
  const sameDay = startOfDayIn(start, tz) === startOfDayIn(end - 1, tz)
  if (!sameDay) return `${dayTimeLabel(start, tz)} to ${dayTimeLabel(end, tz)}`
  return `${timeLabel(start, tz)} to ${timeLabel(end, tz)}`
}

/** When a thing is, for its sheet: Mon, Dec 21, 9:30 to 10:15 AM, or both days when it runs into another. */
export function whenLabel(start: number, end: number, tz: string): string {
  const sameDay = startOfDayIn(start, tz) === startOfDayIn(end - 1, tz)
  return `${dayTimeLabel(start, tz)} to ${sameDay ? timeLabel(end, tz) : dayTimeLabel(end, tz)}`
}

/** Mon, Dec 21, 9:30 AM, in the zone. */
export function dayTimeLabel(t: number, tz: string): string {
  return format(tz, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(t)
}

/**
 * An hour's line in the gutter, 9 AM or 09 as the locale writes it: the wall clock's hour itself, so
 * the hour the clocks skip still has its line and its name.
 */
export function hourLabel(hour: number): string {
  return format('UTC', { hour: 'numeric' }).format(Date.UTC(2001, 0, 1, hour))
}

/** Saturday, December 19. */
export function longDate(day: number, tz: string): string {
  return format(tz, { weekday: 'long', month: 'long', day: 'numeric' }).format(day + DAY / 2)
}

/** Dec 26. */
export function shortDate(day: number, tz: string): string {
  return format(tz, { month: 'short', day: 'numeric' }).format(day + DAY / 2)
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

/** The weekdays' short names, Sunday first as the hours are kept: Sun, Mon, in the person's language. */
export function weekdayNames(): string[] {
  // 7 January 2001 was a Sunday.
  return Array.from({ length: 7 }, (_, i) => format('UTC', { weekday: 'short' }).format(Date.UTC(2001, 0, 7 + i, 12)))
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
  | { kind: 'block'; id: string; start: number; end: number; block: CalBlock; entry: Entry }
  | { kind: 'event'; id: string; start: number; end: number; event: CalEvent; entry: Entry | null }
  | { kind: 'outside'; id: string; start: number; end: number; outside: ExternalEvent }

/**
 * Everything timed on the day [day, next): the plan's blocks still ahead (a block already over is
 * one the replan has not caught up with yet), your events and the outside calendars' timed ones.
 * All-day outside events go on the day's head instead (allDayOn).
 */
export function itemsOn(s: MayorlyState, day: number, next: number, now: number): CalItem[] {
  const open = new Map(openFlow(s).map((e) => [e.id, e]))
  const out: CalItem[] = []
  for (const b of s.calendar.blocks) {
    const entry = open.get(b.entryId)
    if (entry && b.end > now && b.end > day && b.start < next) out.push({ kind: 'block', id: b.id, start: b.start, end: b.end, block: b, entry })
  }
  for (const e of s.calendar.events) {
    if (e.end > day && e.start < next) out.push({ kind: 'event', id: e.id, start: e.start, end: e.end, event: e, entry: e.entryId ? open.get(e.entryId) ?? null : null })
  }
  for (const x of s.calendar.external) {
    if (!x.allDay && x.end > day && x.start < next) out.push({ kind: 'outside', id: x.id, start: x.start, end: x.end, outside: x })
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : 1))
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

/**
 * What a pin, a clerk's event and one of yours are called. The clerk's placements keep its name
 * whether they hold time for an entry or not; what an event does for an entry is its entryId.
 */
export function eventKind(e: CalEvent): 'pin' | 'clerk' | 'yours' {
  if (e.origin === 'clerk') return 'clerk'
  return e.entryId !== null ? 'pin' : 'yours'
}

// ------------------------------------------------------------------ where things sit

export interface Placed<T> {
  item: T
  /** Minutes from the day's midnight on the wall clock, to the item's top and bottom as drawn. */
  top: number
  bottom: number
  /** Side by side with what it overlaps: its column, of how many. */
  col: number
  cols: number
}

/** Where an instant sits on the day's column, in wall-clock minutes; before the day is its top, after it its foot. */
export function minuteOn(t: number, day: number, next: number, tz: string): number {
  if (t < day) return 0
  if (t >= next) return DAY_MIN
  return wallMinutes(t, tz)
}

/**
 * The day's items placed on its column: each from its start to its end on the wall clock, and
 * what overlaps in time side by side in columns, the earliest on the left, as a phone's calendar
 * does. One thing straight after another (the plan's sessions, back to back) stays in its column.
 * A short one is drawn taller, up to `minLen` minutes so it can be read and tapped, but only into
 * time nothing else takes there: it never covers the next thing or pushes it aside.
 */
export function layoutDay<T extends { id: string; start: number; end: number }>(items: T[], day: number, next: number, tz: string, minLen = 15): Placed<T>[] {
  const rows = items.map((item) => {
    const top = minuteOn(Math.max(item.start, day), day, next, tz)
    let bottom = minuteOn(Math.min(item.end, next), day, next, tz)
    // The hour the clocks go back is drawn once, so something inside it can end above where it
    // starts on the wall clock: it is drawn from its start for as long as it lasts.
    if (bottom < top) bottom = top + (Math.min(item.end, next) - Math.max(item.start, day)) / MIN
    return { item, top, bottom: Math.min(bottom, DAY_MIN), col: 0, cols: 1, group: 0 }
  })
  rows.sort((a, b) => a.top - b.top || b.bottom - a.bottom || (a.item.id < b.item.id ? -1 : 1))
  let group: typeof rows = []
  let cols: number[] = []
  let groupEnd = -1
  let g = 0
  const close = () => {
    for (const r of group) r.cols = cols.length
    group = []
    cols = []
    g++
  }
  for (const r of rows) {
    if (r.top >= groupEnd) close()
    let c = cols.findIndex((end) => end <= r.top)
    if (c < 0) {
      c = cols.length
      cols.push(r.bottom)
    } else cols[c] = r.bottom
    r.col = c
    r.group = g
    group.push(r)
    groupEnd = Math.max(groupEnd, r.bottom)
  }
  close()
  // What a short one may grow into: its own column up to the next thing in it, and nothing past
  // where the next group of things begins, which may be laid out in other columns.
  const shares = (q: (typeof rows)[number], r: (typeof rows)[number]) => q !== r && (q.group !== r.group || q.col === r.col)
  for (const r of rows) {
    if (r.bottom - r.top >= minLen) continue
    let room = DAY_MIN
    for (const q of rows) if (shares(q, r) && q.top >= r.bottom) room = Math.min(room, q.top)
    r.bottom = Math.max(r.bottom, Math.min(r.top + minLen, room))
    // At the day's foot there is no time below it: it reaches up instead, into time nothing takes.
    if (r.bottom - r.top < minLen && room === DAY_MIN && r.top + minLen > DAY_MIN) {
      let above = 0
      for (const q of rows) if (shares(q, r) && q.bottom <= r.top) above = Math.max(above, q.bottom)
      r.top = Math.max(above, DAY_MIN - minLen)
      r.bottom = DAY_MIN
    }
  }
  return rows
}

/** Your hours and work time on the day, as wall-clock windows, and whether it is a workday taken off. */
export function hoursOn(s: MayorlyState, day: number, tz: string): { yours: HoursWindow[]; work: HoursWindow[]; scheduled: boolean; off: boolean; holiday: string | null } {
  const cal = s.settings.calendar
  const yours = cal.hours[dateOf(day, tz).weekday] ?? []
  const w = workOn(cal, s.calendar.workMarks, day + DAY / 2)
  return { yours, work: w.hours, scheduled: w.scheduled, off: w.off, holiday: w.holiday }
}

/** Whether the calendar has a work schedule at all. */
export function hasWork(s: MayorlyState): boolean {
  return s.settings.calendar.work?.hours.some((d) => d.length > 0) ?? false
}

/** Where the timeline opens: an hour before now today, else an hour before the first thing on the day or your hours, else 8 AM. */
export function openingMinute(placed: { top: number }[], hours: HoursWindow[], nowMinute: number | null): number {
  if (nowMinute !== null) return Math.max(0, nowMinute - 60)
  const first = Math.min(...placed.map((p) => p.top), ...hours.map((h) => h.start))
  return Number.isFinite(first) ? Math.max(0, Math.floor(first / 60) * 60 - 60) : 8 * 60
}

// ------------------------------------------------------------------ making an event

/**
 * Every instant a wall time of a date stands for, earliest first: two in the hour the clocks go
 * back, one otherwise (a time they skip is the moment after the gap, as zonedEpoch has it).
 */
export function instantsAt(tz: string, y: number, m: number, d: number, minutes: number): number[] {
  const first = zonedEpoch(tz, y, m, d, minutes)
  const w = wallClock(first, tz)
  // Clocks go back by an hour, by half an hour on Lord Howe Island, by two in a few old rules.
  for (const k of [30, 60, 120]) {
    const v = wallClock(first + k * MIN, tz)
    if (v.y === w.y && v.m === w.m && v.d === w.d && v.minutes === w.minutes) return [first, first + k * MIN]
  }
  return [first]
}

/**
 * Where a new event starts: at a tapped minute (on the slot grid), else today at the next half
 * hour, else at the start of your hours that day, else 9 AM; an hour long. A tapped time the
 * clocks show twice is the one still to come.
 */
export function newEventTimes(day: number, now: number, tz: string, s: MayorlyState, minute?: number): { start: number; end: number } {
  const next = addDays(day, 1, tz)
  let start: number
  if (minute !== undefined) {
    const { y, m, d } = dateOf(day, tz)
    const all = instantsAt(tz, y, m, d, Math.max(0, Math.min(DAY_MIN - SLOT_MIN, Math.floor(minute / SLOT_MIN) * SLOT_MIN)))
    start = all.find((t) => t > now) ?? all[0]
  } else if (now >= day && now < next) {
    const m = Math.ceil((wallMinutes(now, tz) + 1) / 30) * 30
    start = m >= DAY_MIN ? next : atMinutes(day, m, tz)
  } else {
    const first = (s.settings.calendar.hours[dateOf(day, tz).weekday] ?? [])[0]
    start = atMinutes(day, first ? first.start : 9 * 60, tz)
  }
  return { start, end: start + 60 * MIN }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** An instant as the form's fields: the date (YYYY-MM-DD) and the time (HH:MM), in the zone. */
export function toFields(t: number, tz: string): { date: string; time: string } {
  const w = wallClock(t, tz)
  return { date: `${w.y}-${pad(w.m)}-${pad(w.d)}`, time: `${pad(Math.floor(w.minutes / 60))}:${pad(w.minutes % 60)}` }
}

/**
 * The form's fields as an instant in the zone, or null when they are not a date and a time. A time
 * the clocks show twice is the one after `after` when only one is, else the one nearest `near`
 * (the instant the field was last filled from), else the first; so an event in the hour the clocks
 * go back keeps its place, and its end stays after its start.
 */
export function fromFields(date: string, time: string, tz: string, near?: number, after?: number): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  const t = /^(\d{1,2}):(\d{2})/.exec(time)
  if (!d || !t) return null
  const [y, m, dd, h, mi] = [Number(d[1]), Number(d[2]), Number(d[3]), Number(t[1]), Number(t[2])]
  if (m < 1 || m > 12 || dd < 1 || dd > 31 || h > 23 || mi > 59) return null
  const all = instantsAt(tz, y, m, dd, h * 60 + mi)
  const later = after === undefined ? all : all.filter((x) => x > after)
  const pool = later.length ? later : all
  if (near === undefined) return pool[0]
  return pool.reduce((a, b) => (Math.abs(b - near) < Math.abs(a - near) ? b : a))
}

/** What is wrong with an event before it is sent; the reducer refuses these without a word. */
export function eventProblem(title: string, start: number | null, end: number | null): string | null {
  if (!title.trim()) return 'Give it a title'
  if (start === null || end === null) return 'Pick a start and an end'
  if (end <= start) return 'It has to end after it starts'
  if (end - start > DAY) return 'An event can be a day long at most'
  return null
}

// ------------------------------------------------------------------ the plan's troubles

export interface Trouble extends Overflow {
  entry: Entry
}

/** A length of time as people say it: hours and minutes under a day, days and hours past one. */
export function lengthLabel(ms: number): string {
  if (ms < DAY) return span(ms)
  const hours = Math.round(ms / (60 * MIN))
  const d = Math.floor(hours / 24)
  const h = hours % 24
  return `${d} ${d === 1 ? 'day' : 'days'}${h ? ` ${h}h` : ''}`
}

/**
 * What the planner could not do. late: placed past its due, or no room before a due inside the
 * plan; these need a decision. waiting: work with no room left inside the plan's range. A block
 * still ahead that ends past its due is late too: the planner reports a past due only when it
 * first places one, and keeps the block where it was placed after that.
 */
export function troubles(s: MayorlyState, now: number): { late: Trouble[]; waiting: Trouble[] } {
  const open = new Map(openFlow(s).map((e) => [e.id, e]))
  const late: Trouble[] = []
  const waiting: Trouble[] = []
  for (const o of s.calendar.overflow) {
    const entry = open.get(o.entryId)
    if (!entry) continue
    const needs = o.kind === 'past-due' || (entry.due != null && entry.due <= (s.calendar.horizonEnd ?? now))
    if (needs) late.push({ ...o, entry })
    else waiting.push({ ...o, entry })
  }
  const told = new Set(s.calendar.overflow.map((o) => o.entryId))
  const lastLate = new Map<Id, number>()
  for (const b of s.calendar.blocks) {
    if (b.late && b.end > now && !told.has(b.entryId)) lastLate.set(b.entryId, Math.max(lastLate.get(b.entryId) ?? 0, b.end))
  }
  for (const [entryId, end] of lastLate) {
    const entry = open.get(entryId)
    if (!entry || entry.due == null) continue
    late.push({ entryId, kind: 'past-due', minutes: Math.max(1, Math.round((end - entry.due) / MIN)), entry })
  }
  return { late, waiting }
}

// ------------------------------------------------------------------ starting from the calendar

/**
 * What Start now on a planned block or a pin sends: as picking the task anywhere else, the quick
 * switch when it is the session to come back to (its clock returns), otherwise a pick. Already on
 * the desk, its clock starts if it is stopped, and a rest it waits behind ends. Null when the desk
 * is already running it, or the entry is gone.
 */
export function startAction(s: MayorlyState, entryId: Id): Action | null {
  const entry = s.entries.find((e) => e.id === entryId && e.doneAt === null)
  if (!entry) return null
  const go = switchToAction(s, { kind: 'entry', entry })
  if (go) return go
  if (s.desk.block?.kind === 'rest') return { type: 'desk/skipRest' }
  if (s.desk.status === 'paused' || s.desk.status === 'ready') return { type: 'desk/resume' }
  return null
}

/** The desk is running this entry now (not a rest before it, not paused). */
export function runningOn(s: MayorlyState, entryId: Id): boolean {
  return s.desk.status === 'running' && s.desk.block?.kind !== 'rest' && onDeskId(s) === entryId
}
