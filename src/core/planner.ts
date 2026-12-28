import { spentOn } from './logindex'
import type { Block, Entry, Id, MayorlyState, Mode, Plan, Superset } from './model'
import { dayEdges, dayPlace, isTodays } from './day'
import { waitingOf } from './facts'
import { timersOf } from './scope'

// The planner decides what the desk does next. It never touches time or coins;
// the reducer owns those. Every function here is pure.

const MIN = 60_000

/** The flow: what is open, in its order, but for what waits for something or for some day (facts.ts). */
export function openFlow(s: MayorlyState): Entry[] {
  return s.entries.filter((e) => e.doneAt === null && !e.wait).sort((a, b) => a.order - b.order)
}
/** All that is open, those that wait at the end: to look among, never to go on to by itself. */
export const openTasks = (s: MayorlyState): Entry[] => [...openFlow(s), ...waitingOf(s)]

/** Put off until another day: the desk does not go on to it by itself before then. */
export const putOff = (e: Pick<Entry, 'notBefore'>, now: number | undefined): boolean => now !== undefined && !!e.notBefore && e.notBefore > now

/** For whoever is not told what time it is: when the desk was last on something. */
const lately = (s: MayorlyState): number => s.segments.at(-1)?.start ?? 0

/**
 * The first open one of a ledger, and none that is put off: with nothing else there it is that ledger's own time. A task
 * that comes back every day leaves tomorrow's behind as it is cleared, and until 2026-12-28 the desk went straight on with that.
 */
export function firstOpenInLedger(s: MayorlyState, ledgerId: Id | null, exclude?: Id, now = lately(s)): Entry | null {
  if (!ledgerId) return null
  return openFlow(s).find((e) => e.ledgerId === ledgerId && e.id !== exclude && !putOff(e, now)) ?? null
}

/** The next open entry after `afterId` in flow order that is not put off, falling back to the top. */
export function nextInFlow(s: MayorlyState, afterId: Id | null, exclude?: Id, now = lately(s)): Entry | null {
  const flow = openFlow(s).filter((e) => e.id !== exclude && !putOff(e, now))
  if (!afterId) return flow[0] ?? null
  const after = s.entries.find((e) => e.id === afterId)
  if (!after) return flow[0] ?? null
  return flow.find((e) => e.order > after.order) ?? null
}

/** What the flow goes on with once `id` is off it: the next one under it, else the first still open above, and none that is put off. Null when the flow is clear for now. */
export function nextOfFlow(s: MayorlyState, id: Id | null, now?: number, plan?: Pick<Plan, 'today'> | null): Entry | null {
  if (plan?.today) return nextOfToday(s, id, now ?? s.segments.at(-1)?.start ?? 0)
  const flow = openFlow(s).filter((e) => e.id !== id && !putOff(e, now))
  const after = id ? s.entries.find((e) => e.id === id) : undefined
  return (after && flow.find((e) => e.order > after.order)) ?? flow[0] ?? null
}

/** The same down today's tasks alone, as its view has them: the late ones first, the longest due in front, and then the flow's order. */
function nextOfToday(s: MayorlyState, id: Id | null, now: number): Entry | null {
  const today = dayEdges(now, s.settings.calendar.tz)
  const at = (e: Entry): [number, number, number] => (dayPlace(e, now, today) === 'late' ? [0, e.due!, e.order] : [1, 0, e.order])
  const under = (a: Entry, b: Entry) => { const [x, y] = [at(a), at(b)]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] }
  const list = openFlow(s).filter((e) => e.id !== id && isTodays(e, now, today)).sort(under)
  const after = id ? s.entries.find((e) => e.id === id) : undefined
  return (after && list.find((e) => under(e, after) > 0)) ?? list[0] ?? null
}

export function entrySpentMs(s: MayorlyState, entryId: Id, now: number): number {
  return spentOn(s, { focus: entryId }, now)
}

export function supersetOf(s: MayorlyState, plan: Plan | null): Superset | null {
  if (!plan?.supersetId) return null
  return s.supersets.find((x) => x.id === plan.supersetId) ?? null
}

function ledgerName(s: MayorlyState, id: Id | null): string {
  return s.ledgers.find((l) => l.id === id)?.name ?? 'Free focus'
}

