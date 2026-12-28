import { prefixClerk, readLine, type Action, type EntryPatch, type Id, type Ledger, type MayorlyState, type Section } from '@core/index'
import { pasted, type Pasted, type PlanAction } from '../../../shared/import'
import { isList } from '../../../shared/lines'

// What is typed or pasted into the box of a ledger's own page (deck/LedgerView.tsx): it goes into that ledger, under the
// heading the box stands at, whatever its first word is, and the rest of it is read as in Capture.

/**
 * A line as the acts that make it, in one step. One for the couch or the chores says so itself and goes there. `id`: for a
 * place no line can name, one with a colon in it, where the task is made by hand.
 */
export function lineUnder(s: MayorlyState, text: string, ledger: Ledger, section: Section | null, now: number, id: Id, asIs: string[] = []): Action[] {
  const own = prefixClerk.file(text, [])
  if ((own.leisure || own.chore) && !asIs.length) return [{ type: 'entry/capture', text }]
  const word = [ledger.code, ledger.name].map((w) => (section ? `${w}/${section.name}` : w)).find((w) => {
    const f = prefixClerk.file(`${w}: x`, s.ledgers)
    return f.title === 'x' && f.ledgerId === ledger.id && (f.sectionId ?? null) === (section?.id ?? null)
  })
  if (word) return [{ type: 'entry/capture', text: `${word}: ${text}`, ...(asIs.length ? { asIs } : {}) }]
  const f = readLine(text, [], now, s.settings.calendar.tz, s.settings.reminders.morningMin, asIs)
  const when: EntryPatch = { ...(f.due ? { due: f.due } : {}), ...(f.notBefore ? { notBefore: f.notBefore } : {}), ...(f.remindAt ? { remindAt: f.remindAt } : {}), ...(f.repeat ? { repeat: f.repeat } : {}) }
  return [
    { type: 'entry/add', id, title: f.title || text, ledgerId: ledger.id, estimateMin: f.estimateMin, level: f.level ?? null, sectionId: section?.id ?? null },
    ...(Object.keys(when).length ? [{ type: 'entry/update', id, patch: when } as const] : []),
  ]
}

/** A list pasted there, null for what is none: what of it names no other place stands under that heading. `typed`: what was in the box, the name of the one task it could be instead. */
export function listUnder(s: MayorlyState, text: string, typed: string, ledger: Ledger, section: Section | null, now: number, newId: () => Id): Pasted | null {
  const p = isList(text) ? pasted(s, text, typed, now, newId) : null
  const here = (a: PlanAction): PlanAction => (a.type !== 'entry/import' ? a : {
    ...a, items: a.items.map((x) => ((x.ledgerId ?? ledger.id) === ledger.id ? { ...x, ledgerId: ledger.id, sectionId: x.sectionId ?? section?.id ?? null } : x)),
  })
  return p && { ...p, many: p.many.map(here), one: p.one.map(here) }
}
