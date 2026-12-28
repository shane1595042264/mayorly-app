import { birthdayIndex, birthdaysOn } from './birthdays'
import { eventAt, eventsIn } from './calevents'
import { addDays } from './chores'
import { cut } from './format'
import type { Entry, Epoch, Id, MayorlyState } from './model'
import { comings, dayBy, firstFrom, repeatLine, type RepeatLine } from './repeats'
import { clockText, dayAt, epochOf, momentOf, whenLine, type WhenLine } from './when'
import { DAY_LAST, wallClock } from './zone'

// What rings, and when: something you asked to be reminded of, a task before the time it is due, an event of the calendar
// before it begins, the day's own in the morning, and a planned session as it begins where that is on. Worked out from the
// account and nothing else, so a computer that rings it now and a phone that has to have it written down hours ahead mean
// the same. What has rung already is each device's own to know (main/reminders.ts): the account never keeps it.

export type RingKind = 'remind' | 'due' | 'event' | 'day' | 'plan'
export interface Ring {
  /** The same thing at the same time has the same name on every device. */
  id: string
  kind: RingKind
  /** When it rings. */
  at: Epoch
  /** What it is about happens then: the event begins, the task is due. */
  when: Epoch
  title: string
  /** The task or the event, where there is one. */
  of: Id | null
  /** The second line: "in 10 minutes, 3 PM". */
  says: string
  /** It has rung before and nobody answered: when it first did. */
  first?: Epoch
}
/** So many times more, where it rings until it is answered: a phone has room for so few, and past that it is only noise. */
export const AGAIN_MOST = 3

const MIN = 60_000
const DAY = 86_400_000
/** So near to when it was written that a word ahead of it would come at once: it rings on the minute instead. */
const NEAR_MS = 60_000

/** "in 10 minutes", "now", "in 1 hour". */
const ahead = (ms: number) => {
  const min = Math.round(ms / MIN)
  return min < 1 ? 'Now' : min < 60 ? `In ${min} ${min === 1 ? 'minute' : 'minutes'}` : min % 60 ? `In ${Math.floor(min / 60)} h ${min % 60} min` : `In ${min / 60} ${min === 60 ? 'hour' : 'hours'}`
}
/** A due with no time is the whole day: 23:59, as every box writes it. */
const timed = (due: Epoch, tz: string) => wallClock(due, tz).minutes !== DAY_LAST

/** What is said of a day in the morning; null for one with nothing on it. `titles` in the order they matter. */
export function dayAhead(s: MayorlyState, day: string): { late: string[]; due: string[]; events: string[]; birthdays: string[] } {
  const tz = s.settings.calendar.tz
  const [from, to] = [epochOf({ day, min: 0 }, tz), epochOf({ day: addDays(day, 1), min: 0 }, tz)]
  // One that comes back is, on a later day, for the latest of its days by then.
  const open = s.entries.filter((e) => e.doneAt === null && e.due).map((e) => (e.repeat ? { title: e.title, due: epochOf({ day: dayBy(e, day, tz)!, min: wallClock(e.due!, tz).minutes }, tz) } : { title: e.title, due: e.due! }))
  const [y, m, d] = day.split('-').map(Number)
  const outside = s.calendar.external.filter((x) => x.allDay && !x.free && x.start < to && x.end > from)
  return {
    late: open.filter((e) => e.due! < from).sort((a, b) => a.due! - b.due!).map((e) => e.title),
    due: open.filter((e) => e.due! >= from && e.due! < to).sort((a, b) => a.due! - b.due!).map((e) => e.title),
    events: outside.map((x) => x.title),
    birthdays: birthdaysOn(birthdayIndex(s.birthdays), y, m, d),
  }
}

/** "Letter", "Letter and Form", "Letter, Form and 3 more". */
export const names = (xs: string[], most = 2) => (xs.length <= 1 ? xs[0] ?? '' : xs.length <= most ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : `${xs.slice(0, most).join(', ')} and ${xs.length - most} more`)

