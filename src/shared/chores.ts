import { addDays, choreComes, choreDue, choreFirst, choreNamed, choreOwed, choresOf, CHORES_CAP, cleanRepeat, weekdayOf, type Action, type Chore, type ChoreRepeat, type Id, type MayorlyState } from '../core/index'
import { choreLine, dayText, repeatText, type ChoreLine } from '../core/chorewords'

// Writing the chore list, the same in the deck's Chores tab and the phone's. How often a chore comes up is read and said by
// `core/chorewords.ts`.

export { choreLine, dayText, lateText, repeatText, WEEKDAYS, whenOf, type ChoreLine, type When } from '../core/chorewords'

// ---- Choosing one, on a screen ----

export type RepeatKind = 'once' | ChoreRepeat['every']
export const REPEAT_KINDS: { id: RepeatKind; label: string }[] = [{ id: 'once', label: 'One time' }, { id: 'day', label: 'Daily' }, { id: 'week', label: 'Weekly' }, { id: 'month', label: 'Monthly' }]
export const repeatKind = (r: ChoreRepeat | null | undefined): RepeatKind => r?.every ?? 'once'
/** The kind just picked, as it starts out: this day of the week, this day of the month. */
export const repeatOf = (kind: RepeatKind, today: string): ChoreRepeat | null =>
  kind === 'once' ? null : kind === 'day' ? { every: 'day', n: 1 } : kind === 'week' ? { every: 'week', n: 1, days: [weekdayOf(today)] } : { every: 'month', n: 1, day: Number(today.slice(8)) }
/** Another number of days, weeks or months; the week or the month it goes by is found anew. */
export const everyN = (r: ChoreRepeat, n: number): ChoreRepeat => cleanRepeat({ ...r, n, from: undefined }) ?? r
/** One of a week's days on or off. The last one stays on. */
export const turnDay = (r: Extract<ChoreRepeat, { every: 'week' }>, day: number): ChoreRepeat => cleanRepeat({ ...r, days: r.days.includes(day) ? r.days.filter((d) => d !== day) : [...r.days, day] }) ?? r
/** "3 days", "week". */
export const everyText = (r: ChoreRepeat): string => (r.n === 1 ? r.every : `${r.n} ${r.every}s`)

/** The day a chore comes up next, in a sentence: "on Sunday", "tomorrow"; '' for one that is on the list now. */
export function nextText(c: Pick<Chore, 'due' | 'off'>, today: string): string {
  const comes = choreComes(c)
  const day = comes && comes > today ? dayText(comes, today) : ''
  return day === 'Tomorrow' ? 'tomorrow' : day && `on ${day}`
}
/** What was just done, and when it is back, or how many of it are left to make up. */
export const doneText = (c: Chore, today: string): string =>
  ((next) => `Done: ${c.title}.${!c.repeat ? '' : next ? ` Next ${next}.` : ` ${choreOwed(c, today)} more to do.`}`)(nextText(c, today))

/** How often, in the middle of a sentence: "every other Sunday", "one time". */
export const oftenText = (c: Pick<Chore, 'repeat' | 'adds'>): string => ((t) => t[0].toLowerCase() + t.slice(1))(repeatText(c.repeat)) + (c.repeat && c.adds ? ', and missed ones add up' : '')
/** Where a line went that is a chore, after its name: "is a chore: every Friday". */
export const filedText = (c: Pick<Chore, 'repeat' | 'adds'>): string => (c.repeat ? `is a chore: ${oftenText(c)}` : 'is on the chore list')

/** What a missed one comes to, the two ways there are, in the words both screens use. */
export const MISSED: { adds: boolean; label: string; help: string }[] = [
  { adds: false, label: 'Once is enough', help: 'It stays on the list, marked overdue, until you do it. Doing it once makes up for every one you missed. For things like laundry: miss two weeks and it is still one load to do.' },
  { adds: true, label: 'Adds up', help: 'It stays on the list until you have done every one you missed. For things like one practice problem a week: miss two weeks and there are two to make up.' },
]
export const missedHelp = (adds: boolean): string => MISSED.find((x) => x.adds === adds)!.help

