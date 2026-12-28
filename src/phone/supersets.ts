import { openTasks, parseSuperset, span, type Id, type Ledger, type MayorlyState, type ParseResult, type SlotTarget, type Superset, type SupersetSlot } from '@core/index'

// Supersets on this phone (ui/Supersets.tsx), the part with no screen: a new one, one read from a line, its slots by name,
// what a round comes to, and the order of them.

const MIN = 60_000
/** So many slots a superset takes; the reducer cuts what is past them. */
export const SLOTS = 12
type S = Pick<MayorlyState, 'ledgers' | 'entries' | 'supersets'>

/** A new one as the deck begins it: the first two ledgers, 25 minutes each, three rounds. */
export const blankSet = (s: Pick<S, 'ledgers'>, newId: () => Id): Superset => ({
  id: newId(), name: '', rounds: 3, restMin: 5, roundRestMin: 15, order: 'fixed', onClear: 'next-in-ledger',
  slots: s.ledgers.slice(0, 2).map((l) => ({ id: newId(), target: { kind: 'ledger', ledgerId: l.id }, minutes: 25 })),
})

/** One in a line, as Capture on a computer takes it: "study 25, home 10 x3", with the /ss in front or without. */
export const setFromLine = (text: string, ledgers: Ledger[], newId: () => Id, name?: string): ParseResult => parseSuperset(text.trim().replace(/^\/(?:superset|ss)\b\s*/i, ''), ledgers, newId, name)

/** What a slot is on: a ledger's next task whatever it is by then, or one task, which is in its ledger. */
export function slotOn(s: S, t: SlotTarget): { name: string; ledger: Ledger | null; there: boolean } {
  const e = t.kind === 'entry' ? s.entries.find((x) => x.id === t.entryId) : undefined
  const ledger = s.ledgers.find((l) => l.id === (t.kind === 'ledger' ? t.ledgerId : e?.ledgerId)) ?? null
  return t.kind === 'ledger' ? { name: ledger?.name ?? 'A ledger that is gone', ledger, there: !!ledger } : { name: e?.title ?? 'A task that is gone', ledger, there: !!e && e.doneAt === null }
}

/** Its slots in a line: "Study 25, Home 10". */
export const slotsSaid = (s: S, ss: Pick<Superset, 'slots'>): string => ss.slots.map((sl) => `${slotOn(s, sl.target).name} ${sl.minutes}`).join(', ')

/** What it comes to: "3 rounds, 1h 45m of focus, 2h 35m in all", and for one that goes on until it is stopped, a round of it. */
export function setSaid(ss: Pick<Superset, 'slots' | 'rounds' | 'restMin' | 'roundRestMin'>): string {
  const focus = ss.slots.reduce((n, sl) => n + sl.minutes, 0)
  const round = focus + ss.restMin * Math.max(0, ss.slots.length - 1)
  if (!ss.rounds) return `Round after round, ${span(focus * MIN)} of focus in each, ${span(round * MIN)} a round`
  return `${ss.rounds} ${ss.rounds === 1 ? 'round' : 'rounds'}, ${span(focus * ss.rounds * MIN)} of focus, ${span((round * ss.rounds + ss.roundRestMin * (ss.rounds - 1)) * MIN)} in all`
}

/** Settings' line about them all. */
export const setsLine = (s: S): string => {
  const n = s.supersets.length
  return n ? `${n} ${n === 1 ? 'superset' : 'supersets'}` : 'Rounds that go through your ledgers by themselves'
}

/** A slot held and put down where another one stands. */
export function slotMoved(slots: SupersetSlot[], id: Id, over: Id): SupersetSlot[] {
  const [from, to] = [slots.findIndex((x) => x.id === id), slots.findIndex((x) => x.id === over)]
  if (from < 0 || to < 0 || from === to) return slots
  const rest = slots.filter((x) => x.id !== id)
  return [...rest.slice(0, to), slots[from], ...rest.slice(to)]
}

/** One place earlier or later, for whoever holds no row. */
export const slotStepped = (slots: SupersetSlot[], i: number, by: 1 | -1): SupersetSlot[] => (slots[i] && slots[i + by] ? slotMoved(slots, slots[i].id, slots[i + by].id) : slots)

/** Another slot: the first ledger that has none yet. */
export function slotAdded(s: S, slots: SupersetSlot[], newId: () => Id): SupersetSlot[] {
  if (slots.length >= SLOTS || !s.ledgers.length) return slots
  const has = new Set(slots.map((x) => slotOn(s, x.target).ledger?.id))
  const l = s.ledgers.find((x) => !has.has(x.id)) ?? s.ledgers[0]
  return [...slots, { id: newId(), target: { kind: 'ledger', ledgerId: l.id }, minutes: 25 }]
}

/** What a slot may be on, for a picker: a ledger, or one of its open tasks. The value is how a choice is written down. */
export const slotValue = (t: SlotTarget): string => (t.kind === 'ledger' ? `l:${t.ledgerId}` : `e:${t.entryId}`)
export const slotFrom = (v: string): SlotTarget => (v.startsWith('e:') ? { kind: 'entry', entryId: v.slice(2) } : { kind: 'ledger', ledgerId: v.slice(2) })
/** The open tasks a slot may be on, by ledger, in the flow's order; a task in no ledger last. */
export function slotTasks(s: MayorlyState): { ledger: Ledger | null; tasks: { id: Id; title: string }[] }[] {
  const open = openTasks(s)
  return [...s.ledgers, null].flatMap((ledger) => {
    const tasks = open.filter((e) => e.ledgerId === (ledger?.id ?? null)).slice(0, 40).map((e) => ({ id: e.id, title: e.title }))
    return tasks.length ? [{ ledger, tasks }] : []
  })
}

/** As it is saved: one with no name goes by its slots' codes, as one read from a line does. */
export const setNamed = (s: S, ss: Superset): Superset => ({ ...ss, name: ss.name.trim() || ss.slots.map((x) => slotOn(s, x.target).ledger?.code ?? 'TRAY').join(' / ') })
