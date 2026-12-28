import { openFlow, type Epoch, type Id, type MayorlyState } from '../core/index'
import { eventsIn } from '../core/calevents'

// The flow put into another order, by the same moves a hand makes: the calendar's order taken over once, that taken back,
// and a row of one ledger moved past the next one of that ledger, wherever that stands among all the others. Pure.

export interface Move { id: Id; toIndex: number }

/**
 * The fewest moves that make `from` into `to`, which has the same ids: the most that stand in the right order among
 * themselves already stay where they are (the longest run that only rises), and the others are put behind the one before.
 */
export function movesTo(from: Id[], to: Id[]): Move[] {
  const at = new Map(from.map((id, i) => [id, i]))
  /** For each length of a run, where it ends lowest; and for each one, who stands before it in its run. */
  const ends: number[] = []
  const before: number[] = []
  to.forEach((id, i) => {
    const p = at.get(id)!
    let [a, b] = [0, ends.length]
    while (a < b) { const m = (a + b) >> 1; if (at.get(to[ends[m]])! < p) a = m + 1; else b = m }
    before[i] = a ? ends[a - 1] : -1
    ends[a] = i
  })
  const stay = new Set<Id>()
  for (let i = ends.at(-1) ?? -1; i >= 0; i = before[i]) stay.add(to[i])
  const list = [...from]
  return to.flatMap((id, i) => {
    if (stay.has(id)) return []
    list.splice(list.indexOf(id), 1)
    const toIndex = i ? list.indexOf(to[i - 1]) + 1 : 0
    list.splice(toIndex, 0, id)
    return [{ id, toIndex }]
  })
}

/** So far ahead a pin is looked for: the longest plan there is. */
const AHEAD_MS = 28 * 86_400_000

/** The flow by when the calendar has each on, its first session or a pin of yours; what the calendar has nowhere stays behind those, in its own order. */
export function byThePlan(s: MayorlyState, now: Epoch): Id[] {
  const first = new Map<Id, Epoch>()
  const on = (id: Id | null | undefined, at: Epoch) => { if (id && at < (first.get(id) ?? Infinity)) first.set(id, at) }
  for (const b of s.calendar.blocks) if (b.end > now) on(b.entryId, b.start)
  for (const x of eventsIn(s, now, now + AHEAD_MS)) if (x.end > now) on(x.entryId, x.start)
  const flow = openFlow(s).map((e) => e.id)
  // Two at one time, a pin over a block, keep the order they had.
  return [...flow.filter((id) => first.has(id)).sort((a, b) => first.get(a)! - first.get(b)! || flow.indexOf(a) - flow.indexOf(b)), ...flow.filter((id) => !first.has(id))]
}

/** Where in the whole flow a row goes to have place `to` among these alone (a ledger's own); null for where it is. */
export function placeAmong(s: MayorlyState, mine: Id[], id: Id, to: number): number | null {
  const there = mine[Math.min(Math.max(to, 0), mine.length - 1)]
  if (!mine.includes(id) || there === undefined || there === id) return null
  const at = openFlow(s).findIndex((e) => e.id === there)
  return at < 0 ? null : at
}