type Update = Omit<Extract<Action, { type: 'chore/update' }>, 'type' | 'id'>
const dayOf = (c: Chore): Update => ({ due: c.due ?? null, off: c.off ?? null })
/** Another day for a chore. One whose day has come is put off until then and still owed for the day it was for; one that comes up later is moved. */
export const dayFor = (c: Chore, day: string | null, today: string): Update => (c.due && c.due > today ? { due: day ?? today } : { off: day && day > today ? day : null })
/** Off the list until tomorrow, or onto it now if it comes up later: the change, what is said of it, and what takes it back. */
export function laterOf(c: Chore, today: string): { to: Update; back: Update; text: string } {
  const on = choreDue(c, today)
  return {
    to: dayFor(c, on ? addDays(today, 1) : today, today),
    back: dayOf(c), text: on ? `Not today: ${c.title}. Back tomorrow.` : `On the list now: ${c.title}.`,
  }
}
type Lists = Pick<MayorlyState, 'entries' | 'chores' | 'houseRules'>
/** What takes back a task that became a chore, or a chore that became a task, with what the clerk learned from it: told from the account before and after. */
export function movedBack(was: Lists, is: Lists): Action[] {
  const only = <T extends { id: Id }>(a: T[], b: T[]) => a.filter((x) => !b.some((y) => y.id === x.id)).map((x) => x.id)
  return [
    ...only(is.entries, was.entries).map((id): Action => ({ type: 'entry/delete', id })), ...only(was.entries, is.entries).map((id): Action => ({ type: 'entry/restore', id })),
    ...only(choresOf(is), choresOf(was)).map((id): Action => ({ type: 'chore/remove', id })), ...only(choresOf(was), choresOf(is)).map((id): Action => ({ type: 'chore/restore', id })),
    ...only(is.houseRules, was.houseRules).map((id): Action => ({ type: 'rule/delete', id })),
  ]
}

/** Nothing owed any more: a routine goes on from its next day, today where today is one, and one to do once has no day it was for. */
export function forgetOf(c: Chore, today: string): { to: Update; back: Update; text: string } {
  const to = { due: c.repeat ? choreFirst(c.repeat, today) : null }
  const next = c.repeat ? nextText(to, today) : ''
  return { to, back: dayOf(c), text: `Nothing is owed: ${c.title}.${next ? ` Next ${next}.` : ''}` }
}

// ---- The list ----

const TAKEN = 'That one is on the list already.'
const FULL = `The list holds ${CHORES_CAP}. Take some off first.`

/** What keeps a chore off the list under this name, in words; null when nothing does. `but` is the chore being given the name. */
export const choreRefused = (title: string, list: Chore[], but?: Id): string | null =>
  choreNamed(list, title, but) ? TAKEN : !but && list.length >= CHORES_CAP ? FULL : null

/** What a line begins with in a list copied from somewhere else: a bullet or a number, then a box, ticked or not. */
const MARK = /^\s*(?:(?:[-*+\u2022\u25e6\u25aa\u2023\u2043\u2013\u2014]|\d{1,3}[.)])\s+)?(?:(?:\[[ xX]?\]|[\u2610\u2611\u2612\u25a1\u2705\u2713\u2714]\ufe0f?)\s+)?/
/** A line across the page, or a bullet with nothing after it. */
const RULE = /^[-*+_=\u2022\u2013\u2014\s]*$/

/** Typed or pasted text as chores, one a line: what goes on the list, none twice, and what to say when something stays off. */
export function choresFrom(text: string, list: Chore[], today: string): { add: ChoreLine[]; note: string | null } {
  const has = new Set(list.map((c) => c.title.toLowerCase()))
  const many = isList(text)
  const lines = text.split(/\r?\n/).map((l) => (many ? (RULE.test(l) ? '' : l.replace(MARK, '')) : l)).filter((l) => l.trim()).map((l) => choreLine(l, today)).filter((l) => l.title)
  const fresh = lines.filter(({ title: t }) => !has.has(t.toLowerCase()) && !!has.add(t.toLowerCase()))
  const room = Math.max(0, CHORES_CAP - list.length)
  if (fresh.length > room) return { add: fresh.slice(0, room), note: FULL }
  if (lines.length > 0 && fresh.length === 0) return { add: [], note: lines.length === 1 ? TAKEN : 'Those are on the list already.' }
  return { add: fresh, note: null }
}

/** Whether pasted text is a list of its own, rather than words that belong in the line being typed. */
export const isList = (text: string): boolean => /\S[^\S\r\n]*\r?\n\s*\S/.test(text)
