import { cut } from './format'
import type { Id, Said } from './model'

// What is written under a task on the list of a ledger shared by a link: by the people it is shared with and by whose
// list it is, a line at a time (docs/sharing.md). It stands beside the notes, which are the person's own. Pure.

/** A line holds so much, and a task so many of them. */
export const SAID_MAX = 500
export const TALK_MOST = 100

/** A name as an entry keeps it: one line of 40 characters. '' for what is none. */
export const cleanBy = (raw: unknown): string => (typeof raw === 'string' ? cut(raw.replace(/[\s\p{Cc}]+/gu, ' ').trim(), 40).trim() : '')

export const saidLine = (raw: unknown): string => (typeof raw === 'string' ? cut(raw.replace(/[\s\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, ' ').trim(), SAID_MAX).trim() : '')

export function cleanTalk(raw: unknown): Said[] {
  if (!Array.isArray(raw)) return []
  const ids = new Set<Id>()
  return raw.flatMap((x: Partial<Said> | null) => {
    const text = saidLine(x?.text)
    if (!x || typeof x.id !== 'string' || !x.id || ids.has(x.id) || !text || typeof x.list !== 'string') return []
    ids.add(x.id)
    const by = cleanBy(x.by)
    return [{ id: x.id, text, at: typeof x.at === 'number' && Number.isFinite(x.at) ? x.at : 0, list: x.list, ...(by ? { by } : {}) }]
  }).slice(-TALK_MOST)
}

/** As it should be, of a save that has it; nothing for a task that has none, or a load would write each anew. */
export const talkOf = (x: { talk?: Said[] }): { talk?: Said[] } => (x.talk === undefined ? {} : { talk: cleanTalk(x.talk) })

/** Another copy's task, with what was said about it: an app from before this left it out of what it wrote anew. An empty list is one that knows of it. */
export function talkBack<T extends { talk?: Said[] }>(theirs: T, mine: { talk?: Said[] } | undefined): T {
  return theirs.talk === undefined && mine?.talk !== undefined ? { ...theirs, talk: mine.talk } : theirs
}

/** The lines that stand on this ledger's list: what was said on another one, before the task was moved here, is not for these people. */
export const talkOn = (e: { talk?: Said[] }, ledgerId: Id | null): Said[] => (ledgerId && Array.isArray(e.talk) ? e.talk.filter((x) => x.list === ledgerId).sort((a, b) => a.at - b.at) : [])

/** The latest thing somebody else wrote, for a mark on the task: null where the last word is one's own. */
export function lastSaid(e: { talk?: Said[] }): Said | null {
  const last = e.talk?.reduce<Said | null>((was, x) => (was && was.at > x.at ? was : x), null)
  return last?.by ? last : null
}
