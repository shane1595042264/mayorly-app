import type { Entry, Level } from './model'

// How much a task matters: p1, p2, p3, or nothing, which is the ordinary case and says nothing anywhere. A person gives it
// by hand. It settles which of two tasks the calendar takes first where their dues do not, and it can be looked at and asked
// for; it moves nothing in the flow, and the desk goes by the flow's own order whatever stands on a task. `rush`, Up next,
// is something else and stands above all three. Pure.

export const LEVELS: readonly Level[] = [1, 2, 3]
/** A level as it is kept, or null for none and for what is no level. */
export const cleanLevel = (raw: unknown): Level | null => LEVELS.find((l) => l === raw) ?? null

type Ranked = Pick<Entry, 'level'>
/** For sorting: 1 to 3, and 4 for a task with none. */
export const levelRank = (e: Ranked): number => cleanLevel(e.level) ?? 4
/** The one that matters more first; 0 where the two are alike, so whoever sorts goes on by what it went by before. */
export const byLevel = (a: Ranked, b: Ranked): number => levelRank(a) - levelRank(b)

/** What stands on the flag of a row, and what is typed in a line: "p1"; '' for none. */
export const levelText = (level: Level | null | undefined): string => (level ? `p${level}` : '')
/** The same in words: "priority 1", "no priority". */
export const levelSaid = (level: Level | null | undefined): string => (level ? `priority ${level}` : 'no priority')

/** The next one round, as one key goes through them: none, 1, 2, 3, none. */
export const nextLevel = (level: Level | null | undefined): Level | null => (level ? cleanLevel(level + 1) : 1)

const NAMES: Record<string, Level | null> = { high: 1, urgent: 1, highest: 1, top: 1, medium: 2, middle: 2, normal: null, low: 3, none: null, no: null, nothing: null, off: null }
/** What is typed or said where a level is asked for: "p1", "2", "priority 3", "high", "none". Null for none, undefined for what is no level. */
export function levelOf(text: string): Level | null | undefined {
  const said = text.toLowerCase().replace(/\s+/g, ' ').trim().replace(/^(?:priority|level)\s+|\s+priority$/g, '')
  if (!said) return null
  const n = /^p?([1-4])$/.exec(said)
  return n ? cleanLevel(Number(n[1])) : said in NAMES ? NAMES[said] : undefined
}

/** A word that is a level by itself, in a line or in a search: 1 to 3, null for p4, which is none, as in Todoist; undefined for any other word. */
export const levelWord = (word: string): Level | null | undefined => ((m) => (m ? cleanLevel(Number(m[1])) : undefined))(/^p([1-4])$/i.exec(word))
