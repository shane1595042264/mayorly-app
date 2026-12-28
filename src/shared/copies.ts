import type { Entry, MayorlyState } from '../core/model'
import { cut } from '../core/format'

// The copies Mayorly keeps of a person's tasks, as Settings shows them: the ones beside the save on this computer
// (main/store.ts), and the account's last thirty days (server/src/history.ts). What is in one, what of it is no longer
// here, and what putting it back would come to. Pure: the shell (main/restore.ts) reads the files and asks the server.

/** Why one was made. A day's is of the list as that day began, on this computer; the account's as it was left that day. */
export type CopyWhy = 'day' | 'before-sync' | 'before-import' | 'before-restore'

export interface Copy {
  /** The file's name, or `account:<revision>`. */
  id: string
  from: 'here' | 'account'
  /** When it was made; the account's, when it was last written as it is in there. */
  at: number
  why: CopyWhy | null
  bytes: number
  /** Null where nobody has looked into it yet: one of the account's comes over only once it is opened. */
  tasks: number | null
  open: number | null
}

export interface CopyList {
  here: Copy[]
  /** Null: not signed in. */
  account: Copy[] | null
  /** Why the account's could not be had. */
  error?: string
}

// None may end in the word import: electron-vite takes that and the next quote for a statement, and breaks the shell's bundle there.
export const COPY_WHY: Record<CopyWhy, string> = {
  day: 'the one of that day', 'before-sync': 'before a sync', 'before-import': 'before an import came in', 'before-restore': 'before another was put back',
}

/** The name of a copy on this computer says why it was made: mayorly-day-2026-12-26.json, mayorly-before-sync-<when>.json. */
export function whyOf(name: string): CopyWhy | null {
  const why = /^mayorly-(day|before-[a-z]+)-/.exec(name)?.[1]
  return why && why in COPY_WHY ? (why as CopyWhy) : null
}

/** How many tasks a document has and how many of them are open, without taking it in: any app's from any day. */
export function countOf(raw: unknown): { tasks: number; open: number } | null {
  const entries = (raw as { entries?: unknown } | null)?.entries
  if (!Array.isArray(entries)) return null
  return { tasks: entries.length, open: entries.filter((e: Partial<Entry> | null) => e && !e.doneAt).length }
}

/** Something that is on one side alone. */
export interface Missing { id: string; title: string; what: 'task' | 'couch' | 'market' | 'event' | 'chore' | 'ledger' | 'superset' | 'recipe'; note?: string }

export interface CopyLook {
  tasks: number
  open: number
  ledgers: number
  /** In the copy and not here now: what putting it back brings back. */
  back: Missing[]
  /** Here now and not in it: what putting it back takes off, and the copy made first keeps. */
  gone: Missing[]
  /** Done since: open again with it. */
  reopened: Missing[]
  /** The three may be cut at MOST; how many there are in all. */
  of: { back: number; gone: number; reopened: number }
}

/** So many titles of each are shown. */
export const MOST = 200

/** What is in a copy beside what is here now, by title. */
export function lookAt(copy: MayorlyState, now: MayorlyState): CopyLook {
  const live = <T extends { archivedAt?: number | null }>(xs: T[] | undefined) => (xs ?? []).filter((x) => !x.archivedAt)
  const all = (s: MayorlyState): Missing[] => {
    const code = new Map(s.ledgers.map((l) => [l.id, l.name]))
    return [
      ...s.entries.map((e): Missing => ({ id: e.id, title: e.title, what: 'task', note: [e.ledgerId ? code.get(e.ledgerId) : null, e.doneAt ? 'done' : null].filter(Boolean).join(', ') || undefined })),
      ...s.ledgers.map((l): Missing => ({ id: l.id, title: l.name, what: 'ledger' })),
      ...live(s.leisure).map((l): Missing => ({ id: l.id, title: l.title, what: 'couch' })),
      ...live(s.market).map((m): Missing => ({ id: m.id, title: m.title, what: 'market' })),
      ...s.calendar.events.filter((e) => !e.entryId).map((e): Missing => ({ id: e.id, title: e.title, what: 'event' })),
      ...s.chores.filter((c) => !c.removedAt).map((c): Missing => ({ id: c.id, title: c.title, what: 'chore' })),
      ...s.supersets.map((x): Missing => ({ id: x.id, title: x.name, what: 'superset' })),
      ...s.recipes.map((r): Missing => ({ id: r.id, title: r.name, what: 'recipe' })),
    ].map((x) => ({ ...x, title: cut(x.title, 120) }))
  }
  const [was, is] = [all(copy), all(now)]
  const key = (x: Missing) => `${x.what}:${x.id}`
  const [inIt, here] = [new Set(was.map(key)), new Set(is.map(key))]
  const trash = new Set(now.trash.map((e) => e.id))
  const back = was.filter((x) => !here.has(key(x))).map((x) => (trash.has(x.id) ? { ...x, note: [x.note, 'in the trash now'].filter(Boolean).join(', ') } : x))
  const gone = is.filter((x) => !inIt.has(key(x)))
  const done = new Set(now.entries.filter((e) => e.doneAt).map((e) => e.id))
  const open = copy.entries.filter((e) => !e.doneAt)
  const reopened = open.filter((e) => done.has(e.id)).map((e): Missing => ({ id: e.id, title: cut(e.title, 120), what: 'task' }))
  return {
    tasks: copy.entries.length, open: open.length, ledgers: copy.ledgers.length,
    back: back.slice(0, MOST), gone: gone.slice(0, MOST), reopened: reopened.slice(0, MOST),
    of: { back: back.length, gone: gone.length, reopened: reopened.length },
  }
}

/**
 * A copy as it goes in again. What was deleted since it was made is marked as brought back at that moment, or a device
 * that has something of its own to send would take the deletion it knows of for the later word on it.
 */
export function asBack(copy: MayorlyState, now: MayorlyState, at: number): MayorlyState {
  const here = new Set(now.entries.map((e) => e.id))
  return { ...copy, entries: copy.entries.map((e) => (here.has(e.id) ? e : { ...e, restoredAt: at })) }
}

const NOUN: Record<Missing['what'], string> = { task: '', couch: 'couch', market: 'market', event: 'event', chore: 'chore', ledger: 'ledger', superset: 'superset', recipe: 'recipe' }
/** What stands beside a title: "Home, done", "couch". */
export const besideOf = (x: Missing): string => [NOUN[x.what], x.note].filter(Boolean).join(', ')

/** Whether putting it back changes nothing that is on a list. */
export const sameLists = (l: CopyLook): boolean => l.of.back + l.of.gone + l.of.reopened === 0

export const sizeWord = (bytes: number): string => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} kB` : `${(bytes / 1_000_000).toFixed(1)} MB`)
