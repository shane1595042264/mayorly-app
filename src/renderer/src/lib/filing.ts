import { brief, choreNamed, choresOf, choreTitle, droppedOn, type Entry, type Id, type MayorlyState, type Section } from '@core/index'
import { everOn } from '@core/logindex'
import { dispatch } from '../store'

// Where a task can be filed, and the one key that picks each: a ledger by its number or by a letter of its code. Picked
// once it is filed once, so the clerk learns one rule of it, where [ and ] go past every ledger between.

export const COUCH = '@couch'
export const CHORES = '@chores'
/** A ledger, the couch or the chores; null is the tray. */
export type Where = Id | null

export interface Place {
  to: Where
  code: string
  name: string
  digit: string | null
  letter: string | null
  /** A heading of that ledger: it stands under it, a little further in, and is picked with the arrows or a click. */
  section?: Section
}

/**
 * A letter for each code, one of its own: the first of it nobody before it has, else its next. `not`: letters that do
 * something else in the list. Null where a code has none left; the digit is there still.
 */
export function lettersOf(codes: string[], not: Iterable<string> = []): (string | null)[] {
  const taken = new Set([...not].map((x) => x.toLowerCase()))
  const out: (string | null)[] = codes.map(() => null)
  const most = Math.max(0, ...codes.map((c) => c.length))
  // Everybody's first letter before anybody's second.
  for (let k = 0; k < most; k++) codes.forEach((code, i) => {
    const x = code[k]?.toLowerCase()
    if (out[i] || !x || !/^[a-z]$/.test(x) || taken.has(x)) return
    out[i] = x
    taken.add(x)
  })
  return out
}

/** Everywhere these can go. The chores take one at a time, one nobody has worked on and whose name they have not. */
export function placesOf(s: MayorlyState, tasks: Entry[], not: Iterable<string> = []): Place[] {
  const e = tasks.length === 1 ? tasks[0] : null
  const chore = e && s.desk.block?.entryId !== e.id && !everOn(s, e.id) && !choreNamed(choresOf(s), choreTitle(e.title))
  const all: Omit<Place, 'letter'>[] = [
    ...s.ledgers.flatMap((l, i): Omit<Place, 'letter'>[] => [
      { to: l.id, code: l.code, name: l.name, digit: i < 9 ? String(i + 1) : null },
      ...(l.sections ?? []).map((section) => ({ to: l.id, code: '', name: section.name, digit: null, section })),
    ]),
    { to: null, code: 'TRAY', name: 'No ledger yet', digit: '0' },
    ...(chore ? [{ to: CHORES, code: 'CHORES', name: 'A chore, for the rests', digit: null }] : []),
    { to: COUCH, code: 'COUCH', name: 'The couch list', digit: null },
  ]
  const letters = lettersOf(all.map((p) => p.code), not)
  return all.map((p, i) => ({ ...p, letter: letters[i] }))
}

/** Files them there, as one step. `sectionId`: under that heading of the ledger, or null for the top of it; without, one of the same name takes them, as ever. */
export function fileTo(s: MayorlyState, ids: Id[], to: Where, sectionId?: Id | null): void {
  // What stays in its ledger is not filed anew (core/sections.ts), or the clerk would learn a rule from it.
  if (sectionId !== undefined) return droppedOn(s, ids, { ledgerId: to, sectionId }).forEach((a) => void dispatch(a))
  const e = ids.length === 1 ? s.entries.find((x) => x.id === ids[0]) : undefined
  if (to === COUCH && e) {
    // On the desk, the block goes to the couch on the same clock, as the clerk's move does.
    const onDesk = s.desk.block?.entryId === e.id && s.desk.status !== 'idle'
    void dispatch({ type: 'entry/toLeisure', id: e.id, start: onDesk, log: `couch '${brief(e.title)}': moved by hand` })
  } else if (to === COUCH) void dispatch({ type: 'entry/batch', ids, to: 'couch' })
  else if (to === CHORES) { if (e) void dispatch({ type: 'entry/toChore', id: e.id }) }
  else if (e) void dispatch({ type: 'entry/update', id: e.id, patch: { ledgerId: to } })
  else void dispatch({ type: 'entry/batch', ids, patch: { ledgerId: to } })
}
