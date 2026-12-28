import { addDays, choreNext, cleanDay, cleanRepeat, daysBetween, weekdayOf } from './chores'
import { dayText, repeatText } from './chorewords'
import { cut } from './format'
import type { CalEvent, ChoreRepeat, Epoch, Id, MayorlyState } from './model'
import { firstFrom, repeatLine, type RepeatLine } from './repeats'
import { sameValue, threeWay, threeWayList } from './same'
import { clockText, dayAt, epochOf, momentOf } from './when'
import { wallClock } from './zone'

// An event that comes back: a standup every weekday, rent on the first. It is kept once, a series, with its first time,
// how often it comes (a chore's own ChoreRepeat, so it is read and said in the same words), the last day it may and the
// days it does not. When it comes is worked out for the days somebody asks about, by the clock of the calendar's zone, so
// half past nine is half past nine on both sides of a clock change. Each time has an id that names the series and the day,
// the same on every device: what rings, what is picked and what is changed goes by it.
//
// One that was changed by itself is an event of its own under that id. So its place in the series is in its name: an app
// that knows nothing of series keeps it as it keeps any event, and two devices that changed two of them merge as two.

type Cal = Pick<MayorlyState, 'calendar' | 'settings'>
const DAY_MS = 86_400_000

/** An event as it stands on the calendar: one that comes once, or one day of a series, changed by itself or not. */
export interface EventOn extends CalEvent {
  /** The series it is one of, and the day it is there for, which stays what it was when the time is moved. */
  series?: Id
  day?: string
}

/** The id of a series' event on a day, and what such an id says; null for any other. */
export const onId = (series: Id, day: string): Id => `${series}@${day}`
export function linkOf(id: Id): { series: Id; day: string } | null {
  const m = /^(.+)@(\d{4}-\d\d-\d\d)$/.exec(id)
  return m && { series: m[1], day: m[2] }
}

/** The id of what goes on from a day on which a series was cut in two. */
const cutId = (series: Id, day: string): Id => `${series}/${day}`

// ---- When it comes ----

/** What a series goes by: its days, and where on them it stands by the clock. */
interface Rule { repeat: ChoreRepeat; first: string; until: string | null; skip: Set<string>; at: Clock; zone: string }
/** From so many minutes of its day to so many, of that day or the next. */
interface Clock { min: number; over: number; endMin: number }

const clockIn = (start: Epoch, end: Epoch, tz: string): Clock => ({ min: wallClock(start, tz).minutes, over: daysBetween(dayAt(start, tz), dayAt(end, tz)), endMin: wallClock(end, tz).minutes })

// Kept with the event itself, which is never written on: a calendar on the screen asks for every one of them at each look.
const rules = new WeakMap<CalEvent, Rule>()
/** The rule of an event that comes back; null for one that comes once. A pin holds the time of one task, and never does. */
function ruleOf(e: CalEvent, tz: string): Rule | null {
  if (!e.repeat || e.entryId !== null) return null
  const zone = e.tz || tz
  const had = rules.get(e)
  if (had?.zone === zone) return had
  const [repeat, first] = [cleanRepeat(e.repeat), cleanDay(dayAt(e.start, zone))]
  if (!repeat || !first || !(e.end > e.start)) return null
  const rule = { repeat, first, until: cleanDay(e.until), skip: new Set(Array.isArray(e.skip) ? e.skip : []), at: clockIn(e.start, e.end, zone), zone }
  rules.set(e, rule)
  return rule
}

/** Whether it comes back. */
export const comesBack = (e: CalEvent): boolean => ruleOf(e, '') !== null

// A moment of a day in a zone never changes, and working one out is slow.
const moments = new Map<string, Epoch>()
function momentAt(day: string, min: number, tz: string): Epoch {
  // The machine's own zone may be another one tomorrow.
  if (!tz) return epochOf({ day, min }, tz)
  const key = `${tz} ${day} ${min}`
  let t = moments.get(key)
  if (t === undefined) {
    if (moments.size > 8000) moments.clear()
    moments.set(key, (t = epochOf({ day, min }, tz)))
  }
  return t
}

