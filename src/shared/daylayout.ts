import {
  dayTime, hourCycle, onDeskId, openFlow, saidLike, span, startAction,
  type Action, type CalEvent, type Entry, type HoursWindow, type Id, type MayorlyState, type Overflow, type WorkTasks,
} from '../core/index'
import { focusBetween } from '../core/logindex'
import { regionWeek } from './clock'
import { startOfDayIn, wallClock, workOn, zonedEpoch } from './windows'

// A day on a calendar, the part with no screen, for the computers' week and the iPhone's day alike: the days a week
// holds and the one it begins on, where each thing sits on its day and what stands beside it, how a time is said, a
// form's fields as instants, what was really worked, and what the plan could not do. All of it by the clock of the
// calendar's own zone (settings.calendar.tz), so a thing sits on the line its time is written on, on the days the clocks
// change too, whatever zone the device is in.

export const MIN = 60_000
export const DAY = 86_400_000
/** Minutes in a day's column: it always shows the whole day. */
export const DAY_MIN = 24 * 60
/** A press on an empty part of the day starts a new event on this grid. */
export const SLOT_MIN = 15

// ------------------------------------------------------------------ days

/** The midnight starting the day `n` days after (or before) `day`, in the zone; whole days, clock changes or not. */
export function addDays(day: number, n: number, tz: string): number {
  return startOfDayIn(day + n * DAY + DAY / 2, tz)
}

/** The day that starts the week `day` falls in: its Sunday, or the weekday `first` says (0 for Sunday). */
export function weekStart(day: number, tz: string, first = 0): number {
  return addDays(day, -((wallClock(day + DAY / 2, tz).weekday - first + 7) % 7), tz)
}

/** The seven midnights of the week starting at `start`. */
export function weekDays(start: number, tz: string): number[] {
  const out = [start]
  for (let i = 1; i < 7; i++) out.push(addDays(out[i - 1], 1, tz))
  return out
}

/**
 * The weekday a week begins on here, 0 for Sunday: what somebody chose in the system where the shell could ask it, else
 * what the language and region say (clock.ts).
 */
