import { cut } from './format'
import { cleanLevel } from './levels'
import type { Entry, Id, Ledger, MayorlyState, Section } from './model'
import type { Action } from './reducer'

// Sections: headings inside a ledger, in an order of their own, and which of them a task stands under. They are headings and
// no folders, with no settings and no rules. The tasks that stand under none come first, over them all. The flow, the desk and
// the planner know nothing of them, and the couch, the tray and the chores have none. Pure.

/** So many in a ledger: past that it is two ledgers. */
export const SECTIONS_MAX = 20
/** A heading is a word or two. */
export const SECTION_LONG = 40
/** Two copies that each made theirs keep them all. Past this it is no list anybody wrote. */
const KEPT_MOST = 200

/** A name as it is kept: one line, cut to its length. */
export const sectionName = (raw: unknown): string => (typeof raw === 'string' ? cut(raw.replace(/\s+/g, ' ').trim(), SECTION_LONG).trim() : '')
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
/** The id of one made with this name, worked out from its ledger and the name: made on two devices before they meet, it is one section. */
export const sectionIdOf = (ledgerId: Id, name: string): Id => `section:${ledgerId}:${name.toLowerCase()}`

type Shelf = Pick<MayorlyState, 'ledgers'>
type Placed = Pick<Entry, 'ledgerId' | 'sectionId'>

/** A ledger's sections in their order; none for the tray. */
export const sectionsOf = (s: Shelf, ledgerId: Id | null): Section[] => s.ledgers.find((l) => l.id === ledgerId)?.sections ?? []
/** The section of this name in a list, capitals or not; `but` is one that may have it. */
export const sectionNamed = (list: readonly Section[], name: string, but?: Id): Section | undefined => list.find((x) => x.id !== but && same(x.name, sectionName(name)))
/** The one a task stands in, or null. */
export const sectionOf = (s: Shelf, e: Placed): Section | null => (e.sectionId ? sectionsOf(s, e.ledgerId).find((x) => x.id === e.sectionId) ?? null : null)
/** "Home, Garden": a ledger with its section behind it, as every screen says it. */
export const placeInShelf = (s: Shelf, e: Placed, tray = 'Tray'): string => [s.ledgers.find((l) => l.id === e.ledgerId)?.name ?? tray, sectionOf(s, e)?.name].filter(Boolean).join(', ')

const plain = (x: string) => x.normalize('NFC').toLowerCase().replace(/[\s_-]+/g, ' ').trim()
/** A section by a word typed for it, as a ledger is found: its name, else the start of it where only one begins so. A hyphen is as good as a space, for a tag. */
export function matchSection(word: string, list: readonly Section[]): Section | null {
  const w = plain(word)
  if (!w) return null
  const whole = list.find((x) => plain(x.name) === w)
  const starts = whole ? [] : list.filter((x) => plain(x.name).startsWith(w))
  return whole ?? (starts.length === 1 ? starts[0] : null)
}
/** What is typed in a box for the section of a task in this ledger: '' or "none" is none (null), undefined for one that is not there. */
export const typedSection = (list: readonly Section[], text: string): Id | null | undefined =>
  matchSection(text, list)?.id ?? (/^\s*(?:none|no|no section|off|-)?\s*$/i.test(text) ? null : undefined)

/** Why a ledger takes no section of this name, for whoever types it; null where it does. `but`: the one that is given another name. */
export function sectionRefused(l: Pick<Ledger, 'name' | 'sections'>, name: string, but?: Id): string | null {
  const [is, list] = [sectionName(name), l.sections ?? []]
  if (!is) return 'A section needs a name.'
  if (sectionNamed(list, is, but)) return `${l.name} has a section called ${sectionNamed(list, is, but)!.name} already.`
  return !but && list.length >= SECTIONS_MAX ? `A ledger holds ${SECTIONS_MAX} sections at most.` : null
}

// ---- What the reducer makes of them ----