/** All that rings after `from` and by `to`, in order. `at`: the moment the account is looked at, for what is late by then. */
export function ringsOf(s: MayorlyState, from: Epoch, to: Epoch): Ring[] {
  const r = s.settings.reminders
  if (!r?.on || to <= from) return []
  const tz = s.settings.calendar.tz
  const out: Ring[] = []
  const put = (kind: RingKind, at: Epoch, when: Epoch, title: string, of: Id | null, says: string, first?: Epoch) => {
    if (at > from && at <= to) out.push({ id: `${kind}:${of ?? dayAt(when, tz)}:${at}`, kind, at, when, title: cut(title, 160), of, says, ...(first ? { first } : {}) })
  }
  /** A task's own, and again for as long as nobody has answered it anywhere. */
  const task = (e: Entry, kind: 'remind' | 'due', at: Epoch, when: Epoch, says: string) => {
    put(kind, at, when, e.title, e.id, says)
    if (!r.again || (e.heard && e.heard >= at)) return
    for (let i = 1; i <= AGAIN_MOST; i++) {
      const next = at + i * r.again * MIN
      put(kind, next, when, e.title, e.id, kind === 'remind' ? `Again, from ${clockText(at, tz)}` : next <= when ? `Again: due ${ahead(when - next).toLowerCase()}, ${clockText(when, tz)}` : `Again: it was due at ${clockText(when, tz)}`, at)
    }
  }
  for (const e of s.entries) {
    if (e.doneAt !== null) continue
    // One that comes back rings on each of its days, cleared by then or not: a phone has to know them ahead.
    for (const x of e.repeat ? comings(e, to, tz) : [e]) {
      const due = x.due && timed(x.due, tz) ? x.due : null
      // Asked for by hand, it stands for the word before the due as well.
      if (x.remindAt) task(e, 'remind', x.remindAt, x.remindAt, due && due > x.remindAt ? `Due ${clockText(due, tz)}` : x.due && !due && dayAt(x.due, tz) > dayAt(x.remindAt, tz) ? 'You asked to be reminded' : clockText(x.remindAt, tz))
      else if (due && r.dueMin !== null) {
        const early = due - r.dueMin * MIN
        const at = early <= e.createdAt + NEAR_MS ? due : early
        task(e, 'due', at, due, at === due ? `Due now, ${clockText(due, tz)}` : `Due ${ahead(due - at).toLowerCase()}, ${clockText(due, tz)}`)
      }
    }
  }
  const events = new Set<string>()
  const event = (id: Id, title: string, start: Epoch, lead: number, made: Epoch) => {
    // The same one out of two calendars is one.
    const same = `${start}:${title.toLowerCase()}`
    if (events.has(same)) return
    events.add(same)
    const early = start - lead * MIN
    const at = early <= made + NEAR_MS ? start : early
    put('event', at, start, title, id, at === start ? `Now, ${clockText(start, tz)}` : `${ahead(start - at)}, ${clockText(start, tz)}`)
  }
  // One that comes back rings each time it comes, as far ahead as somebody asks: a phone has to know them all. It is looked
  // for as long before it as it may ring, since it may begin after `to`.
  const lead = (x: { remindMin?: number | null }) => (x.remindMin === undefined ? r.eventMin : x.remindMin)
  const longest = Math.max(0, ...s.calendar.events.map((x) => lead(x) ?? 0))
  for (const x of eventsIn(s, from - DAY, to + longest * MIN + 1)) {
    if (x.entryId) {
      // A task you put at a time yourself.
      if (s.entries.some((e) => e.id === x.entryId && e.doneAt === null) && (x.remindMin != null || (x.remindMin === undefined && r.plan))) put('plan', x.start - (x.remindMin ?? 0) * MIN, x.start, x.title, x.entryId, `Planned for ${clockText(x.start, tz)}`)
      continue
    }
    const early = lead(x)
    if (early !== null) event(x.id, x.title, x.start, early, x.createdAt)
  }
  if (r.outside && r.eventMin !== null) for (const x of s.calendar.external) if (!x.allDay && !x.free) event(x.id, x.title, x.start, r.eventMin, 0)
  if (r.plan) {
    const blocks = [...s.calendar.blocks].sort((a, b) => a.start - b.start)
    blocks.forEach((b, i) => {
      // The next piece of what runs already is no beginning, and one that is there only for the desk is no plan.
      if (b.pulled || (blocks[i - 1]?.entryId === b.entryId && blocks[i - 1].end >= b.start)) return
      const e = s.entries.find((x) => x.id === b.entryId && x.doneAt === null)
      if (e) put('plan', b.start, b.start, e.title, e.id, `Planned for now, ${clockText(b.start, tz)}`)
    })
  }
  if (r.morningMin !== null) {
    for (let day = dayAt(from, tz), i = 0; i < 40; day = addDays(day, 1), i++) {
      const at = epochOf({ day, min: r.morningMin }, tz)
      if (at > to) break
      const { late, due, events: all, birthdays } = dayAhead(s, day)
      if (!due.length && !late.length && !all.length && !birthdays.length) continue
      const parts = [
        due.length ? `Due today: ${names(due)}` : '', late.length ? `${late.length === 1 ? `Past due: ${late[0]}` : `${late.length} past due`}` : '',
        birthdays.length ? `Birthday: ${names(birthdays)}` : '', all.length ? names(all) : '',
      ].filter(Boolean)
      put('day', at, at, 'Your day', null, parts.join('. '))
    }
  }
  return out.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
}