/** Its days from `lo` on, the first there is always among them; every other week and the like count from there. */
function* daysFrom(repeat: ChoreRepeat, first: string, lo: string, until: string | null): Generator<string> {
  const r = repeat.every === 'day' || repeat.n === 1 || repeat.from ? repeat : { ...repeat, from: first }
  let day = first
  // Straight there, however many years it has been coming.
  if (day < lo) day = r.every === 'day' ? addDays(first, Math.ceil(daysBetween(first, lo) / r.n) * r.n) : choreNext(r, addDays(lo, -1))
  for (; day < '2999' && (!until || day <= until); day = choreNext(r, day)) yield day
}
/** So many of one series are ever worked out at once: more than two years of every day. */
const MOST = 800
/** The days a rule has from `lo` to `hi`, counted from `first`. */
export function daysOf(repeat: ChoreRepeat, first: string, lo: string, hi: string, until: string | null = null): string[] {
  const out: string[] = []
  for (const day of daysFrom(repeat, first, lo, until)) {
    if (day > hi || out.length >= MOST) break
    out.push(day)
  }
  return out
}
const isDay = (r: Pick<Rule, 'repeat' | 'first' | 'until'>, day: string): boolean => daysOf(r.repeat, r.first, day, day, r.until).length > 0

/** A series on one of its days, as the series has it. */
function made(e: CalEvent, day: string, tz: string): EventOn {
  const r = ruleOf(e, tz)!
  // Its first is where it was put: of a time the clocks show twice, that one.
  const own = day === r.first && r.zone === tz
  const start = own ? e.start : momentAt(day, r.at.min, tz)
  const end = own ? e.end : momentAt(addDays(day, r.at.over), r.at.endMin, tz)
  // Over the hour the clocks go back it may end before it begins: then it is as long as it is.
  return { ...e, id: onId(e.id, day), start, end: end > start ? end : start + (e.end - e.start), series: e.id, day }
}

/** The same event, told that it is one of a series where its id says so and the series is there. */
const placed = (e: CalEvent, series: Map<Id, CalEvent>): EventOn => {
  const link = linkOf(e.id)
  const root = link && series.get(link.series)
  return root ? { ...e, repeat: root.repeat, until: root.until, series: root.id, day: link.day } : e
}
const seriesIn = (events: CalEvent[], tz: string): Map<Id, CalEvent> => new Map(events.flatMap((e) => (ruleOf(e, tz) ? [[e.id, e]] : [])))

