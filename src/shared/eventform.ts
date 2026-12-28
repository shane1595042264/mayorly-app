import { comesText, dayOfOne, eventAt, eventLine, eventOften, linkOf, oftenPicks, seriesOf, type EventOn, type EventPatch, type Reach } from '../core/calevents'
import { cleanDay, cleanRepeat } from '../core/chores'
import { dayText, repeatText } from '../core/chorewords'
import { cut } from '../core/format'
import type { CalEvent, ChoreRepeat, Epoch, Id, MayorlyState } from '../core/model'
import type { Action } from '../core/reducer'
import { firstFrom, OFTEN_HOW } from '../core/repeats'
import { sameValue } from '../core/same'
import { clockText, dayAt, epochOf } from '../core/when'
import { wallClock } from '../core/zone'

// An event as a form has it, on the deck and on the phone alike: how often it comes and until when, read as it is typed,
// what a change to it says, and which of a series it is for. Pure.

const HOUR = 3_600_000

/** When it stops: never, on a day, or after so many times, as the boxes have it. */
export interface Ends { kind: 'never' | 'day' | 'times'; day: string; times: string }
export interface EventForm { title: string; start: Epoch | null; end: Epoch | null; /** How often, in words; empty is once. */ often: string; ends: Ends }
/** What a form comes to: its boxes read, and what is wrong with them. */
export interface EventRead extends EventForm { repeat: ChoreRepeat | null; until: string | null; times?: number; oftenProblem: string | null }

export const NEVER_ENDS: Ends = { kind: 'never', day: '', times: '' }
/** How often an event comes, as its boxes begin. */
export const oftenBoxes = (e: Pick<CalEvent, 'repeat' | 'until'> | null): Pick<EventForm, 'often' | 'ends'> => {
  const until = e && cleanDay(e.until)
  return { often: e ? comesText({ repeat: e.repeat }, '2000-01-01') : '', ends: until ? { kind: 'day', day: until, times: '' } : NEVER_ENDS }
}

/**
 * The boxes read. A new one may be written in its title in one line, "standup every weekday at 9:30", as long as nothing is
 * in the box for how often; a time said there is when it begins, and it lasts as long as it did.
 */
export function readEvent(f: EventForm, now: Epoch, tz: string, fresh: boolean): EventRead {
  let { title, start, end } = f
  const long = start !== null && end !== null && end > start ? end - start : HOUR
  const line = fresh && !f.often.trim() ? eventLine(title, now, tz) : null
  const is = line ?? eventOften(f.often, start ?? now, tz)
  const to = (day: string, min: number) => { start = epochOf({ day, min }, tz); end = start + long }
  if (line) {
    title = line.title
    to(line.day, line.min ?? (start === null ? 9 * 60 : wallClock(start, tz).minutes))
  } else if (is?.min !== undefined && start !== null && is.min !== wallClock(start, tz).minutes) to(dayAt(start, tz), is.min)
  const n = Number(f.ends.times)
  const until = is?.until ?? (f.ends.kind === 'day' ? cleanDay(f.ends.day) : null)
  const times = is?.until ? undefined : is?.times ?? (f.ends.kind === 'times' && n > 0 ? n : undefined)
  const oftenProblem = !is ? `Say it as ${OFTEN_HOW}`
    : is.repeat && until && start !== null && until < firstFrom(is.repeat, dayAt(start, tz)).day ? 'It would end before its first time'
      : null
  return { ...f, title, start, end, repeat: is?.repeat ?? null, until: is?.repeat ? until : null, ...(is?.repeat && times ? { times } : {}), oftenProblem }
}

/** The same with what was read put into the boxes, so each says what it is. */
export const boxesOf = (r: EventRead): EventForm => ({
  title: r.title, start: r.start, end: r.end, often: r.repeat ? comesText({ repeat: r.repeat }, '2000-01-01') : r.often,
  ends: !r.repeat ? r.ends : r.until ? { kind: 'day', day: r.until, times: '' } : r.times ? { kind: 'times', day: '', times: String(r.times) } : NEVER_ENDS,
})

/** What is said under the box: "Comes back every Friday from Jan 1 at 9 AM, until Mar 5"; '' for one that comes once. */
export function oftenSays(r: EventRead, now: Epoch, tz: string): string {
  if (!r.repeat || r.start === null) return ''
  const today = dayAt(now, tz)
  const { day } = firstFrom(r.repeat, dayAt(r.start, tz))
  const from = dayText(day, today)
  return `Comes back ${comesText({ repeat: r.repeat, until: r.times ? null : r.until }, today)}${r.times ? `, ${r.times} times` : ''}. First ${/^To/.test(from) ? from.toLowerCase() : from} at ${clockText(r.start, tz)}`
}
export { oftenPicks }