/** So long an event's word stands with nobody to answer it: five minutes past its beginning. The rest stand until they are answered, an hour at most. */
export const ringGoes = (r: Ring): Epoch => (r.kind === 'event' ? r.when + 5 * MIN : r.at + 60 * MIN)

/** An answer to it counts on every device, and is worth keeping: it would ring again. */
export const ringsAgain = (s: MayorlyState, r: Pick<Ring, 'kind' | 'of'>): boolean => !!s.settings.reminders.again && r.of !== null && (r.kind === 'remind' || r.kind === 'due')

/** Whether it is still worth saying: the task is open, the event still there and at that time. */
export function ringStands(s: MayorlyState, r: Ring): boolean {
  if (r.kind === 'event') return (r.of !== null && eventAt(s, r.of)?.start === r.when) || s.calendar.external.some((x) => x.id === r.of && x.start === r.when)
  return r.of === null || s.entries.some((e) => e.id === r.of && e.doneAt === null && !(r.first && e.heard && e.heard >= r.first))
}

/** What "remind me ..." comes to: a task and the moment it rings. */
export interface ReminderLine extends WhenLine { remindAt: Epoch | null }

const ASKED = /^(?:(?:please|hey|ok(?:ay)?|can you|could you|will you)[\s,]+)*(?:remind me|set (?:me )?(?:a |up a )?reminder|(?:new )?reminder|don['\u2019]?t let me forget|make sure i(?: do)?n['\u2019]?t forget)\b[\s,:-]*/i
const TO = /^(?:to|about|that i(?: have to| need to| should| must)?|that|of|for)\s+/i

/** What is to be done again and again, out of the words after "remind me": "to stretch every morning", "every Friday at 5 to send the hours". */
function everySaid(rest: string, now: Epoch, tz: string): RepeatLine | null {
  if (TO.test(rest)) return repeatLine(rest.replace(TO, ''), now, tz)
  for (const m of rest.matchAll(/\s(?:to|about|that)\s/gi)) {
    const [front, back] = [rest.slice(0, m.index), rest.slice(m.index! + m[0].length).trim()]
    const read = back ? repeatLine(`x ${front}`, now, tz) : null
    if (read?.title.toLowerCase() === 'x') return { ...read, title: back }
  }
  return repeatLine(rest, now, tz)
}

