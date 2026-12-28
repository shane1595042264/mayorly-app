import { describe, expect, it } from 'vitest'
import { emptyState, openFlow, reduce, type Action, type MayorlyState } from '../core/index'
import { byThePlan, movesTo, placeAmong } from './ordering'

const T0 = Date.UTC(2026, 11, 28, 15, 30)
const H = 3_600_000

let n = 0
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: T0, newId: () => `id${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const add = (title: string, ledgerId: string | null = null): Action => ({ type: 'entry/add', title, ledgerId, estimateMin: null })
const flow = (s: MayorlyState) => openFlow(s).map((e) => e.title)
const id = (s: MayorlyState, title: string) => s.entries.find((e) => e.title === title)!.id
const go = (s: MayorlyState, to: string[]) => run(s, ...movesTo(openFlow(s).map((e) => e.id), to).map((m): Action => ({ type: 'entry/move', ...m })))
/** As the calendar has them: which task, and from when for an hour. */
const planned = (s: MayorlyState, ...on: [string, number][]): MayorlyState => ({
  ...s, calendar: { ...s.calendar, blocks: on.map(([title, at], i) => ({ id: `${id(s, title)}#${i}`, entryId: id(s, title), chunk: i, of: 1, start: T0 + at * H, end: T0 + (at + 1) * H, late: false, seq: 0, assumed: false })) },
})

describe('the flow in another order', () => {
  it('is reached by moves the reducer makes, and by no more of them than it takes', () => {
    const s = run(emptyState(), ...['dishes', 'ferns', 'dentist', 'photos', 'windows'].map((t) => add(t)))
    const to = ['photos', 'dishes', 'ferns', 'windows', 'dentist'].map((t) => id(s, t))
    expect(movesTo(openFlow(s).map((e) => e.id), to)).toHaveLength(2)
    expect(flow(go(s, to))).toEqual(['photos', 'dishes', 'ferns', 'windows', 'dentist'])
    expect(movesTo(to, to)).toEqual([])
    expect(movesTo([], [])).toEqual([])
    // Every order there is of five, from the one they are in.
    const all = (xs: string[]): string[][] => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => all(xs.filter((_, j) => j !== i)).map((r) => [x, ...r])))
    for (const order of all(to)) expect(openFlow(go(s, order)).map((e) => e.id)).toEqual(order)
  })

  it('by the plan is by when the calendar has each on first, and leaves the others behind as they were', () => {
    const s = planned(run(emptyState(), ...['dishes', 'ferns', 'dentist', 'photos', 'windows'].map((t) => add(t))), ['windows', 0], ['dentist', 2], ['ferns', 1], ['windows', 5])
    expect(flow(go(s, byThePlan(s, T0)))).toEqual(['windows', 'ferns', 'dentist', 'dishes', 'photos'])
    // A pin of yours counts as a session of the plan does.
    const pinned = run(s, { type: 'calendar/event-add', title: '', entryId: id(s, 'photos'), start: T0 + H / 2, end: T0 + H } as Action)
    expect(flow(go(pinned, byThePlan(pinned, T0))).slice(0, 3)).toEqual(['windows', 'photos', 'ferns'])
    // One that is over is no plan any more.
    expect(flow(go(s, byThePlan(s, T0 + 1.5 * H)))[0]).toBe('ferns')
    const none = planned(s)
    expect(byThePlan(none, T0)).toEqual(openFlow(none).map((e) => e.id))
  })

  it('moves a row past the next one of its own ledger, over all that stands between', () => {
    let s = run(emptyState(), { type: 'ledger/create', id: 'home', name: 'Home', criterion: '', glyph: 'house' } as Action, add('dishes', 'home'), add('invoice'), add('letter'), add('ferns', 'home'), add('taxes'), add('windows', 'home'))
    const mine = openFlow(s).filter((e) => e.ledgerId === 'home').map((e) => e.id)
    const to = (title: string, at: number) => placeAmong(s, mine, id(s, title), at)
    s = run(s, { type: 'entry/move', id: id(s, 'dishes'), toIndex: to('dishes', 1)! })
    expect(flow(s)).toEqual(['invoice', 'letter', 'ferns', 'dishes', 'taxes', 'windows'])
    const now = openFlow(s).filter((e) => e.ledgerId === 'home').map((e) => e.id)
    s = run(s, { type: 'entry/move', id: id(s, 'windows'), toIndex: placeAmong(s, now, id(s, 'windows'), 0)! })
    expect(flow(s)).toEqual(['invoice', 'letter', 'windows', 'ferns', 'dishes', 'taxes'])
    // Where it is, past an end it stands at, or one that is not among them: nothing to move.
    const last = openFlow(s).filter((e) => e.ledgerId === 'home').map((e) => e.id)
    expect([placeAmong(s, last, last[1], 1), placeAmong(s, last, last[2], 9), placeAmong(s, last, id(s, 'taxes'), 0)]).toEqual([null, null, null])
  })
})