export function firstWeekday(locale?: string): number {
  return (locale === undefined ? saidLike().firstDay : null) ?? regionWeek(locale)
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

// ------------------------------------------------------------------ how a time is said

// One formatter per zone and pattern: Intl builds them slowly, and a day's timeline asks for many.
const formats = new Map<string, Intl.DateTimeFormat>()
export function format(tz: string, opts: Intl.DateTimeFormatOptions, locale: string | undefined = undefined): Intl.DateTimeFormat {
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

/** 9:30 AM, as the person's locale writes a time, in the zone; in the hour the clocks show twice, with the zone's name: 1:30 AM CDT. */
export function timeLabel(t: number, tz: string): string {
  return stamp(t, tz, false, shownTwice(t, tz))
}

/**
 * An hour's line beside a day: 9 AM, or 09:00 where the items beside it say 09:30. The wall clock's hour itself, so the
 * hour the clocks skip still has its line and its name.
 */
export function hourLabel(hour: number): string {
  return saidLike().h24 ? dayTime(hour * 60) : tight(format('UTC', { hour: 'numeric', hourCycle: 'h12' }), Date.UTC(2001, 0, 1, hour))
}

/** A time as the clocks show it, its zone never named: 1:30 AM, for saying that the clocks show it twice. */
export function wallTimeLabel(t: number, tz: string): string {
  return stamp(t, tz, false, false)
}

/** A time, with its date when asked, and the zone's short name when the clocks alone cannot tell it apart. */
function stamp(t: number, tz: string, withDay: boolean, zone: boolean): string {
  return tight(format(tz, { ...(withDay ? { weekday: 'short', month: 'short', day: 'numeric' } : {}), hour: 'numeric', minute: '2-digit', hourCycle: hourCycle(), ...(zone ? { timeZoneName: 'short' } : {}) }), t)
}

/** The two moments a time the clocks show twice that day stands for (the night they go back), else null. */
export function bothAt(t: number, tz: string): [number, number] | null {
  const w = wallClock(t, tz)
  const all = instantsAt(tz, w.y, w.m, w.d, w.minutes)
  return all.length > 1 ? [all[0], all[all.length - 1]] : null
}

/** Whether the clocks show this instant's time twice that day: the hour they go back. */
export function shownTwice(t: number, tz: string): boolean {
  const w = wallClock(t, tz)
  return instantsAt(tz, w.y, w.m, w.d, w.minutes).length > 1
}

/** The zone's short name at an instant (CDT, CST), which changes when the clocks do. */
export function zoneAt(t: number, tz: string): string {
  return format(tz, { hour: 'numeric', timeZoneName: 'short' }, 'en-US').formatToParts(t).find((p) => p.type === 'timeZoneName')?.value ?? ''
}

/** Whether a span needs its zone named at each end: it crosses a clock change, or touches the hour shown twice. */
function needsZone(start: number, end: number, tz: string): boolean {
  return zoneAt(start, tz) !== zoneAt(end, tz) || shownTwice(start, tz) || shownTwice(end, tz)
}

const DATE_PARTS = new Set(['weekday', 'era', 'year', 'month', 'day'])
const TIME_PARTS = new Set(['hour', 'minute', 'second', 'fractionalSecond', 'dayPeriod', 'timeZoneName'])

/**
 * A stamp as the format writes it, with no line ending inside its date (Sun, Dec 20) or inside its
 * time (7:00 AM EST): a line may end only between the two.
 */
function tight(f: Intl.DateTimeFormat, t: number): string {
  const parts = f.formatToParts(t)
  const within = (a?: string, b?: string) => !!a && !!b && ((DATE_PARTS.has(a) && DATE_PARTS.has(b)) || (TIME_PARTS.has(a) && TIME_PARTS.has(b)))
  return parts.map((p, i) => (p.type === 'literal' && within(parts[i - 1]?.type, parts[i + 1]?.type) ? p.value.replace(/\s/g, '\u00a0') : p.value)).join('')
}

/**
 * 9:30 to 10:15 AM, in the zone; an item that runs into another day says so. Across a clock change,
 * or in the hour the clocks show twice, each end names its zone: 1:00 AM CDT to 1:00 AM CST.
 */
export function rangeLabel(start: number, end: number, tz: string): string {
  const sameDay = startOfDayIn(start, tz) === startOfDayIn(end - 1, tz)
  const zone = needsZone(start, end, tz)
  return `${stamp(start, tz, !sameDay, zone)} to ${stamp(end, tz, !sameDay, zone)}`
}

/** When a thing is, for its sheet: Mon, Dec 21, 9:30 to 10:15 AM, or both days when it runs into another. */
export function whenLabel(start: number, end: number, tz: string): string {
  const sameDay = startOfDayIn(start, tz) === startOfDayIn(end - 1, tz)
  const zone = needsZone(start, end, tz)
  return `${stamp(start, tz, true, zone)} to ${stamp(end, tz, !sameDay, zone)}`
}

/** Mon, Dec 21, 9:30 AM, in the zone; with the zone's name in the hour the clocks show twice. */
export function dayTimeLabel(t: number, tz: string): string {
  return stamp(t, tz, true, shownTwice(t, tz))
}

/** Dec 26. */
export function shortDate(day: number, tz: string): string {
  return format(tz, { month: 'short', day: 'numeric' }).format(day + DAY / 2)
}

/** Mon, in the person's language. */
export function weekdayShort(day: number, tz: string): string {
  return format(tz, { weekday: 'short' }).format(day + DAY / 2)
}

/** The weekdays' short names, Sunday first as the hours are kept: Sun, Mon, in the person's language. */
export function weekdayNames(): string[] {
  // 7 January 2001 was a Sunday.
  return Array.from({ length: 7 }, (_, i) => format('UTC', { weekday: 'short' }).format(Date.UTC(2001, 0, 7 + i, 12)))
}

// ------------------------------------------------------------------ where things sit

/**
 * What a pin, a clerk's event and one of yours are called. The clerk's placements keep its name
 * whether they hold time for an entry or not; what an event does for an entry is its entryId.
 */
export function eventKind(e: CalEvent): 'pin' | 'clerk' | 'yours' {
  if (e.origin === 'clerk') return 'clerk'
  return e.entryId !== null ? 'pin' : 'yours'
}

export interface Placed<T> {
  item: T
  /** Minutes from the day's midnight on the wall clock, to the item's top and bottom as drawn. */
  top: number
  bottom: number
  /** Side by side with what it overlaps: its column, of how many. */
  col: number
  cols: number
  /** Begun the day before (a pin past midnight): it shows at the top of this day but is not this day's. */
  carried: boolean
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
    // The hour the clocks go back is drawn once, so something inside it can end on or above where
    // it starts on the wall clock (1:00 AM CDT to 1:00 AM CST): it is drawn from its start for as
    // long as it lasts.
    if (bottom <= top) bottom = top + (Math.min(item.end, next) - Math.max(item.start, day)) / MIN
    return { item, top, bottom: Math.min(bottom, DAY_MIN), col: 0, cols: 1, group: 0, carried: item.start < day }
  })
  // Two on one stretch of the hour the clocks go back over: the one that comes first stands first.
  rows.sort((a, b) => a.top - b.top || b.bottom - a.bottom || a.item.start - b.item.start || (a.item.id < b.item.id ? -1 : 1))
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

/** Whether the calendar has blocked hours at all. */
export function hasWork(s: MayorlyState): boolean {
  return s.settings.calendar.work?.hours.some((d) => d.length > 0) ?? false
}

/** Whether the tasks of the work ledgers are planned in the blocked hours, and nothing else is: then they are called work, as they are. */
export const workInside = (s: MayorlyState): boolean => s.settings.calendar.work.tasks === 'inside'

/** What those hours are called on the calendar, what a day without them is, and what a click there does. */
export function blockedWords(s: MayorlyState): { tag: string; free: string; tip: string; freed: (day: string) => string; back: (day: string) => string } {
  return workInside(s)
    ? { tag: 'Work', free: 'No work', tip: 'Only tasks of the work ledgers are planned here. Click for no work this day.', freed: (d) => `No work on ${d}`, back: (d) => `Work back on ${d}` }
    : { tag: 'Blocked', free: 'Not blocked', tip: 'Nothing is planned here, so that you can be at work. Click to free this day.', freed: (d) => `Nothing blocked on ${d}`, back: (d) => `Blocked again on ${d}` }
}

/** What blocked hours are for, and what becomes of work: the words of both Settings. */
export const BLOCKED_HELP = 'Nothing is planned in these hours. If you have a job, block its hours here, and your tasks go around them. You can still work on anything, any time.'
export const WORK_TASKS: [WorkTasks, string][] = [['around', 'Around them'], ['inside', 'In them'], ['off', 'Not planned']]
export const WORK_TASKS_HELP: Record<WorkTasks, string> = {
  around: 'Tasks for work are planned like all others, outside the blocked hours.',
  inside: 'Tasks of these ledgers are planned in the blocked hours, and nothing else is.',
  off: 'Tasks of these ledgers stay off the plan. You find them in the flow as ever.',
}

/**
 * Where the timeline opens: an hour before now today. Another day opens an hour before the hour of
 * its things where the most of them show at once in `span` minutes, the earliest such place (a
 * session past midnight never takes the view from the day's own morning); with no span, before the
 * first of them. A day with none opens before your hours, else at 8 AM. What runs on from the night
 * before counts only when the day has nothing else at all.
 */
export function openingMinute(placed: { top: number; carried?: boolean }[], hours: HoursWindow[], nowMinute: number | null, span = 0): number {
  if (nowMinute !== null) return Math.max(0, nowMinute - 60)
  const before = (m: number) => Math.max(0, Math.floor(m / 60) * 60 - 60)
  const tops = placed.filter((p) => !p.carried).map((p) => p.top).sort((a, b) => a - b)
  if (tops.length && span > 0) {
    let at = before(tops[0])
    let most = 0
    for (const t of tops) {
      const from = before(t)
      const n = tops.filter((u) => u >= from && u < from + span).length
      if (n > most) [at, most] = [from, n]
    }
    return at
  }
  let first = Math.min(...tops, ...hours.map((h) => h.start))
  if (!Number.isFinite(first) && placed.length) first = 0
  return Number.isFinite(first) ? before(first) : 8 * 60
}

// ------------------------------------------------------------------ what was worked

/** A stretch the desk was on one thing, its breaks left out. */
export interface Worked {
  id: Id
  entryId: Id | null
  ledgerId: Id | null
  start: number
  end: number
}

/** Two runs of one thing this close together are one: a pause of a moment, a switch and back. */
const TOUCH_MS = MIN

/**
 * What was really worked on the day [day, next), in the order it was: the desk's focus, looked up and never walked
 * (core/logindex.ts), up to now where it still runs. Under a minute it is a switch passing by, and is left out.
 */
export function workedDay(s: MayorlyState, day: number, next: number, now: number): Worked[] {
  const out: Worked[] = []
  for (const x of focusBetween(s, day, next).sort((a, b) => a.start - b.start)) {
    const end = x.end ?? Math.max(x.start, now)
    const was = out[out.length - 1]
    if (was && was.entryId === x.entryId && was.ledgerId === x.ledgerId && x.start - was.end <= TOUCH_MS) was.end = Math.max(was.end, end)
    else out.push({ id: x.id, entryId: x.entryId, ledgerId: x.ledgerId, start: x.start, end })
  }
  return out.filter((w) => Math.min(w.end, next) - Math.max(w.start, day) >= MIN)
}

/** How long that comes to on the day. */
export const workedMs = (list: Worked[], day: number, next: number): number => list.reduce((n, w) => n + Math.min(w.end, next) - Math.max(w.start, day), 0)

// ------------------------------------------------------------------ a place on the day, and a form's fields, as instants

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
 * The instant a place on a day's column stands for, in the zone: `minutes` since its midnight, before it or past its end
 * the day before or after. A time the clocks show twice is the one nearest `near`, else the first.
 */
export function timeOn(day: number, minutes: number, tz: string, near?: number): number {
  const { y, m, d } = dateOf(day, tz)
  const all = instantsAt(tz, y, m, d, minutes)
  return near === undefined ? all[0] : all.reduce((a, b) => (Math.abs(b - near) < Math.abs(a - near) ? b : a))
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
  /** Work that is planned in the blocked hours alone, with none left before its due or before the plan ends: what it waits for. */
  noWork?: boolean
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
  // Work that goes only in the blocked hours: with none left before its due or the plan's end, that is
  // what it waits for, not a longer plan.
  const end = s.calendar.horizonEnd ?? now
  const work = new Set(hasWork(s) && workInside(s) ? s.settings.calendar.work.ledgerIds : [])
  const workBefore = (until: number) => (s.calendar.workTime ?? []).some((w) => Math.min(w.end, until) > Math.max(w.start, now))
  for (const o of s.calendar.overflow) {
    const entry = open.get(o.entryId)
    if (!entry) continue
    const needs = o.kind === 'past-due' || (entry.due != null && entry.due <= end)
    const noWork = o.kind === 'no-room' && entry.ledgerId !== null && work.has(entry.ledgerId) && !workBefore(needs && entry.due != null ? entry.due : end)
    const t: Trouble = { ...o, entry, ...(noWork ? { noWork } : {}) }
    if (needs) late.push(t)
    else waiting.push(t)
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

/** What is wrong with one, in words. `due` is that day as the screen says it. */
export function troubleWords(t: Trouble, late: boolean, due: string | null): string {
  const by = due ? `, ${due}` : ''
  const length = lengthLabel(t.minutes * MIN)
  if (t.noWork) return late ? `No blocked hours before its due${by}: ${length} still to place` : `No blocked hours before the plan ends: ${length} still to place`
  if (!late) return `${length} still to place`
  return t.kind === 'past-due' ? `Finishes ${length} past its due${by}` : `No room before its due${by}: ${length} still to place`
}

// ------------------------------------------------------------------ starting from the calendar

/** What Start now on a planned block or a pin sends: as starting the task anywhere else. Null when the desk is already running it, or the entry is gone. */
export function startEntry(s: MayorlyState, entryId: Id): Action | null {
  const entry = s.entries.find((e) => e.id === entryId && e.doneAt === null)
  return entry ? startAction(s, { kind: 'entry', entry }) : null
}

/** The desk is running this entry now (not a rest before it, not paused). */
export function runningOn(s: MayorlyState, entryId: Id): boolean {
  return s.desk.status === 'running' && s.desk.block?.kind !== 'rest' && onDeskId(s) === entryId
}