/** A line that asks to be reminded, read; null for any other. "remind me to call mom at 5pm", "remind me at 5 to call mom", "in 20 minutes remind me to check the oven". */
export function reminderLine(text: string, now: Epoch, tz: string, morningMin: number | null): ReminderLine | null {
  const all = text.replace(/\s+/g, ' ').trim()
  const zh = /提醒我\s*/.exec(all)
  let rest = all
  if (zh) rest = `${all.slice(0, zh.index)} ${all.slice(zh.index + zh[0].length)}`.replace(/^\s*(?:请|麻烦)\s*/, '').trim()
  else {
    const asked = ASKED.exec(all)
    if (asked) rest = all.slice(asked[0].length)
    else {
      // The moment in front of it: "tomorrow at 9 remind me to ...".
      const mid = /^(.{2,40}?)[\s,]+remind me\s+(.+)$/i.exec(all)
      if (!mid || !momentOf(mid[1].replace(/^on\s+/i, ''), now, tz)) return null
      rest = `${mid[2].replace(TO, '')} ${/^(?:at|on|in|today|tomorrow|tonight|this|next)\b/i.test(mid[1]) ? mid[1] : `on ${mid[1]}`}`
    }
  }
  if (!/[\p{L}\p{N}]/u.test(rest)) return null
  const morning = (day: string): Epoch => {
    const at = epochOf({ day, min: morningMin ?? 9 * 60 }, tz)
    // Said in the middle of that very day: the next whole hour, half an hour off at least.
    return at > now ? at : Math.ceil((now + 30 * MIN) / (60 * MIN)) * 60 * MIN
  }
  const again = everySaid(rest, now, tz)
  if (again) {
    const { title, min, part, due, notBefore, said } = again
    const first = min ?? part ?? morningMin ?? 9 * 60
    // Its hour gone by today, it begins with the next.
    const { repeat, day: from } = epochOf({ day: again.day, min: first }, tz) > now ? again : firstFrom(again.repeat, addDays(again.day, 1))
    const at = epochOf({ day: from, min: first }, tz)
    if (min !== null || part !== null) return { title, repeat, said, remindAt: at, notBefore: at, due: epochOf({ day: from, min: null }, tz) }
    return { title, repeat, said, remindAt: at, ...(from === again.day ? { due, ...(notBefore ? { notBefore } : {}) } : { due: epochOf({ day: from, min: null }, tz), notBefore: epochOf({ day: from, min: null }, tz, 'start') }) }
  }
  let line: WhenLine | null = null
  if (TO.test(rest)) line = whenLine(rest.replace(TO, ''), now, tz)
  else {
    // The moment first: "at 5pm to call mom", "tomorrow about the form".
    for (const m of rest.matchAll(/\s(?:to|about|that)\s/gi)) {
      const [front, back] = [rest.slice(0, m.index), rest.slice(m.index! + m[0].length)]
      const words = /^(?:at|on|in|by|today|tomorrow|tonight|this|next|the|every)\b/i.test(front) ? front : `on ${front}`
      const read = whenLine(`x ${words}`, now, tz)
      if (read.said && read.title === 'x') { line = { ...read, title: back.trim() }; break }
    }
    line ??= whenLine(rest, now, tz)
  }
  if (!line.title) return null
  if (line.due === undefined && line.notBefore === undefined) return { ...line, remindAt: null }
  const by = line.due !== undefined && line.notBefore === undefined && dayAt(line.due, tz) > dayAt(now, tz)
  const at = line.due ?? line.notBefore!
  if (line.due === undefined || !timed(line.due, tz)) return { ...line, remindAt: morning(dayAt(at, tz)) }
  // By a time: half an hour ahead of it. At a time: then, and it is that day's from then on.
  if (by) return { ...line, remindAt: Math.max(now + MIN, line.due - 30 * MIN) }
  return { ...line, remindAt: line.due, notBefore: line.due, due: epochOf({ day: dayAt(line.due, tz), min: null }, tz) }
}

/** ", rings Fri 5 PM", for a box as the line is typed; '' for one that does not. */
export function ringSaid(remindAt: Epoch | null | undefined, now: Epoch, tz: string): string {
  if (!remindAt) return ''
  const [day, today] = [dayAt(remindAt, tz), dayAt(now, tz)]
  const name = day === today ? '' : day === addDays(today, 1) ? 'tomorrow ' : `${new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, weekday: 'short', month: 'short', day: 'numeric' }).format(remindAt)}, `
  return `, rings ${name}${clockText(remindAt, tz)}`
}

/** Moved to another day, what rings on the old one rings on the new, at its time. */
export const movedAlong = (e: Pick<Entry, 'remindAt'>, from: Epoch, to: Epoch, tz: string): Epoch | null | undefined =>
  e.remindAt && dayAt(from, tz) !== dayAt(to, tz) ? epochOf({ day: addDays(dayAt(e.remindAt, tz), Math.round((Date.parse(dayAt(to, tz)) - Date.parse(dayAt(from, tz))) / 86_400_000)), min: wallClock(e.remindAt, tz).minutes }, tz) : e.remindAt
