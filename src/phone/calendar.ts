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

/** 9:30 AM, as the person's locale writes a time, in the zone; in the hour the clocks show twice, with the zone's name: 1:30 AM CDT. */
export function timeLabel(t: number, tz: string): string {
  return stamp(t, tz, false, shownTwice(t, tz))
}

/** A time as the clocks show it, its zone never named: 1:30 AM, for saying that the clocks show it twice. */
export function wallTimeLabel(t: number, tz: string): string {
  return stamp(t, tz, false, false)
}

/** A time, with its date when asked, and the zone's short name when the clocks alone cannot tell it apart. */
function stamp(t: number, tz: string, withDay: boolean, zone: boolean): string {
  return tight(format(tz, { ...(withDay ? { weekday: 'short', month: 'short', day: 'numeric' } : {}), hour: 'numeric', minute: '2-digit', ...(zone ? { timeZoneName: 'short' } : {}) }), t)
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
  /** A planned session, or a run of one entry's sessions back to back drawn as one (`parts`, in order; the block alone when it is one). */
  | { kind: 'block'; id: string; start: number; end: number; block: CalBlock; entry: Entry; parts: CalBlock[] }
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
  for (const e of s.calendar.events) {
    if (e.end > day && e.start < next) out.push({ kind: 'event', id: e.id, start: e.start, end: e.end, event: e, entry: e.entryId ? open.get(e.entryId) ?? null : null })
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
  /** Work with no work hours left before its due, or before the plan ends: what it waits for. */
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
  // Work goes only in work time: with none left before its due or the plan's end, that is what it
  // waits for, not a longer plan.
  const end = s.calendar.horizonEnd ?? now
  const work = new Set(hasWork(s) ? s.settings.calendar.work.ledgerIds : [])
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