/** What a saved form changes about an event: only that, so of a series the rest goes on as it was. */
export function eventPatch(was: EventOn, r: EventRead, note: string, remindMin: number | null | undefined, reach: Reach | undefined): EventPatch {
  const p: EventPatch = {}
  if (r.title.trim() !== was.title) p.title = r.title.trim()
  if (r.start !== was.start || r.end !== was.end) Object.assign(p, { start: r.start, end: r.end })
  if (note.trim() !== (was.note ?? '')) p.note = note.trim()
  if (remindMin !== was.remindMin) p.remindMin = remindMin === undefined ? 'default' : remindMin
  // One of them alone has no say in how often they come.
  if (reach === 'one') return p
  const had = cleanRepeat(was.repeat)
  if ((r.repeat || had) && repeatText(r.repeat) !== repeatText(had)) p.repeat = r.repeat
  if (r.repeat && r.times) p.times = r.times
  else if (r.repeat && r.until !== (cleanDay(was.until) ?? null)) p.until = r.until
  return p
}

// ---- One, it and the later ones, or all ----

export const REACHES: [Reach, string][] = [['one', 'This one'], ['later', 'This and later'], ['all', 'All of them']]

/** What was done to one of a series alone, by a drag or a key, which can be done to more of them. */
export interface Alone { id: Id; did: 'moved' | 'deleted' }

/** What it says of it, "Only Monday's was moved"; null once that is no longer so: undone, or done to all by now. */
export function aloneSays(s: MayorlyState, a: Alone, now: Epoch): string | null {
  const root = seriesOf(s, a.id)
  const link = linkOf(a.id)
  if (!root || !link) return null
  const { tz } = s.settings.calendar
  const title = root.title.length > 40 ? `${cut(root.title, 39).trimEnd()}…` : root.title
  if (a.did === 'deleted') return root.skip?.includes(link.day) ? `Only this ${title} was deleted, ${on(link.day, now, tz)}` : null
  const kept = s.calendar.events.find((e) => e.id === a.id)
  return kept ? `Only this ${title} was moved, to ${dayOfOne(kept, now, tz)}` : null
}
const on = (day: string, now: Epoch, tz: string) => ((t) => (/^To/.test(t) ? t.toLowerCase() : `${/^[A-Z][a-z]+day$/.test(t) ? 'on ' : ''}${t}`))(dayText(day, dayAt(now, tz)))

/** The same done to it and the later ones, or to all of them. */
export function alsoOthers(s: MayorlyState, a: Alone, scope: 'later' | 'all'): Action | null {
  if (a.did === 'deleted') return { type: 'calendar/event-delete', id: a.id, scope }
  const e = eventAt(s, a.id)
  return e && { type: 'calendar/event-update', id: a.id, scope, patch: { start: e.start, end: e.end } }
}

/** What puts a series back as it was: every event of it that is another one now under its own id, and what came along gone. */
export function eventsBack(was: CalEvent[], is: CalEvent[]): Action[] {
  const [had, has] = [was, is].map((list) => new Map(list.map((e) => [e.id, e])))
  const bare = (e: CalEvent) => { const { seq: _s, createdAt: _c, ...x } = e; return x }
  return [
    ...is.filter((e) => !had.has(e.id)).map((e): Action => ({ type: 'calendar/event-delete', id: e.id, bare: true })),
    ...was.filter((e) => !has.has(e.id) || !sameValue(bare(e), bare(has.get(e.id)!))).map((e): Action => ({ type: 'calendar/event-put', event: e })),
  ]
}

/** One change to a series and its way back, for a toast that has Undo: of what it changed alone, and only while that is as it left it. */
export function eventsUndo(was: CalEvent[], is: CalEvent[]): { still: (now: CalEvent[]) => boolean; back: (now: CalEvent[]) => Action[] } {
  const ids = new Set(eventsBack(was, is).map((a) => (a.type === 'calendar/event-put' ? a.event.id : a.type === 'calendar/event-delete' ? a.id : '')))
  const mine = (list: CalEvent[]) => list.filter((e) => ids.has(e.id))
  return { still: (now) => ids.size > 0 && !eventsBack(mine(is), mine(now)).length, back: (now) => eventsBack(mine(was), mine(now)) }
}

/** What was done to an event that comes back, for the word about undo: which of them it was. Null where the usual word says it. */
export function eventDid(a: Action, title: string, now: number, tz: string): string | null {
  if (a.type !== 'calendar/event-update' && a.type !== 'calendar/event-delete') return null
  const day = linkOf(a.id)?.day
  if (!day) return null
  const on = dayText(day, dayAt(now, tz))
  const which = a.scope === 'all' ? ', all of them' : a.scope === 'later' ? ` from ${on.replace(/^To/, 'to')} on` : `, ${on.replace(/^To/, 'to')}`
  return `${a.type === 'calendar/event-delete' ? 'Deleted' : 'Changed'}: ${title}${which}`
}
