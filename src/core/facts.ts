import { matchLedger } from './clerk'
import { cut } from './format'
import type { Entry, Id, Ledger, MayorlyState, Wait } from './model'
import { cleanPlace } from './place'

// What a task has on it beside its title: tags that go across ledgers, and what it waits for. Pure.

/** What a task's or a couch item's notes hold. */
export const NOTES_MAX = 10_000
export const TAGS_MOST = 12
const TAG_LONG = 24
/** "#Phone " -> "phone". A letter first, in any script, so "#1" stays what somebody wrote. */
export const cleanTag = (raw: string): string => cut(raw.trim().replace(/^#+/, '').toLowerCase().replace(/[\s,#]+/g, '-').replace(/^-+|-+$/g, ''), TAG_LONG)
const isTag = (t: string) => /^\p{L}[\p{L}\p{N}_-]*$/u.test(t)
export function cleanTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return [...new Set(raw.flatMap((x) => (typeof x === 'string' ? [cleanTag(x)] : [])).filter(isTag))].slice(0, TAGS_MOST)
}
/** What is typed in a box of tags: with # or without, apart by spaces or commas. */
export const typedTags = (text: string): string[] => cleanTags(text.split(/[\s,]+/).filter(Boolean))

/** Words that say where a line goes and are no tag. */
const PLACES = new Set(['tray', 'couch', 'leisure', 'chore', 'chores', '家务'])
const HASH = /(^|\s)#([\p{L}][\p{L}\p{N}_-]*)(?=$|[\s.,;!?])/gu
/**
 * The tags in a line, and the line without them. A word that names a ledger is where the line goes, as it always was;
 * the tags of a line are only looked for once that one is out of it.
 */
export function tagsIn(text: string, ledgers: Ledger[]): { rest: string; tags: string[] } {
  const tags: string[] = []
  const rest = text.replace(HASH, (all, before: string, word: string) => {
    if (PLACES.has(word.toLowerCase()) || matchLedger(word, ledgers)) return all
    tags.push(word)
    return before
  })
  const clean = cleanTags(tags)
  return clean.length ? { rest: rest.replace(/\s+/g, ' ').trim(), tags: clean } : { rest: text, tags: [] }
}
/** Every tag in use on an open task, the most used first. */
export function tagsOf(s: Pick<MayorlyState, 'entries'>): { tag: string; n: number }[] {
  const n = new Map<string, number>()
  for (const e of s.entries) if (e.doneAt === null) for (const t of e.tags ?? []) n.set(t, (n.get(t) ?? 0) + 1)
  return [...n].map(([tag, n]) => ({ tag, n })).sort((a, b) => b.n - a.n || (a.tag < b.tag ? -1 : 1))
}

// ---------------------------------------------------------------- waiting, and someday

/** Out of the flow for now: it waits for somebody or something, or for some day. Nothing goes on to it by itself, and the calendar leaves it alone; it can still be found, started by hand, and it still rings. */
export const waits = (e: Pick<Entry, 'wait'>): boolean => !!e.wait
/** Open, and out of the flow: those that wait first, then someday, each the longest there first. */
export const waitingOf = (s: Pick<MayorlyState, 'entries'>): Entry[] =>
  s.entries.filter((e) => e.doneAt === null && e.wait).sort((a, b) => Number(a.wait!.kind === 'someday') - Number(b.wait!.kind === 'someday') || a.wait!.at - b.wait!.at || a.order - b.order)
export function cleanWait(raw: unknown, now: number): Wait | null {
  const w = raw as Partial<Wait> | null | undefined
  if (!w || (w.kind !== 'waiting' && w.kind !== 'someday')) return null
  const said = typeof w.said === 'string' ? cut(w.said.replace(/\s+/g, ' ').trim(), 120) : ''
  const at = typeof w.at === 'number' && Number.isFinite(w.at) ? Math.min(w.at, now) : now
  if (w.kind === 'someday') return { kind: 'someday', at }
  return { kind: 'waiting', at, ...(typeof w.on === 'string' && w.on ? { on: w.on } : said ? { said, ...(typeof w.list === 'string' && w.list ? { list: w.list } : {}) } : {}) }
}
/** Tags, a wait and a place as they should be, of a save that has them; nothing for one that has none, or a load would write each task anew. */
export function factsOf(e: Pick<Entry, 'tags' | 'wait' | 'place' | 'createdAt'>): Partial<Pick<Entry, 'tags' | 'wait' | 'place'>> {
  return {
    ...(e.tags === undefined ? {} : { tags: cleanTags(e.tags) }),
    ...(e.wait === undefined ? {} : { wait: cleanWait(e.wait, Number.MAX_SAFE_INTEGER) ?? undefined }),
    ...(e.place === undefined ? {} : { place: cleanPlace(e.place) }),
  }
}
/**
 * Whether it would wait for itself, by way of the others: two tasks that wait for each other would both be out of the flow
 * for good.
 */
export function waitsInRound(s: Pick<MayorlyState, 'entries'>, id: Id, on: Id): boolean {
  const seen = new Set<Id>()
  for (let at: Id | undefined = on; at && !seen.has(at); at = s.entries.find((e) => e.id === at)?.wait?.on) {
    if (at === id) return true
    seen.add(at)
  }
  return false
}
/** What waited for one that is done or gone is back in the flow. The same list where nothing did. */
export function released(entries: Entry[]): Entry[] {
  if (!entries.some((e) => e.wait?.on && e.doneAt === null)) return entries
  const open = new Set(entries.flatMap((e) => (e.doneAt === null ? [e.id] : [])))
  const free = (e: Entry) => e.doneAt === null && !!e.wait?.on && !open.has(e.wait.on)
  if (!entries.some(free)) return entries
  return entries.map((e) => { if (!free(e)) return e; const { wait: _, ...rest } = e; return rest })
}
/** "waiting for the bank's reply", "after Book the train", "someday". */
export function waitSaid(s: Pick<MayorlyState, 'entries'>, w: Wait): string {
  if (w.kind === 'someday') return 'someday'
  const on = w.on ? s.entries.find((e) => e.id === w.on) : undefined
  return on ? `after ${on.title}` : w.said ? `waiting for ${w.said}` : 'waiting'
}
/** What is typed where a task is said to wait: "someday", "for the bank's reply", a task by its whole title, or nothing, which is in the flow again. */
export function typedWait(s: Pick<MayorlyState, 'entries'>, id: Id, text: string, now: number): Wait | null {
  const said = text.replace(/\s+/g, ' ').trim()
  if (!said || /^(?:none|no|nothing|not|off)$/i.test(said)) return null
  if (/^(?:someday|some day|maybe|one day|someday maybe|someday\/maybe|改天|有空)$/i.test(said)) return { kind: 'someday', at: now }
  const what = said.replace(/^(?:waiting\s+)?(?:for|on|after|until)\s+/i, '').replace(/^waiting$/i, '')
  const like = what.toLowerCase()
  const on = s.entries.find((e) => e.doneAt === null && e.id !== id && e.title.toLowerCase() === like && !waitsInRound(s, id, e.id))
  return cleanWait(on ? { kind: 'waiting', on: on.id } : { kind: 'waiting', said: what }, now)
}
