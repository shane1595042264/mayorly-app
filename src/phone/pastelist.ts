import { choresOf, foldSearch, openFlow, parseEstimate, prefixClerk, type Action, type Epoch, type Id, type MayorlyState } from '@core/index'
import { isList, listOf } from '../shared/lines'
import { pasted, takenBack, type Pasted, type PlanAction } from '../shared/import'
import { actAll, current } from './store'
import { LIST_UNDO_MS } from './taskacts'
import { showToast } from './toast'

// A list pasted on the phone, into Capture or into a ledger's own box: each line a task, or one task with the lines as its
// checklist, read as on a computer (shared/import/paste.ts), with one Undo for all of it. What stands on the list already is
// left out of the many here, since nobody sees the flow behind the sheet.

export interface Offer extends Pasted {
  /** How many of them are not on the list yet. */
  fresh: number
}

/**
 * What a pasted text can become, null when it is no list. In a ledger's own box, `into` is that ledger, for what names none
 * itself, `under` the section of it the box is about, and `typed` what stood in the box, the name of the one task.
 */
export function offerOf(s: MayorlyState, text: string, now: Epoch, newId: () => Id, { into = null, under, typed = '' }: { into?: Id | null; under?: Id; typed?: string } = {}): Offer | null {
  const p = isList(text) ? pasted(s, text, typed, now, newId) : null
  if (!p) return null
  const seen = new Set([...openFlow(s).map((e) => e.title), ...s.leisure.filter((x) => x.archivedAt === null).map((x) => x.title)].map(foldSearch))
  const chores = new Set(choresOf(s).map((c) => foldSearch(c.title)))
  // One under a heading no ledger has is called by both: "Trip: Towel" is there when Towel is.
  const over = [...new Set(listOf(text).flatMap((x) => (x.group ? [`${x.group}: `] : [])))]
  const fresh = (title: string, there = seen) => {
    const names = [title, ...over.filter((g) => title.startsWith(g)).map((g) => title.slice(g.length))].map(foldSearch)
    if (names.some((x) => there.has(x))) return false
    names.forEach((x) => there.add(x))
    return true
  }
  const placed = (a: PlanAction): PlanAction => (a.type === 'entry/import' ? { ...a, items: a.items.map((x) => (x.ledgerId === null ? { ...x, ledgerId: into, ...(under ? { sectionId: under } : {}) } : x)) } : a)
  let n = 0
  const many = p.many.flatMap((a): PlanAction[] => {
    if (a.type === 'leisure/add') return fresh(a.title) ? [(n++, a)] : []
    if (a.type === 'chore/add') return fresh(a.title, chores) ? [(n++, a)] : []
    if (a.type !== 'entry/import') return [a]
    const items = a.items.filter((x) => fresh(x.title))
    n += items.length
    return items.length ? [placed({ ...a, items })] : []
  })
  return { ...p, many, one: p.one.map(placed), fresh: n }
}

/** Lines kept together are one line: a title has no line breaks in it. */
export const oneLine = (text: string): string => text.trim().replace(/\s*\n\s*/g, ' ')

/**
 * A line typed into a ledger's own box (null: the tray's), read as one in Capture is, its day, how often and how long, and in
 * that ledger whatever word it begins with; under one of its sections where the box is about that. One for the couch or the
 * chores says so itself.
 */
export function lineInto(s: MayorlyState, text: string, ledgerId: Id | null, asIs: string[] = [], sectionId?: Id): Action {
  const own = prefixClerk.file(text, [])
  const as = asIs.length ? { asIs } : {}
  if ((own.leisure || own.chore) && !asIs.length) return { type: 'entry/capture', text }
  const ledger = s.ledgers.find((l) => l.id === ledgerId)
  const section = ledger?.sections?.find((x) => x.id === sectionId)
  // Of a section with a colon in its name what stands before that has to do.
  const names = [ledger?.code, ledger?.name, ledger ? undefined : 'tray'].flatMap((w) => (!w ? [] : section ? [section.name, section.name.split(/[:：]/)[0]].map((x) => `${w}/${x}`) : [w]))
  const word = names.find((w) => {
    const f = prefixClerk.file(`${w}: x`, s.ledgers)
    return f.title === 'x' && f.ledgerId === ledgerId && f.sectionId === section?.id
  })
  if (word) return { type: 'entry/capture', text: `${word}: ${text}`, ...as }
  // A name no line can begin with: as it was typed.
  const { rest, minutes } = parseEstimate(text)
  return { type: 'entry/add', title: rest.replace(/\s+/g, ' ').trim() || text, ledgerId, estimateMin: minutes, ...(section ? { sectionId: section.id } : {}) }
}

const count = (n: number) => (n === 1 ? '1 task' : `${n} tasks`)

/** Made, with a toast that takes all of it back; whether anything was. */
export function addOffer(o: Offer, as: 'many' | 'one'): boolean {
  const actions = o[as]
  if (as === 'many' && !o.fresh) return false
  actAll(actions)
  const back = () => takenBack({ actions }, current())
  if (!back().length) return false
  showToast(as === 'many' ? `Added ${count(o.fresh)}` : `Added ${o.title}, with ${o.count} on its checklist`, { ms: LIST_UNDO_MS, undo: () => actAll(back()), still: () => back().length > 0, ...(as === 'one' ? { name: o.title } : {}) })
  return true
}
