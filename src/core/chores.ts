import type { Chore, Epoch, Id, MayorlyState } from './model'
import { threeWay } from './same'
import { timersOf } from './scope'

/**
 * Chores (MAYOR-75): a plain list, and each rest asks for one of them. Which one is worked out from
 * the state and the moment the rest began and nothing else, so a notification the phone writes ahead
 * names the chore the app will ask for. A chore earns no coin, costs none and is never counted: one
 * left unanswered goes to the back of the line.
 */

/** Chores on the list at most. */
export const CHORES_CAP = 100
/** A chore's length at most. */
export const CHORE_TITLE_MAX = 120
/**
 * Done, a chore is not asked for again this long with `again: 'day'`. Hours, not a date: a rest may be
 * started by any of your devices or by the server, each with a zone of its own.
 */
export const CHORE_DAY_MS = 16 * 3_600_000
/** A chore taken off the list is remembered this long, so a device that has not heard yet never puts it back. */
export const CHORE_FORGET_MS = 30 * 86_400_000

/** A chore as it is kept: one line, cut to its length, whole characters only. */
export const choreTitle = (text: unknown): string =>
  typeof text === 'string' ? [...text.replace(/\s+/g, ' ').trim()].slice(0, CHORE_TITLE_MAX).join('').trim() : ''

/** The list as you see it, in the order it was written. */
export const choresOf = (s: Pick<MayorlyState, 'chores'>): Chore[] => s.chores.filter((c) => c.removedAt === null)

/** A chore's id comes from its name, so one written on two devices before they meet is one chore. */
export const choreId = (title: string): Id => `chore:${title.toLowerCase()}`

/** The chore of this name on a list, capitals or not; `but` is one that may have it. */
export const choreNamed = (list: Chore[], title: string, but?: Id): Chore | undefined => list.find((c) => c.id !== but && c.title.toLowerCase() === title.toLowerCase())

/** Not done lately; a time far ahead, from a device whose clock was wrong, holds nothing back. */
const due = (s: MayorlyState, c: Chore, at: Epoch) =>
  timersOf(s).chores.again === 'turn' || c.doneAt === null || Math.abs(at - c.doneAt) >= CHORE_DAY_MS

/** A number from the rest and the chore: the shuffle is the same wherever it is worked out. */
function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  // The last characters of two ids that differ only there still land far apart.
  h = Math.imul(h ^ (h >>> 15), 2246822507)
  return (h ^ (h >>> 13)) >>> 0
}

/** What a rest that began at `at` can ask for, the first one first: in turn (the one asked longest ago), or shuffled. */
function line(s: MayorlyState, at: Epoch): Chore[] {
  const list = choresOf(s).filter((c) => due(s, c, at))
  if (timersOf(s).chores.pick !== 'random') return list.map((c, i) => ({ c, i })).sort((a, b) => (a.c.askedAt ?? 0) - (b.c.askedAt ?? 0) || a.i - b.i).map((x) => x.c)
  return list.map((c) => ({ c, h: hash(`${at}:${c.id}`) })).sort((a, b) => a.h - b.h || (a.c.id < b.c.id ? -1 : 1)).map((x) => x.c)
}

/** The chore a rest that begins at `at` asks for; null when you are to choose one; undefined when there is nothing to ask. */
export function choreFor(s: MayorlyState, at: Epoch): Chore | null | undefined {
  if (!timersOf(s).chores.on) return undefined
  const l = line(s, at)
  if (l.length === 0) return undefined
  if (timersOf(s).chores.pick === 'choose') return null
  // Shuffled, never the one the last rest asked for while there is another.
  const last = timersOf(s).chores.pick === 'random' ? Math.max(...choresOf(s).map((c) => c.askedAt ?? 0)) : 0
  return (last > 0 && l.find((c) => c.askedAt !== last)) || l[0]
}

export interface AskedChore {
  /** When the rest asked. */
  at: Epoch
  /** The chore asked for; null when you are to choose one of `others`. */
  chore: Chore | null
  /** You did it, in this rest. */
  done: boolean
  /** The others this rest can ask for instead, first the one Another brings. */
  others: Chore[]
}

/** What the rest on the desk is asking for, for every screen: null outside a rest, once it was put off or taken off the list, and with the asking turned off on the device whose rest it is. */
export function askedChore(s: MayorlyState): AskedChore | null {
  const b = s.desk.block
  if (!timersOf(s).chores.on || s.desk.status === 'idle' || b?.kind !== 'rest' || !b.chore) return null
  const { id, at } = b.chore
  const chore = id === null ? null : choresOf(s).find((c) => c.id === id) ?? null
  if (id !== null && !chore) return null
  const l = line(s, at)
  // Shuffled, the line goes round from where it is, so Another brings every one of them once.
  const here = timersOf(s).chores.pick === 'random' ? l.findIndex((c) => c.id === id) + 1 : 0
  const others = [...l.slice(here), ...l.slice(0, here)].filter((c) => c.id !== id)
  if (!chore && others.length === 0) return null
  return { at, chore, done: !!chore && chore.doneAt !== null && chore.doneAt >= at, others }
}

/** How long a chore you did stays on the screen, with Undo. */
export const CHORE_DONE_MS = 4000

/** Whether a screen shows what the rest asks for: until you answer, and a moment longer once it is done. */
export function choreShows(s: MayorlyState, now: Epoch): boolean {
  const a = askedChore(s)
  return !!a && (!a.done || now - (a.chore!.doneAt ?? 0) < CHORE_DONE_MS)
}

/**
 * One chore from two devices' copies: what each changed since `was`, the copy both had, the later change
 * where they disagree, and the last time it was asked for anywhere. Without `was`, the later change whole.
 */
export function mergeChore(mine: Chore, theirs: Chore, was?: Chore): Chore {
  const [first, later] = mine.seq > theirs.seq ? [theirs, mine] : [mine, theirs]
  const both = was ? { ...threeWay(was, first, later), seq: later.seq } : later
  const askedAt = Math.max(mine.askedAt ?? 0, theirs.askedAt ?? 0) || null
  return askedAt === both.askedAt ? both : { ...both, askedAt }
}

const epoch = (v: unknown): Epoch | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** A list from a save or a sync, whatever wrote it. */
export function cleanChores(raw: unknown): Chore[] {
  const seen = new Set<Id>()
  return (Array.isArray(raw) ? raw : []).flatMap((x: Partial<Chore> | null): Chore[] => {
    const title = choreTitle(x?.title)
    if (!x || typeof x.id !== 'string' || !x.id || seen.has(x.id) || !title) return []
    seen.add(x.id)
    return [{ id: x.id, title, createdAt: epoch(x.createdAt) ?? 0, seq: epoch(x.seq) ?? 0, askedAt: epoch(x.askedAt), doneAt: epoch(x.doneAt), removedAt: epoch(x.removedAt) }]
  })
}
