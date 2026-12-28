import { describe, expect, it } from 'vitest'
import { emptyState, onDeskId, peekNext, reduce, type Action, type MayorlyState } from './index'

// A task that comes back leaves tomorrow's behind as it is cleared. The desk never goes on with that one by itself.

const MIN = 60_000
let now = Date.parse('2026-12-22T15:00:00Z')
let n = 0
const run = (s: MayorlyState, ...acts: (Action | string)[]) => acts.reduce((x, a) => reduce(x, typeof a === 'string' ? { type: 'entry/capture', text: a } : a, { now, newId: () => `i${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const start = (...lines: string[]) => {
  now = Date.parse('2026-12-22T15:00:00Z')
  const s = emptyState()
  s.settings.calendar.tz = 'America/New_York'
  return run(s, { type: 'ledger/create', name: 'Work', criterion: 'The job' } as Action, { type: 'ledger/create', name: 'Home', criterion: 'The house' } as Action, ...lines)
}
const named = (s: MayorlyState, title: string) => s.entries.find((e) => e.title === title && e.doneAt === null)!
const ledger = (s: MayorlyState, name: string) => s.ledgers.find((l) => l.name === name)!.id
const does = (s: MayorlyState, title: string) => {
  now += 5 * MIN
  return run(s, { type: 'entry/complete', id: named(s, title).id })
}

describe('a daily task done on the desk', () => {
  it('leaves its ledger\'s own time where nothing else is open there', () => {
    let s = start('home: Stretch every day', 'work: Mop')
    s = does(run(s, { type: 'desk/select', entryId: named(s, 'Stretch').id }), 'Stretch')
    expect(named(s, 'Stretch').notBefore).toBeGreaterThan(now)
    expect([s.desk.status, s.desk.block!.entryId, s.desk.block!.ledgerId]).toEqual(['running', null, ledger(s, 'Home')])
  })
  it('gives way to another of its ledger, however far down it is', () => {
    let s = start('home: Stretch every day', 'home: Water the ferns tomorrow', 'home: Mop')
    s = does(run(s, { type: 'desk/select', entryId: named(s, 'Stretch').id }), 'Stretch')
    expect(onDeskId(s)).toBe(named(s, 'Mop').id)
  })
  it('and out of the tray, to the next that is not put off', () => {
    let s = start('Stretch every day', 'Water the ferns tomorrow', 'work: Mop')
    s = does(run(s, { type: 'desk/select', entryId: named(s, 'Stretch').id }), 'Stretch')
    expect(onDeskId(s)).toBe(named(s, 'Mop').id)
  })
  it('is not what a superset turns to on that ledger\'s slot, nor what is said to come next', () => {
    let s = start('home: Stretch every day', 'work: Mop')
    const slot = (id: string, name: string) => ({ id, target: { kind: 'ledger' as const, ledgerId: ledger(s, name) }, minutes: 10 })
    s = run(s, { type: 'superset/save', superset: { id: 'mix', name: 'Mix', slots: [slot('a', 'Home'), slot('b', 'Work')], rounds: 0, restMin: 0, roundRestMin: 0, order: 'fixed', onClear: 'same' } } as unknown as Action, { type: 'desk/deploy', mode: 'superset', supersetId: 'mix' } as Action)
    s = does(s, 'Stretch')
    s = run(s, { type: 'desk/skip' })
    expect(onDeskId(s)).toBe(named(s, 'Mop').id)
    expect(peekNext(s, now)).toMatchObject({ entryId: null, ledgerId: ledger(s, 'Home') })
    s = run(s, { type: 'desk/skip' })
    expect([s.desk.block!.entryId, s.desk.block!.ledgerId]).toEqual([null, ledger(s, 'Home')])
  })
  it('nor what a session that was parked on it comes back to', () => {
    let s = start('home: Stretch every day', 'work: Mop')
    s = run(s, { type: 'desk/select', entryId: named(s, 'Stretch').id })
    now += 5 * MIN
    s = run(s, { type: 'desk/deploy', mode: 'pomodoro', entryId: named(s, 'Mop').id } as Action)
    s = does(s, 'Stretch')
    s = run(s, { type: 'desk/switch' })
    expect([s.desk.block!.entryId, s.desk.block!.ledgerId]).toEqual([null, ledger(s, 'Home')])
  })
  it('and can be started by hand all the same', () => {
    let s = start('home: Stretch every day')
    s = does(run(s, { type: 'desk/select', entryId: named(s, 'Stretch').id }), 'Stretch')
    const next = named(s, 'Stretch').id
    expect(onDeskId(run(s, { type: 'desk/select', entryId: next }))).toBe(next)
  })
})
