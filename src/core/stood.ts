import { eventsIn } from './calevents'
import type { Entry, Epoch, Id, MayorlyState, Stood, TrashedEntry } from './model'
import { openFlow } from './planner'

// Where a task stood, for the day it is brought back. One that is cleared or deleted by mistake left the flow, the
// superset slots and the calendar for good until 2026-12-28: opened again it was the last of the flow, wherever it had
// been. So it takes with it, as `was`, which two it stood between, its slots and its pins, and gets back of that what
// still fits. Pure; what is written on is the reducer's own draft.

/** As long as the trash keeps things: after that a task that is opened again goes to the end of the flow. */
const STOOD_KEEP_MS = 30 * 86_400_000
/** What a superset holds (sanitiseSuperset). */
const SLOTS_MAX = 12

const byOrder = (a: Entry, b: Entry) => a.order - b.order

/** What a task was, if that is of its last clearing or deletion: an app that knows nothing of this may have cleared it again since. */
export const stoodOf = (e: Entry | TrashedEntry): Stood | undefined => {
  const at = e.was?.at
  return at !== undefined && (at === e.doneAt || at === (e as TrashedEntry).deletedAt) ? e.was : undefined
}

/** As a task is about to go, by a clearing or into the trash, which takes it out of the supersets as well: where it stands now. */
export function stands(s: MayorlyState, e: Entry, now: Epoch, trash = false): Stood {
  const slots = trash ? s.supersets.flatMap((ss) => ss.slots.flatMap((slot, at) => (slot.target.kind === 'entry' && slot.target.entryId === e.id ? [{ superset: ss.id, at, slot }] : []))) : []
  // Cleared before it is deleted, it had left the flow and the calendar then.
  const before = e.doneAt === null ? undefined : stoodOf(e) ?? { at: now, above: null, under: null }
  if (before) return slots.length ? { ...before, slots } : before
  const flow = s.entries.filter((x) => x.doneAt === null && (!x.wait || x === e)).sort(byOrder)
  const i = flow.indexOf(e)
  const mine = s.calendar.events.filter((x) => x.entryId === e.id)
  // The clerk's go with it, so they are kept whole; one of the person's own stays on the calendar and only lets go of it.
  const [pins, events] = [mine.filter((x) => x.origin === 'clerk' && x.end > now), mine.filter((x) => x.origin === 'user').map((x) => x.id)]
  return { at: now, above: flow[i - 1]?.id ?? null, under: flow[i + 1]?.id ?? null, ...(slots.length ? { slots } : {}), ...(pins.length ? { pins } : {}), ...(events.length ? { events } : {}) }
}

/**
 * A task that is back among the entries, where it stood: open again between the two it was between, or whoever of
 * theirs is still there, in its slots and with its pins, each as far as that still fits. The last of the flow where nobody
 * knows of it any more.
 */
export function standsAgain(s: MayorlyState, e: Entry, was: Stood | undefined, now: Epoch) {
  delete e.was
  for (const { superset, at, slot } of was?.slots ?? []) {
    const ss = s.supersets.find((x) => x.id === superset)
    if (ss && ss.slots.length < SLOTS_MAX && !ss.slots.some((x) => x.id === slot.id)) ss.slots = [...ss.slots.slice(0, at), slot, ...ss.slots.slice(at)]
  }
  if (e.doneAt !== null) {
    // Back among the cleared ones: where it stood is for when it is opened again.
    const { slots: _, ...rest } = was ?? { at: -1 }
    if (was && was.at === e.doneAt) e.was = rest as Stood
    return
  }
  place(s, e, was)
  if (!was) return
  const cal = s.calendar
  if (was.events) cal.events = cal.events.map((x) => (was.events!.includes(x.id) && x.origin === 'user' && x.entryId === null && !x.repeat ? { ...x, entryId: e.id, seq: x.seq + 1 } : x))
  for (const p of was.pins ?? []) {
    const taken = eventsIn(s, p.start, p.end).length > 0 || cal.external.some((x) => !x.allDay && !x.free && x.start < p.end && x.end > p.start)
    // Made anew, so that a merge takes it for one, not for something the other copy had deleted.
    if (p.end > now && !taken && !cal.events.some((x) => x.id === p.id)) cal.events = [...cal.events, { ...p, entryId: e.id, createdAt: now, seq: p.seq + 1 }]
  }
}

function place(s: MayorlyState, e: Entry, was: Stood | undefined) {
  const flow = openFlow(s).filter((x) => x !== e)
  const last = () => { e.order = s.entries.reduce((m, x) => (x === e ? m : Math.max(m, x.order)), -1) + 1 }
  if (!was) return last()
  const open = new Map(flow.map((x, i) => [x.id, i]))
  let gone: Map<Id, Entry | TrashedEntry> | undefined
  /** Where its neighbour is: that one itself, or, gone meanwhile, whoever that one stood beside. Null at the end of the flow, undefined where the trail is lost. */
  const find = (side: 'above' | 'under') => {
    const seen = new Set<Id>([e.id])
    let id = was[side]
    while (id !== null) {
      const i = open.get(id)
      if (i !== undefined) return i
      if (seen.has(id)) return undefined
      seen.add(id)
      gone ??= new Map([...s.trash, ...s.entries.filter((x) => x.doneAt !== null)].map((x) => [x.id, x]))
      const x = gone.get(id)
      const stood = x && stoodOf(x)
      if (!stood) return undefined
      id = stood[side]
    }
    return null
  }
  const [above, under] = [find('above'), find('under')]
  if (typeof above !== 'number' && typeof under !== 'number') return last()
  // Between the two there may be others by now: one of them that came back before it, or that was put there.
  const to = under === undefined ? above! + 1 : under === null ? flow.length : under
  const from = Math.min(to, above === undefined ? to : above === null ? 0 : above + 1)
  let at = from
  while (at < to && flow[at].order <= e.order) at++
  if ((at === 0 || flow[at - 1].order < e.order) && (at === flow.length || flow[at].order > e.order)) return
  ;[...flow.slice(0, at), e, ...flow.slice(at)].forEach((x, i) => { x.order = i })
}

/** Forgotten after thirty days: where it stood means nothing by then, and a cleared task is kept for years. */
export function forgetStood(s: MayorlyState, now: Epoch) {
  for (const e of s.entries) if (e.was && now - e.was.at >= STOOD_KEEP_MS) delete e.was
}

/** Another copy's task, with where it stood: an app from before this may have left it out of what it wrote anew. */
export function stoodBack<T extends Entry>(theirs: T, mine: Entry | undefined, now: Epoch): T {
  if (theirs.was || !mine?.was || now - mine.was.at >= STOOD_KEEP_MS) return theirs
  const is = { ...theirs, was: mine.was }
  return stoodOf(is) ? is : theirs
}
