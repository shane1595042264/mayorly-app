import { useSyncExternalStore } from 'react'
import { bySection, openFlow, sectionOf, sectionsOf, steppedBy, type Action, type Entry, type Id, type MayorlyState, type SectionGroup } from '@core/index'
import type { Seen } from './flowlist'
import { current, currentEngine } from './store'

// The sections of a ledger on its page, the part with no screen (ui/Sections.tsx has the rest): the page as rows, a heading
// among them with its tasks under it, where one that was carried has come to rest, and which headings are folded here.

/** What stands before a section's id where its heading is a row among tasks. No task's id begins so. */
const HEAD = '#'
export const headRow = (sectionId: Id): string => `${HEAD}${sectionId}`
/** The section whose heading a row is; null for a task. */
export const headOf = (row: string): Id | null => (row.startsWith(HEAD) ? row.slice(HEAD.length) : null)

/** The page from top to bottom: those with no section, then each heading with what stands under it, or alone where it is folded. */
export const rowsOf = (groups: SectionGroup[], folded: ReadonlySet<Id>): string[] =>
  groups.flatMap(({ section, tasks }) => [...(section ? [headRow(section.id)] : []), ...(section && folded.has(section.id) ? [] : tasks.map((e) => e.id))])

/**
 * Where a row stands in the page as it is now: under the nearest heading over it, in front of the task that follows there,
 * at the end of them where none does. Under a folded heading nobody sees which one follows, so nothing is said of it.
 */
export function restsUnder(rows: string[], id: string, folded: ReadonlySet<Id>): { sectionId: Id | null; before?: Id | null } {
  const at = rows.indexOf(id)
  const head = rows.slice(0, at).reverse().find((r) => headOf(r) !== null)
  const sectionId = head === undefined ? null : headOf(head)
  if (sectionId !== null && folded.has(sectionId)) return { sectionId }
  const next = rows[at + 1]
  return { sectionId, before: next !== undefined && headOf(next) === null ? next : null }
}

/** The page a task's sheet was opened from, where that is its ledger's and has sections: there it goes up and down by them. */
export const onItsPage = (s: MayorlyState, e: Entry, seen: Seen | null): boolean => !!seen && seen.ledgerId === e.ledgerId && sectionsOf(s, e.ledgerId).length > 0
/** The part of that page it stands in, as the list its place is counted in: "in Home, Garden". */
export function seenUnder(s: MayorlyState, e: Entry): Seen {
  const [ledger, section] = [s.ledgers.find((l) => l.id === e.ledgerId)?.name, sectionOf(s, e)]
  return { said: `in ${ledger}, ${section?.name ?? 'under no section'}`, holds: (x) => x.ledgerId === e.ledgerId && (sectionOf(s, x)?.id ?? null) === (section?.id ?? null) }
}
/** What one step up or down that page sends: past the next one under the same heading, else under the next heading. Nothing at its ends. */
export const stepOn = (s: MayorlyState, e: Entry, by: 1 | -1): Action[] => steppedBy(s, bySection(s, e.ledgerId, openFlow(s).filter((x) => x.ledgerId === e.ledgerId)), e.id, by)

// ------------------------------------------------------------------ folded

// A way of looking, so it is this device's alone and no part of the account. By the section's id, which no other ledger has.
const KEY = 'mayorly.folded'

let folded: ReadonlySet<Id> | null = null
const subs = new Set<() => void>()
function kept(): ReadonlySet<Id> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}
export const foldedNow = (): ReadonlySet<Id> => (folded ??= kept())
export const useFolded = (): ReadonlySet<Id> => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), foldedNow)

/** Folds one or opens it. Those of sections that are gone are let go of on the way. */
export function foldSection(id: Id, shut: boolean) {
  if (foldedNow().has(id) === shut) return
  const there = new Set(current().ledgers.flatMap((l) => (l.sections ?? []).map((x) => x.id)))
  const to = new Set([...foldedNow()].filter((x) => there.has(x)))
  if (shut) to.add(id)
  else to.delete(id)
  folded = to
  subs.forEach((f) => f())
  // The preview's sample data writes nothing down.
  if (currentEngine().scratch) return
  try {
    localStorage.setItem(KEY, JSON.stringify([...to]))
  } catch {
    // A full or closed storage: it is open again the next time.
  }
}