function shuffled(n: number, random: () => number): number[] {
  const a = Array.from({ length: n }, (_, i) => i)
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

function sequenceFor(ss: Superset, random: () => number): number[] {
  return ss.order === 'shuffle' ? shuffled(ss.slots.length, random) : ss.slots.map((_, i) => i)
}

export function rest(label: string, minutes: number, round: number): Block {
  return { kind: 'rest', ledgerId: null, entryId: null, durationMs: minutes * MIN, slotIndex: null, round, label }
}

export function focusForEntry(s: MayorlyState, entry: Entry | null, minutes: number, round: number, ledgerFallback: Id | null = null): Block {
  const ledgerId = entry ? entry.ledgerId : ledgerFallback
  return {
    kind: 'focus',
    ledgerId,
    entryId: entry?.id ?? null,
    durationMs: minutes * MIN,
    slotIndex: null,
    round,
    label: ledgerName(s, ledgerId),
  }
}

export function focusForSlot(s: MayorlyState, ss: Superset, slotIndex: number, round: number, now?: number): Block {
  const slot = ss.slots[slotIndex] ?? ss.slots[ss.slots.length - 1]
  let ledgerId: Id | null = null
  let entry: Entry | null = null
  if (slot.target.kind === 'ledger') {
    ledgerId = slot.target.ledgerId
    entry = firstOpenInLedger(s, ledgerId, undefined, now)
  } else {
    const targetId = slot.target.entryId
    const pinned = s.entries.find((e) => e.id === targetId) ?? null
    ledgerId = pinned?.ledgerId ?? null
    entry = pinned && pinned.doneAt === null ? pinned : firstOpenInLedger(s, ledgerId, undefined, now)
  }
  return {
    kind: 'focus',
    ledgerId,
    entryId: entry?.id ?? null,
    durationMs: slot.minutes * MIN,
    slotIndex,
    round,
    label: ledgerName(s, ledgerId),
  }
}

export interface DeployOpts {
  mode: Mode
  supersetId?: Id | null
  entryId?: Id | null
  /** pomodoro: work this ledger, with or without an entry. */
  ledgerId?: Id | null
  /** couch: the entertainment to consume. */
  leisureId?: Id | null
  /** blitz: today's tasks alone. */
  today?: boolean
}

/** A leisure block: the same length as a focus block, paid with one coin. */
export function leisureBlock(s: MayorlyState, leisureId: Id, round: number): Block {
  const item = s.leisure.find((x) => x.id === leisureId)
  return { kind: 'leisure', ledgerId: null, entryId: null, leisureId, durationMs: timersOf(s).focusMin * MIN, slotIndex: null, round, label: item?.title ?? 'Leisure' }
}

export function initialPlan(s: MayorlyState, opts: DeployOpts, random: () => number, now: number): Plan | null {
  const plan: Plan = {
    mode: opts.mode,
    supersetId: null,
    anchorEntryId: null,
    anchorLedgerId: null,
    round: 1,
    step: 0,
    sequence: [],
    focusCount: 0,
  }
  if (opts.mode === 'couch') {
    const item = s.leisure.find((x) => x.id === opts.leisureId && x.archivedAt === null)
    if (!item) return null
    plan.leisureId = item.id
    return plan
  }
  if (opts.mode === 'superset') {
    const ss = s.supersets.find((x) => x.id === opts.supersetId)
    if (!ss || ss.slots.length === 0) return null
    plan.supersetId = ss.id
    plan.sequence = sequenceFor(ss, random)
    return plan
  }
  const pick = opts.entryId ? s.entries.find((e) => e.id === opts.entryId && e.doneAt === null) : null
  const ledgerId = opts.ledgerId && s.ledgers.some((l) => l.id === opts.ledgerId) ? opts.ledgerId : null
  if (opts.mode === 'pomodoro' && !pick && ledgerId) {
    plan.anchorLedgerId = ledgerId
    plan.anchorEntryId = firstOpenInLedger(s, ledgerId, undefined, now)?.id ?? null
    return plan
  }
  if (opts.mode === 'blitz' && opts.today) plan.today = true
  const anchor = pick ?? nextOfFlow(s, null, now, plan) ?? (plan.today ? null : openFlow(s)[0]) ?? null
  if (opts.mode === 'blitz' && !anchor) return null
  plan.anchorEntryId = anchor?.id ?? null
  plan.anchorLedgerId = anchor?.ledgerId ?? null
  return plan
}

export function firstBlock(s: MayorlyState, plan: Plan, now?: number): Block | null {
  const minutes = timersOf(s).focusMin
  if (plan.mode === 'couch') return plan.leisureId ? leisureBlock(s, plan.leisureId, 1) : null
  if (plan.mode === 'superset') {
    const ss = supersetOf(s, plan)
    return ss ? focusForSlot(s, ss, plan.sequence[0], 1, now) : null
  }
  const anchor = s.entries.find((e) => e.id === plan.anchorEntryId) ?? null
  if (plan.mode === 'blitz' && !anchor) return null
  return focusForEntry(s, anchor, minutes, 1, plan.anchorLedgerId)
}

/**
 * What follows `finished`. Mutates and returns `plan` (callers pass a draft).
 * Returns block null when the plan is complete.
 */
export function advance(
  s: MayorlyState,
  plan: Plan,
  finished: Block,
  random: () => number,
  now?: number,
): Block | null {
  const st = timersOf(s)

  // The couch runs on the pomodoro cadence: leisure, rest, leisure, a long rest every Nth, until you get up or run dry.
  if (plan.mode === 'couch') {
    if (!plan.leisureId) return null
    if (finished.kind === 'leisure') {
      plan.focusCount++
      const long = plan.focusCount % Math.max(1, st.longRestEvery) === 0
      const minutes = long ? st.longRestMin : st.shortRestMin
      if (minutes > 0) return rest(long ? 'Long rest' : 'Rest', minutes, plan.focusCount + 1)
    }
    return leisureBlock(s, plan.leisureId, plan.focusCount + 1)
  }

  // The flow runs on the same timer as a pomodoro: what comes after a rest is the same task until it is cleared.
  if (plan.mode === 'pomodoro' || plan.mode === 'blitz') {
    if (finished.kind === 'focus') {
      plan.focusCount++
      const long = plan.focusCount % Math.max(1, st.longRestEvery) === 0
      const minutes = long ? st.longRestMin : st.shortRestMin
      if (minutes > 0) return rest(long ? 'Long rest' : 'Rest', minutes, plan.focusCount + 1)
    }
    let anchor = s.entries.find((e) => e.id === plan.anchorEntryId && e.doneAt === null) ?? null
    if (!anchor && plan.mode === 'blitz' && plan.anchorEntryId) {
      // Cleared or gone meanwhile: the flow has the next one, or is clear.
      anchor = nextOfFlow(s, plan.anchorEntryId, now, plan)
      if (!anchor) return null
      plan.anchorLedgerId = anchor.ledgerId
    } else if (!anchor && plan.anchorLedgerId) anchor = firstOpenInLedger(s, plan.anchorLedgerId, undefined, now)
    else if (!anchor && plan.anchorEntryId) anchor = nextInFlow(s, plan.anchorEntryId, undefined, now)
    plan.anchorEntryId = anchor?.id ?? null
    return focusForEntry(s, anchor, st.focusMin, plan.focusCount + 1, plan.anchorLedgerId)
  }

  const ss = supersetOf(s, plan)
  if (!ss || ss.slots.length === 0) return null

  if (finished.kind === 'rest') {
    return focusForSlot(s, ss, plan.sequence[plan.step], plan.round, now)
  }

  plan.focusCount++
  const lastInRound = plan.step >= plan.sequence.length - 1
  if (!lastInRound) {
    plan.step++
    if (ss.restMin > 0) return rest('Rest', ss.restMin, plan.round)
    return focusForSlot(s, ss, plan.sequence[plan.step], plan.round, now)
  }
  if (ss.rounds !== 0 && plan.round >= ss.rounds) return null
  plan.round++
  plan.step = 0
  plan.sequence = sequenceFor(ss, random)
  if (ss.roundRestMin > 0) return rest('Round rest', ss.roundRestMin, plan.round)
  return focusForSlot(s, ss, plan.sequence[0], plan.round, now)
}

/** A look at the next block without committing to it. Shuffles are previewed unshuffled. */
export function peekNext(s: MayorlyState, now?: number): Block | null {
  const { plan, block } = s.desk
  if (!plan || !block) return null
  const draft: Plan = { ...plan, sequence: [...plan.sequence] }
  return advance(s, draft, block, () => 0.999999, now)
}
