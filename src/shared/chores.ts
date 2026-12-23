import { choreNamed, CHORES_CAP, choreTitle, type Chore, type Id } from '../core/index'

// Writing the chore list, the same in the deck's Settings and the phone's.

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
export function choresFrom(text: string, list: Chore[]): { add: string[]; note: string | null } {
  const has = new Set(list.map((c) => c.title.toLowerCase()))
  const many = isList(text)
  const titles = text.split(/\r?\n/).map((l) => choreTitle(many ? (RULE.test(l) ? '' : l.replace(MARK, '')) : l)).filter(Boolean)
  const fresh = titles.filter((t) => !has.has(t.toLowerCase()) && !!has.add(t.toLowerCase()))
  const room = Math.max(0, CHORES_CAP - list.length)
  if (fresh.length > room) return { add: fresh.slice(0, room), note: FULL }
  if (titles.length > 0 && fresh.length === 0) return { add: [], note: titles.length === 1 ? TAKEN : 'Those are on the list already.' }
  return { add: fresh, note: null }
}

/** Whether pasted text is a list of its own, rather than words that belong in the line being typed. */
export const isList = (text: string): boolean => /\S[^\S\r\n]*\r?\n\s*\S/.test(text)
