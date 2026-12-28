import type { Entry, Id, Section, SectionGroup } from '@core/index'

// A ledger's page as one list, its headings among its tasks (deck/LedgerView.tsx): what stands in it from top to bottom, and
// where a task that was dragged to a place in it has come to stand. Pure.

export type Line =
  | { kind: 'head'; id: Id; section: Section; count: number; folded: boolean }
  /** `n`: its number on the page, those that are folded away counted too. */
  | { kind: 'task'; id: Id; e: Entry; n: number; under: Section | null }

/**
 * What can be put into another order, top to bottom: each heading, and what stands under it unless it is folded. What waits
 * has no place in the flow and so none here.
 */
export const orderOf = (groups: SectionGroup[], folded: ReadonlySet<Id>): Id[] =>
  groups.flatMap(({ section, tasks }) => [...(section ? [section.id] : []), ...(section && folded.has(section.id) ? [] : tasks.filter((e) => !e.wait).map((e) => e.id))])

/** The page in that order, or in the one a row is just being dragged into. What waits stands last under its own heading. */
export function linesOf(order: Id[], groups: SectionGroup[], folded: ReadonlySet<Id>): Line[] {
  const heads = new Map(groups.flatMap((g) => (g.section ? [[g.section.id, g] as const] : [])))
  const tasks = new Map(groups.flatMap((g) => g.tasks).map((e) => [e.id, e]))
  const out: Line[] = []
  let n = 0
  let at = groups.find((g) => !g.section)
  const put = (e: Entry) => void out.push({ kind: 'task', id: e.id, e, n: ++n, under: at?.section ?? null })
  const end = () => {
    if (at?.section && folded.has(at.section.id)) n += at.tasks.length
    else at?.tasks.filter((e) => e.wait).forEach(put)
  }
  for (const id of order) {
    const g = heads.get(id)
    const e = tasks.get(id)
    if (g?.section) {
      end()
      at = g
      out.push({ kind: 'head', id, section: g.section, count: g.tasks.length, folded: folded.has(id) })
    } else if (e && !e.wait) put(e)
  }
  end()
  return out
}

/**
 * Where the task stands in that order: under the heading above it, in front of the next task there, or at the end of them
 * (null). Under a folded one nobody sees between which two, so the flow is left as it is.
 */
export function landing(order: Id[], id: Id, groups: SectionGroup[], folded: ReadonlySet<Id>): { sectionId: Id | null; before?: Id | null } {
  const heads = new Set(groups.flatMap((g) => g.section?.id ?? []))
  const at = order.indexOf(id)
  const sectionId = order.slice(0, Math.max(0, at)).findLast((x) => heads.has(x)) ?? null
  if (sectionId && folded.has(sectionId)) return { sectionId }
  const next = order[at + 1]
  return { sectionId, before: next !== undefined && !heads.has(next) ? next : null }
}
