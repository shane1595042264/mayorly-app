import { describe, expect, it } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState, type Superset } from '@core/index'
import { EXAMPLES } from '../shared/words'
import { blankSet, setFromLine, setNamed, setSaid, SLOTS, slotAdded, slotFrom, slotMoved, slotOn, slotsSaid, slotStepped, slotTasks, slotValue } from './supersets'

let n = 0
const newId = () => `n${++n}`
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: 1_800_000_000_000, newId, random: () => 0.5, device: 'phone-1' }).state, s)
const world = () => run(emptyState(), { type: 'ledger/create', name: 'Study', criterion: '', glyph: 'book' }, { type: 'ledger/create', name: 'Home', criterion: '', glyph: 'house' }, { type: 'entry/capture', text: 'home: Clean the oven' }, { type: 'entry/capture', text: 'Buy stamps' })
const names = (s: MayorlyState, ss: Pick<Superset, 'slots'>) => ss.slots.map((x) => slotOn(s, x.target).name)

describe('a superset made on the phone', () => {
  it('begins with two ledgers, and is kept by the reducer as it stands', () => {
    const s = world()
    const ss = setNamed(s, blankSet(s, newId))
    expect([names(s, ss), ss.name]).toEqual([['Study', 'Home'], s.ledgers.map((l) => l.code).join(' / ')])
    const kept = run(s, { type: 'superset/save', superset: ss }).supersets[0]
    expect(kept).toMatchObject({ name: ss.name, rounds: 3, slots: ss.slots })
  })
  it('is read from one line, with the order in front of it or not', () => {
    const s = world()
    for (const line of [EXAMPLES.superset, `/ss ${EXAMPLES.superset}`, `/superset ${EXAMPLES.superset}`]) {
      const r = setFromLine(line, s.ledgers, newId)
      expect(r.ok && [slotsSaid(s, r.superset), r.superset.rounds]).toEqual(['Study 25, Home 10', 3])
    }
    expect(setFromLine('/ss garden 25', s.ledgers, newId).ok).toBe(false)
  })
  it('says what it comes to', () => {
    const s = world()
    const ss = blankSet(s, newId)
    expect(setSaid(ss)).toBe('3 rounds, 2h 30m of focus, 3h 15m in all')
    expect(setSaid({ ...ss, rounds: 1, slots: ss.slots.slice(0, 1) })).toBe('1 round, 25m of focus, 25m in all')
    expect(setSaid({ ...ss, rounds: 0 })).toBe('Round after round, 50m of focus in each, 55m a round')
  })
  it('puts a slot held where another one stands, and one step at a time without a hold', () => {
    const s = world()
    const slots = slotAdded(s, blankSet(s, newId).slots, newId)
    const [a, b, c] = slots
    expect(slotMoved(slots, a.id, c.id)).toEqual([b, c, a])
    expect(slotMoved(slots, c.id, a.id)).toEqual([c, a, b])
    expect(slotMoved(slots, a.id, 'gone')).toBe(slots)
    expect(slotStepped(slots, 0, 1)).toEqual([b, a, c])
    expect(slotStepped(slots, 0, -1)).toBe(slots)
  })
  it('takes no more slots than are kept', () => {
    const s = world()
    let slots = blankSet(s, newId).slots
    for (let i = 0; i < 20; i++) slots = slotAdded(s, slots, newId)
    expect(slots.length).toBe(SLOTS)
    expect(run(s, { type: 'superset/save', superset: { ...blankSet(s, newId), name: 'Long', slots } }).supersets[0].slots.length).toBe(SLOTS)
  })
  it('offers each ledger with its open tasks, those in none last, and says so of one that is gone', () => {
    const s = world()
    expect(slotTasks(s).map((g) => [g.ledger?.name ?? null, g.tasks.map((t) => t.title)])).toEqual([['Home', ['Clean the oven']], [null, ['Buy stamps']]])
    for (const t of [{ kind: 'ledger', ledgerId: 'x' }, { kind: 'entry', entryId: 'y' }] as const) expect(slotFrom(slotValue(t))).toEqual(t)
    expect(slotOn(s, { kind: 'entry', entryId: 'gone' })).toEqual({ name: 'A task that is gone', ledger: null, there: false })
  })
})