/** The id for a new one of this name in a list: its own, unless one that was made with that name and has another by now still has it. */
export function newSectionId(list: readonly Section[], ledgerId: Id, name: string): Id {
  let id = sectionIdOf(ledgerId, name)
  while (list.some((x) => x.id === id)) id += '+'
  return id
}
/** The list with one more, at a place of its own or last; the same list where it is refused. `id`: the one it had, for one that is put back. */
export function withSection(l: Pick<Ledger, 'id' | 'name' | 'sections'>, name: string, to?: number, id?: Id): Section[] {
  const list = l.sections ?? []
  if (sectionRefused(l, name)) return list
  const is = { id: id && !list.some((x) => x.id === id) ? id : newSectionId(list, l.id, sectionName(name)), name: sectionName(name) }
  const at = to === undefined || !Number.isFinite(to) ? list.length : Math.max(0, Math.min(list.length, Math.round(to)))
  return [...list.slice(0, at), is, ...list.slice(at)]
}
/** The list with one of them moved to another place in it. */
export function movedSection(list: readonly Section[], id: Id, to: number): Section[] {
  const is = list.find((x) => x.id === id)
  if (!is || !Number.isFinite(to)) return [...list]
  const rest = list.filter((x) => x !== is)
  const at = Math.max(0, Math.min(rest.length, Math.round(to)))
  return [...rest.slice(0, at), is, ...rest.slice(at)]
}
/** One ledger's sections with another's behind them, as the second is folded into the first; those both have are one. As many as there is room for. */
export const foldedSections = (into: readonly Section[], from: readonly Section[]): Section[] =>
  from.reduce<Section[]>((all, x) => (all.length >= SECTIONS_MAX || sectionNamed(all, x.name) || all.some((o) => o.id === x.id) ? all : [...all, x]), [...into])

/** A list of sections as it should be, of a save that has one: none without a name, none twice. */
export function cleanSections(raw: unknown): Section[] {
  const out: Section[] = []
  for (const x of Array.isArray(raw) ? raw.slice(0, KEPT_MOST) : []) {
    const name = sectionName((x as Partial<Section> | null)?.name)
    const id = (x as Partial<Section> | null)?.id
    if (name && typeof id === 'string' && id && !out.some((o) => o.id === id)) out.push({ id, name })
  }
  return out
}
/** A task's level and section as they should be, of a save that has them; nothing for one that has none, or a load would write each task anew. */
export const rankOf = (e: Pick<Entry, 'level' | 'sectionId'>): Partial<Pick<Entry, 'level' | 'sectionId'>> => ({
  ...(e.level === undefined ? {} : { level: cleanLevel(e.level) }),
  ...(e.sectionId === undefined ? {} : { sectionId: typeof e.sectionId === 'string' && e.sectionId ? e.sectionId : null }),
})

/**
 * What an app that knows of neither sent on: it kept them on what it did not touch, and left them out of what it wrote
 * anew. They are as this copy has them. Taken off by hand they are there and null, and a ledger whose last section was
 * taken off has an empty list.
 */
export function rankBack<T extends Pick<Entry, 'level' | 'sectionId'>>(theirs: T, mine: Pick<Entry, 'level' | 'sectionId'> | undefined): T {
  const [level, section] = [theirs.level === undefined && mine?.level !== undefined, theirs.sectionId === undefined && mine?.sectionId !== undefined]
  return level || section ? { ...theirs, ...(level ? { level: mine!.level } : {}), ...(section ? { sectionId: mine!.sectionId } : {}) } : theirs
}
export const sectionsBack = (theirs: Ledger, mine: Ledger | undefined): Ledger => (theirs.sections === undefined && mine?.sections !== undefined ? { ...theirs, sections: mine.sections } : theirs)

/** The section a task goes into in this ledger: that one where it is one of its own, else the one of the same name there, else none. */
export function sectionIn(ledgers: readonly Pick<Ledger, 'id' | 'sections'>[], ledgerId: Id | null, sectionId: Id | null | undefined): Id | null {
  const list = sectionId ? ledgers.find((l) => l.id === ledgerId)?.sections : undefined
  if (!list?.length) return null
  if (list.some((x) => x.id === sectionId)) return sectionId!
  const was = ledgers.flatMap((l) => l.sections ?? []).find((x) => x.id === sectionId)
  return (was && sectionNamed(list, was.name)?.id) ?? null
}

/**
 * Every task under a section its own ledger has, or under none, and no two sections of one name in a ledger: two copies that
 * gave two of them the same name have one. After a load and a merge, since another copy may have moved or taken off either.
 * The same state where there is nothing to put right.
 */
export function inSections<S extends Pick<MayorlyState, 'ledgers' | 'entries'>>(s: S): S {
  const now = new Map<Id, Id>()
  const ledgers = s.ledgers.map((l) => {
    const twins = (l.sections ?? []).flatMap((x, i, all) => ((first) => (first === x ? [] : [[x.id, first.id] as const]))(all.slice(0, i + 1).find((o) => same(o.name, x.name))!))
    if (!twins.length) return l
    for (const [id, first] of twins) now.set(id, first)
    return { ...l, sections: l.sections!.filter((x) => !now.has(x.id)) }
  })
  const placed = (e: Entry): Entry => {
    if (!e.sectionId) return e
    // Looked up in the ledgers as they came, so that one that is folded into its namesake is still known by its name.
    const to = sectionIn(ledgers, e.ledgerId, now.get(e.sectionId) ?? e.sectionId) ?? sectionIn(s.ledgers, e.ledgerId, e.sectionId)
    return to === e.sectionId ? e : { ...e, sectionId: to }
  }
  const entries = s.entries.map(placed)
  const moved = entries.some((e, i) => e !== s.entries[i])
  return now.size || moved ? { ...s, ...(now.size ? { ledgers } : {}), ...(moved ? { entries } : {}) } : s
}