/** Everything of yours on the calendar between two moments, one that comes back once for each time, in the order it comes. */
export function eventsIn(s: Cal, from: Epoch, to: Epoch): EventOn[] {
  const tz = s.settings.calendar.tz
  const { events } = s.calendar
  const series = seriesIn(events, tz)
  const out: EventOn[] = []
  const changed = new Set<Id>()
  for (const e of events) {
    if (series.has(e.id)) continue
    if (series.size && linkOf(e.id)) changed.add(e.id)
    if (e.end > from && e.start < to) out.push(series.size ? placed(e, series) : e)
  }
  if (series.size && to > from) {
    const [lo, hi] = [dayAt(from, tz), dayAt(to, tz)]
    for (const e of series.values()) {
      const r = ruleOf(e, tz)!
      for (const day of daysOf(r.repeat, r.first, addDays(lo, -r.at.over), hi, r.until)) {
        if (r.skip.has(day) || changed.has(onId(e.id, day))) continue
        const x = made(e, day, tz)
        if (x.end > from && x.start < to) out.push(x)
      }
    }
  }
  return out.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

/** The event with this id as it stands there: one kept, or a series on its day. Null for one that is not there. */
export function eventAt(s: Cal, id: Id): EventOn | null {
  const tz = s.settings.calendar.tz
  const own = s.calendar.events.find((e) => e.id === id)
  const link = linkOf(id)
  const root = link && s.calendar.events.find((e) => e.id === link.series && ruleOf(e, tz))
  if (own) return root ? placed(own, new Map([[root.id, root]])) : own
  const r = root && ruleOf(root, tz)!
  return r && !r.skip.has(link!.day) && isDay(r, link!.day) ? made(root, link!.day, tz) : null
}

/** The series an event is one of, or is itself; null for one that comes once. */
export function seriesOf(s: Cal, id: Id): CalEvent | null {
  const tz = s.settings.calendar.tz
  const name = linkOf(id)?.series
  return s.calendar.events.find((e) => (e.id === id || e.id === name) && ruleOf(e, tz)) ?? null
}

/** What one of a series is after a change to it, or to all from it on: the one that begins at `start`, else the next there is. */
export function afterChange(s: Cal, id: Id, start: Epoch): EventOn | null {
  const { series, day } = linkOf(id) ?? { series: id, day: '' }
  const is = eventAt(s, id)
  if (is && !ruleOf(is, '')) return is
  const cut = s.calendar.events.find((e) => e.id === cutId(series, day)) ?? s.calendar.events.find((e) => e.id === series)
  if (!cut || !ruleOf(cut, s.settings.calendar.tz)) return is ?? cut ?? null
  return eventsIn(s, start, start + 1).find((e) => e.series === cut.id && e.start === start) ?? nextOn(s, cut, start) ?? cut
}

/** Those of a series that were changed by themselves. */
const changedOf = (events: CalEvent[], series: Id): CalEvent[] => events.filter((e) => e.id.startsWith(`${series}@`) && linkOf(e.id)?.series === series)

/** The next time it comes that is not over, for one that comes back; the event itself for one that comes once and is still to come. */
export function nextOn(s: Cal, e: CalEvent, now: Epoch): EventOn | null {
  const tz = s.settings.calendar.tz
  const r = ruleOf(e, tz)
  if (!r) return e.end > now ? e : null
  const changed = changedOf(s.calendar.events, e.id)
  const own = new Set(changed.map((x) => x.id))
  const soonest = changed.filter((x) => x.end > now).sort((a, b) => a.start - b.start)[0]
  for (const day of daysFrom(r.repeat, r.first, addDays(dayAt(now, tz), -r.at.over), r.until)) {
    if (r.skip.has(day) || own.has(onId(e.id, day))) continue
    const x = made(e, day, tz)
    if (x.end <= now) continue
    return soonest && soonest.start <= x.start ? placed(soonest, new Map([[e.id, e]])) : x
  }
  return soonest ? placed(soonest, new Map([[e.id, e]])) : null
}

// ---- Written down, and changed ----

/** So many minutes ahead it rings, as an event keeps it: null never, a week at most. */
export const leadOf = (min: number | null): number | null => (min === null || !Number.isFinite(min) || min < 0 ? null : Math.min(7 * 1440, Math.round(min)))
/** An event lasts a day at most, and ends after it begins. */
export function validSpan(start: unknown, end: unknown): boolean {
  return typeof start === 'number' && typeof end === 'number' && Number.isFinite(start) && Number.isFinite(end) && end > start && end - start <= DAY_MS
}
/** Told how many times, so many at most. */
export const TIMES_MAX = 500
/** The day of the last of so many. */
function lastOf(repeat: ChoreRepeat, first: string, times: number): string {
  let [day, n] = [first, Math.min(TIMES_MAX, Math.max(1, Math.round(times) || 1))]
  for (const x of daysFrom(repeat, first, first, null)) {
    day = x
    if (--n <= 0) break
  }
  return day
}

/** Which of a series a change is for: this one alone, it and what comes after it, or all of them. */
export type Reach = 'one' | 'later' | 'all'
export interface EventPatch {
  title?: string
  start?: Epoch
  end?: Epoch
  note?: string
  /** The task it holds time for: one of a series may, a series never does. */
  entryId?: Id | null
  /** 'default' is as the settings have it. */
  remindMin?: number | null | 'default'
  repeat?: ChoreRepeat | null
  until?: string | null
  /** So many times from there on; it is kept as the day of the last. */
  times?: number
}
interface Env { tz: string; now: Epoch; newId: () => Id }

/** Without what is not there, so two copies of one event read alike. */
function tidy(e: CalEvent): CalEvent {
  const { note, until, skip, ...rest } = e
  if (rest.remindMin === undefined) delete rest.remindMin
  if (rest.tz === undefined) delete rest.tz
  if (rest.repeat === undefined) delete rest.repeat
  return { ...rest, ...(note ? { note } : {}), ...(until ? { until } : {}), ...(skip?.length ? { skip } : {}) }
}
/** An event that comes once, without what makes one come back. */
const once = ({ repeat: _r, tz: _t, until: _u, skip: _s, series: _i, day: _d, ...e }: EventOn): CalEvent => e
const SAYS = ['title', 'start', 'end', 'note', 'entryId', 'remindMin', 'repeat', 'tz', 'until', 'skip'] as const
const says = (e: CalEvent) => SAYS.map((k) => e[k] ?? (k === 'remindMin' && e[k] === undefined ? 'default' : null))
/** Any change counts: a merge goes by which copy has the higher number, and the feed's readers look again. Your hand is on it now. */
const touched = (was: CalEvent, is: CalEvent): CalEvent => tidy({ ...is, origin: 'user', seq: sameValue(says(was), says(is)) ? was.seq : was.seq + 1 })

/** Its words as a change has them. */
function written(e: CalEvent, p: EventPatch): CalEvent {
  const next = { ...e }
  if (p.title?.trim()) next.title = cut(p.title.trim(), 160)
  if (p.note !== undefined) next.note = cut(p.note.trim(), 400) || undefined
  if (p.remindMin === 'default') delete next.remindMin
  else if (p.remindMin !== undefined) next.remindMin = leadOf(p.remindMin)
  return next
}

/** An event made to come back, from its own day on; where that is none of the days, from the first that is one. */
function serial(e: CalEvent, raw: ChoreRepeat, p: Pick<EventPatch, 'until' | 'times'>, tz: string): CalEvent {
  const own = dayAt(e.start, tz)
  const { repeat, day } = firstFrom(cleanRepeat(raw)!, own)
  const at = clockIn(e.start, e.end, tz)
  const last = p.times ? lastOf(repeat, day, p.times) : cleanDay(p.until)
  return {
    ...e, repeat, tz, ...(day === own ? {} : { start: momentAt(day, at.min, tz), end: momentAt(addDays(day, at.over), at.endMin, tz) }),
    until: last && last < day ? day : last, skip: null,
  }
}

/** A new event, once or coming back; null for one there cannot be. */
export function newEvent(e: Omit<CalEvent, 'seq' | 'repeat' | 'until' | 'tz' | 'skip'>, p: Pick<EventPatch, 'repeat' | 'until' | 'times'>, tz: string): CalEvent | null {
  if (!e.title || !validSpan(e.start, e.end)) return null
  const it = { ...e, seq: 0 }
  return tidy(p.repeat && cleanRepeat(p.repeat) && e.entryId === null && cleanDay(dayAt(e.start, tz)) ? serial(it, p.repeat, p, tz) : it)
}

const sameRule = (a: ChoreRepeat, b: ChoreRepeat) => repeatText(a) === repeatText(b)
const monthDay = (day: string, on: number): string => {
  const last = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate()
  return `${day.slice(0, 8)}${String(Math.min(on, last)).padStart(2, '0')}`
}
/** The same rule for a series one of whose days went so many days along, to `to`. */
function shifted(r: ChoreRepeat, by: number, to: string): ChoreRepeat {
  if (r.every === 'day') return r
  if (r.every === 'week') return { ...r, days: r.days.map((d) => (((d + by) % 7) + 7) % 7).sort() }
  // On the last day of the month, whichever that is, it stays there when it goes to another month's.
  return { ...r, day: r.day === 31 && addDays(to, 1).endsWith('-01') ? 31 : Number(to.slice(8)) }
}

/** The series as it goes on without some of its days; nothing where none is left. */
function without(e: CalEvent, p: { until?: string; skip?: string[] }, tz: string): CalEvent[] {
  const r = ruleOf(e, tz)!
  const next = { ...e, until: p.until ?? e.until, skip: (p.skip ?? e.skip ?? []).filter((d) => !p.until || d <= p.until) }
  const off = new Set(next.skip)
  for (const day of daysFrom(r.repeat, r.first, r.first, cleanDay(next.until))) if (!off.has(day)) return [touched(e, next)]
  return []
}

/**
 * The events after a change to one of them, or null where it is refused. `id` is an event's or that of a series on a day.
 * Of a series, `later` ends it the day before and begins another with the change, so what has been stays as it was, and
 * `all` changes the series itself. What was changed by itself follows in what it still had from the series and keeps what
 * is its own. A new time is told as this one's: the others go along by as many days, to the same time of theirs.
 */
export function changeEvents(events: CalEvent[], id: Id, p: EventPatch, scope: Reach | undefined, env: Env): CalEvent[] | null {
  const { tz, now } = env
  const own = events.find((e) => e.id === id)
  const link = linkOf(id)
  const root = own && ruleOf(own, tz) ? own : link && events.find((e) => e.id === link.series && ruleOf(e, tz))
  const swap = (x: CalEvent, to: CalEvent[]) => events.flatMap((e) => (e === x ? to : [e]))
  const timed = p.start !== undefined || p.end !== undefined
  const again = p.repeat ? cleanRepeat(p.repeat) : null

  if (!root) {
    if (!own) return null
    const next = { ...written(own, p), start: p.start ?? own.start, end: p.end ?? own.end, entryId: p.entryId === undefined ? own.entryId : p.entryId }
    if (!validSpan(next.start, next.end)) return null
    if (again && next.entryId === null && cleanDay(dayAt(next.start, tz))) return swap(own, [touched(own, serial(next, again, p, tz))])
    return swap(own, [touched(own, p.repeat === null && own.repeat ? { ...next, repeat: null } : next)])
  }

  const rule = ruleOf(root, tz)!
  const day = link && root !== own ? link.day : rule.first
  const mine = root === own ? events.find((e) => e.id === onId(root.id, day)) : own
  const on = mine ?? (root === own || (!rule.skip.has(day) && isDay(rule, day)) ? made(root, day, tz) : null)
  if (!on) return null
  const [start, end] = [p.start ?? on.start, p.end ?? on.end]
  if (timed && !validSpan(start, end)) return null
  const said = scope ?? (root === own ? 'all' : 'one')
  // From the first one on is all of them.
  const reach = said === 'later' && day === rule.first ? 'all' : said

  if (reach === 'one' || (reach === 'later' && p.repeat === null)) {
    // One of a series on its own has nothing to say of how often. From here on no more: this is the last.
    const list = reach === 'one' ? events : events.flatMap((e) => (e === root ? without(root, { until: day }, tz) : e !== mine && isAfter(e, root.id, day) && !stays(e, now) ? [] : [e]))
    const was = mine ?? { ...once(on), id: onId(root.id, day), createdAt: now, seq: 0 }
    const next = touched(was, { ...written(was, p), start, end, entryId: p.entryId === undefined ? was.entryId : p.entryId })
    const rest = list.filter((e) => e !== mine)
    return sameOne(next, made(root, day, tz)) ? rest : mine ? list.map((e) => (e === mine ? next : e)) : [...rest, next]
  }

  // All of it once: this one is what stays, as it is.
  if (p.repeat === null) {
    const words = mine ? { title: mine.title, note: mine.note, remindMin: mine.remindMin } : {}
    return events.flatMap((e) => (e === root ? [touched(root, { ...written({ ...root, ...words }, p), start, end, repeat: null, tz: undefined, until: null, skip: null })] : linkOf(e.id)?.series === root.id ? [] : [e]))
  }

  // Only how long it goes on: nothing to begin anew for.
  const onlyEnd = !timed && !again && p.title === undefined && p.note === undefined && p.remindMin === undefined
  const all = reach === 'all' || onlyEnd
  const by = timed ? daysBetween(day, dayAt(start, tz)) : 0
  const typed = again && !sameRule(again, rule.repeat) ? again : null
  const from = addDays(all ? rule.first : day, by)
  let [repeat, first] = [typed ?? (by ? shifted(rule.repeat, by, dayAt(start, tz)) : rule.repeat), from]
  if (typed) ({ repeat, day: first } = firstFrom(typed, from))
  else if (by) {
    if (repeat.every === 'month') first = monthDay(from, repeat.day)
    if (repeat.every !== 'day' && repeat.n > 1) repeat = { ...repeat, from: first }
  }
  const last = p.until !== undefined ? cleanDay(p.until) : p.times ? lastOf(repeat, onlyEnd ? day : first, p.times) : rule.until && addDays(rule.until, by)
  const until = last && last < first ? first : last
  /** Where one of its days is now; null for one that is none any more. */
  const along = (d: string): string | null => {
    const x = by && repeat.every === 'month' && !typed ? monthDay(addDays(d, by), repeat.day) : addDays(d, by)
    return isDay({ repeat, first, until }, x) ? x : null
  }
  const at = timed ? clockIn(start, end, tz) : rule.at
  const moved = timed || typed || !all
  const name = cutId(root.id, day)
  const next: CalEvent = {
    ...written(root, p), repeat, until,
    ...(moved ? { tz, ...(timed && first === dayAt(start, tz) ? { start, end } : { start: momentAt(first, at.min, tz), end: momentAt(addDays(first, at.over), at.endMin, tz) }) } : {}),
    skip: (root.skip ?? []).flatMap((d) => (all || d >= day ? along(d) ?? [] : [])),
    // Named by the day it was cut at, so two devices that did the same made one.
    ...(all ? {} : { id: events.some((e) => e.id === name) ? env.newId() : name, origin: 'user' as const, createdAt: now, seq: 0 }),
  }
  const out = events.flatMap((e) => {
    if (e === root) return all ? [touched(root, next)] : without(root, { until: addDays(day, -1) }, tz)
    const l = linkOf(e.id)
    if (l?.series !== root.id || (!all && l.day < day)) return [e]
    const d = along(l.day)
    if (!d) return stays(e, now) ? [e] : []
    const [was, is] = [made(root, l.day, tz), made(next, d, tz)]
    const y = { ...e, id: is.id }
    const here = l.day === day
    if ((here && p.title !== undefined) || e.title === was.title) y.title = is.title
    if ((here && p.note !== undefined) || (e.note ?? '') === (was.note ?? '')) y.note = is.note
    if ((here && p.remindMin !== undefined) || e.remindMin === was.remindMin) {
      if (is.remindMin === undefined) delete y.remindMin
      else y.remindMin = is.remindMin
    }
    if ((here && timed) || (e.start === was.start && e.end === was.end)) Object.assign(y, { start: is.start, end: is.end })
    return sameOne(y, is) ? [] : e.id === y.id && sameValue(says(e), says(y)) ? [e] : [touched(e, y)]
  })
  return all ? out : [...out, tidy(next)]
}

/** One that is over, or holds time for a task, stays when its series goes: it was. */
const stays = (e: CalEvent, now: Epoch) => e.end <= now || e.entryId !== null
const isAfter = (e: CalEvent, series: Id, day: string) => ((l) => l?.series === series && l.day > day)(linkOf(e.id))
/** Just what the series would have there, so there is nothing to keep of it. */
const sameOne = (e: CalEvent, is: CalEvent) => e.entryId === null && e.title === is.title && e.start === is.start && e.end === is.end && (e.note ?? '') === (is.note ?? '') && e.remindMin === is.remindMin

/** The events without this one; of a series this one alone, it and what comes after, or all of it. `bare`: only what is kept under the id, for undo. */
export function dropEvents(events: CalEvent[], id: Id, scope: Reach | undefined, tz: string, bare = false): CalEvent[] {
  const own = events.find((e) => e.id === id)
  const link = linkOf(id)
  const root = own && ruleOf(own, tz) ? own : link && events.find((e) => e.id === link.series && ruleOf(e, tz))
  if (bare || !root) return own ? events.filter((e) => e !== own) : events
  const rule = ruleOf(root, tz)!
  const day = link && root !== own ? link.day : rule.first
  const reach = scope ?? (root === own ? 'all' : 'one')
  if (reach === 'one') return events.flatMap((e) => (e === root ? without(root, { skip: [...new Set([...rule.skip, day])].sort() }, tz) : e.id === onId(root.id, day) ? [] : [e]))
  const all = reach === 'all' || day === rule.first
  return events.flatMap((e) => (e === root ? (all ? [] : without(root, { until: addDays(day, -1) }, tz)) : linkOf(e.id)?.series === root.id && (all || linkOf(e.id)!.day >= day) ? [] : [e]))
}

/** An event put back as it was, under its own id: what undo has of it. Null for one there cannot be. */
export function putEvent(events: CalEvent[], raw: Partial<CalEvent> & { id: Id }, env: Env): CalEvent[] | null {
  const had = events.find((e) => e.id === raw.id)
  const title = typeof raw.title === 'string' ? cut(raw.title.trim(), 160) : ''
  if (typeof raw.id !== 'string' || !raw.id || !title || !validSpan(raw.start, raw.end)) return null
  const entryId = raw.entryId ?? null
  const repeat = entryId === null ? cleanRepeat(raw.repeat) : null
  const is = tidy({
    id: raw.id, title, origin: raw.origin === 'clerk' ? 'clerk' : 'user', entryId, start: raw.start!, end: raw.end!, createdAt: had?.createdAt ?? env.now, seq: had?.seq ?? 0,
    note: cut(raw.note?.trim(), 400) || undefined, ...(raw.remindMin === undefined ? {} : { remindMin: leadOf(raw.remindMin) }),
    ...(repeat ? { repeat, tz: raw.tz || env.tz, until: cleanDay(raw.until), skip: (Array.isArray(raw.skip) ? raw.skip : []).filter((d) => cleanDay(d)) }
      // Said to come back no more, never just left out: that is what an app that knows nothing of it does.
      : had?.repeat !== undefined ? { repeat: null } : {}),
  })
  return had ? events.map((e) => (e === had ? { ...touched(had, is), origin: is.origin } : e)) : [...events, is]
}

// ---- Two copies of it ----

/** When it is, with all that says how it comes back: what two copies changed of that is one of them, never a bit of both. */
const WHEN = ['start', 'end', 'repeat', 'tz', 'until'] as const
/** One event two copies have, from what they last had in common. Of a series each says what it changed, and its days off are a list. */
export function mergeEvent(mine: CalEvent, theirs: CalEvent, was?: CalEvent): CalEvent {
  const later = mine.seq >= theirs.seq ? mine : theirs
  if (!was?.id || sameValue(mine, theirs)) return later
  const when = (e: CalEvent) => WHEN.map((k) => e[k] ?? null)
  const [here, there] = [mine, theirs].map((e) => !sameValue(when(e), when(was)))
  const from = here && there ? later : here ? mine : theirs
  const days = (v: unknown) => (Array.isArray(v) ? v : []) as string[]
  const out = {
    ...threeWay(was, mine, theirs, (key, w, m, t) => (key === 'skip' ? threeWayList(days(w), days(m), days(t), (d) => d).sort() : later === mine ? m : t)),
    ...Object.fromEntries(WHEN.map((k) => [k, from[k]])),
  } as CalEvent
  const is = tidy({ ...out, seq: later.seq })
  // Neither of the two: it is told on as another one again.
  return sameValue(says(is), says(mine)) || sameValue(says(is), says(theirs)) ? is : { ...is, seq: later.seq + 1 }
}

/** Another copy's, out of which an app from before series has taken that it comes back: what this copy knows of that stands. */
export function withSeries(theirs: CalEvent, mine: CalEvent | undefined): CalEvent {
  if (theirs.repeat !== undefined || mine?.repeat === undefined) return theirs
  return tidy({ ...theirs, repeat: mine.repeat, tz: mine.tz, until: mine.until, skip: mine.skip })
}

// ---- In words ----

/** "every weekday", "every month on the 1st, until Jan 10"; '' for one that comes once. */
export function comesText(e: Pick<CalEvent, 'repeat' | 'until'>, today: string): string {
  const repeat = cleanRepeat(e.repeat)
  if (!repeat) return ''
  const last = cleanDay(e.until)
  return `${small(repeatText(repeat))}${last ? `, until ${midway(last, today)}` : ''}`
}
const small = (t: string) => t[0].toLowerCase() + t.slice(1)
/** A day in the middle of a sentence: "today", "Sunday", "Jan 10". */
const midway = (day: string, today: string) => dayText(day, today).replace(/^To(?=day|morrow)/, 'to')

/** How often an event comes and until when, read. `min`: its time of the day, where the words had one. */
export interface Often { repeat: ChoreRepeat | null; until?: string | null; times?: number; min?: number }
const UNTIL = /^(.+?)[\s,]+(?:until|till|til|through|ending|ends)(?: on)?\s+((?:(?!\s(?:until|till|til|through|ending|ends)\s).)+)$/i
const TIMES = /[\s,]+(?:for )?(\d{1,3}) times$/i
const ONCE = /^(?:once|one[ -]time|just once|does not repeat|never|no|none|off|stop|not again)$/i

/** What stands behind how often: "every Monday until March 5", "weekdays, 10 times". Words that name no day stay where they are. */
function endOf(text: string, from: Epoch, tz: string): { rest: string; until?: string; times?: number } {
  const n = TIMES.exec(text)
  if (n && Number(n[1]) > 0) return { rest: text.slice(0, n.index).trim(), times: Math.min(TIMES_MAX, Number(n[1])) }
  const u = UNTIL.exec(text)
  if (u && /^(?:forever|further notice)$/i.test(u[2])) return { rest: u[1].trim() }
  const day = u && (cleanDay(u[2].trim()) ?? momentOf(u[2], from, tz)?.day)
  return day ? { rest: u[1].trim(), until: day } : { rest: text }
}

const often = (x: RepeatLine, { until, times }: { until?: string; times?: number }): Often => ({ repeat: x.repeat, ...(until ? { until } : {}), ...(times ? { times } : {}), ...(x.min === null ? {} : { min: x.min }) })

/**
 * How often, typed into a box of its own beside an event: "every friday", "weekdays at 9:30", "every 2 weeks until March 5",
 * "monthly, 10 times", "once". Undefined where it cannot be read. `start`: when the event is, whose day "monthly" goes by.
 */
export function eventOften(text: string, start: Epoch, tz: string): Often | undefined {
  const all = text.replace(/\s+/g, ' ').trim().replace(/^(?:repeats?|comes back) /i, '')
  if (!all || ONCE.test(all)) return { repeat: null }
  const from = epochOf({ day: dayAt(start, tz), min: 0 }, tz)
  const ends = endOf(all, from, tz)
  const x = [ends.rest, `every ${ends.rest}`, `on ${ends.rest}`].map((w) => repeatLine(`x ${w}`, from, tz)).find((r) => r?.title === 'x')
  return x ? often(x, ends) : undefined
}

/** An event written in one line, for one that comes back: "standup every weekday at 9:30", "rent every month on the 1st until June 30". Null for any other. */
export function eventLine(text: string, now: Epoch, tz: string): (Often & { title: string; day: string }) | null {
  const ends = endOf(text.replace(/\s+/g, ' ').trim(), now, tz)
  const x = repeatLine(ends.rest, now, tz)
  return x && { title: x.title, day: x.day, ...often(x, ends) }
}

/** The ways an event most often comes, by its own day, as they are typed. */
export function oftenPicks(start: Epoch, tz: string): string[] {
  const day = dayAt(start, tz)
  const [name, date] = [['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][weekdayOf(day)], Number(day.slice(8))]
  // The 31st, and the last day of a shorter month, are the last day of every month; the 29th of a longer one is the 29th.
  const on = addDays(day, 1).slice(8) === '01' ? 'the last day' : `the ${date}${['th', 'st', 'nd', 'rd'][date % 10 > 3 || (date > 10 && date < 14) ? 0 : date % 10]}`
  return ['every day', 'weekdays', `every ${name}`, `every other ${name}`, `every month on ${on}`, 'every year']
}

/** "Monday at 9:30 AM", "Jan 14 at 9:30 AM": one of a series, told from the others. */
export const dayOfOne = (e: Pick<CalEvent, 'start'>, now: Epoch, tz: string): string => `${midway(dayAt(e.start, tz), dayAt(now, tz))} at ${clockText(e.start, tz)}`