// ---- What a screen shows, and what it sends ----

/** A heading and what stands under it; `section` null is the top of the ledger, which has none. */
export interface SectionGroup { section: Section | null; tasks: Entry[] }
/**
 * A ledger's tasks as its page has them: those with no section first, then each section in its order, an empty one too, since
 * something can be put there. The tasks stay in the order they are given in. A ledger with no sections is one group.
 */
export function bySection(s: Shelf, ledgerId: Id | null, tasks: Entry[]): SectionGroup[] {
  const list = sectionsOf(s, ledgerId)
  const under = new Map<Id | null, Entry[]>([[null, []], ...list.map((x): [Id, Entry[]] => [x.id, []])])
  for (const e of tasks) under.get(e.sectionId && under.has(e.sectionId) ? e.sectionId : null)!.push(e)
  return [null, ...list].map((section) => ({ section, tasks: under.get(section?.id ?? null)! }))
}

/** Where something is dropped: under a heading, or at the top (null); `before` a task there, or null for the end of it. Without `before` the flow's order is left alone. */
export interface Dropped { ledgerId: Id | null; sectionId: Id | null; before?: Id | null }
/**
 * What a drop on a heading, or between two tasks under one, sends: each action in turn, in one step. One task takes its place
 * in the flow too where `before` says one; several keep the order they have.
 */
export function droppedOn(s: Pick<MayorlyState, 'ledgers' | 'entries'>, ids: Id[], to: Dropped): Action[] {
  const all = ids.flatMap((id) => s.entries.find((e) => e.id === id && e.doneAt === null) ?? [])
  const out: Action[] = []
  const [other, here] = [all.filter((e) => e.ledgerId !== to.ledgerId), all.filter((e) => e.ledgerId === to.ledgerId && (e.sectionId ?? null) !== to.sectionId)]
  // A task that stays in its ledger is not filed anew, or the clerk would be taught a rule by it.
  if (other.length) out.push({ type: 'entry/batch', ids: other.map((e) => e.id), patch: { ledgerId: to.ledgerId, sectionId: to.sectionId } })
  if (here.length) out.push({ type: 'entry/batch', ids: here.map((e) => e.id), patch: { sectionId: to.sectionId } })
  const [e] = all
  if (all.length !== 1 || to.before === undefined || to.before === e.id || e.wait) return out
  const flow = s.entries.filter((x) => x.doneAt === null && !x.wait && x.id !== e.id).sort((a, b) => a.order - b.order)
  const under = flow.filter((x) => x.ledgerId === to.ledgerId && (x.sectionId ?? null) === to.sectionId)
  const at = to.before === null ? (under.length ? flow.indexOf(under.at(-1)!) + 1 : -1) : flow.findIndex((x) => x.id === to.before)
  if (at >= 0 && flow.filter((x) => x.order < e.order).length !== at) out.push({ type: 'entry/move', id: e.id, toIndex: at })
  return out
}
/**
 * What moving a task one place up or down its ledger's page sends, by a key or a finger: past the next task under the same
 * heading, and from the last or the first of them under the next heading. Nothing at the ends of the ledger. `groups`: the
 * page as it is on the screen (`bySection`).
 */
export function steppedBy(s: Pick<MayorlyState, 'ledgers' | 'entries'>, groups: SectionGroup[], id: Id, by: 1 | -1): Action[] {
  const g = groups.findIndex((x) => x.tasks.some((e) => e.id === id))
  if (g < 0) return []
  const { section, tasks } = groups[g]
  const [at, e] = [tasks.findIndex((x) => x.id === id), tasks.find((x) => x.id === id)!]
  const into = (to: SectionGroup, before: Id | null) => droppedOn(s, [id], { ledgerId: e.ledgerId, sectionId: to.section?.id ?? null, before })
  if (tasks[at + by]) return droppedOn(s, [id], { ledgerId: e.ledgerId, sectionId: section?.id ?? null, before: by < 0 ? tasks[at - 1].id : tasks[at + 2]?.id ?? null })
  const to = groups[g + by]
  return !to ? [] : into(to, by > 0 ? to.tasks[0]?.id ?? null : null)
}
