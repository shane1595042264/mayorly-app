import { describe, expect, it } from 'vitest'
import { emptyState, firstRunState, quickSwitch, reduce, type Action, type Ctx, type MayorlyState } from '../core/index'
import { trayDesk } from './traydesk'

const T0 = Date.UTC(2026, 11, 28, 15)
const MIN = 60_000
let n = 0
const at = (now: number): Ctx => ({ now, newId: () => `id${++n}`, random: () => 0.5, device: 'test' })
const run = (s: MayorlyState, now: number, ...actions: Action[]) => actions.reduce((st, a) => reduce(st, a, at(now)).state, s)
const time = (t: number) => `+${(t - T0) / MIN}`
const start = (s: MayorlyState, title: string, now: number) => run(s, now, { type: 'desk/select', entryId: s.entries.find((e) => e.title === title)!.id })

function desk() {
  let s = run(firstRunState(T0, () => `f${++n}`), T0, { type: 'entry/capture', text: 'do the dishes' }, { type: 'entry/capture', text: 'outline the essay' }, { type: 'entry/capture', text: 'couch: the next episode' })
  s = run(s, T0, { type: 'desk/deploy', mode: 'pomodoro', entryId: s.entries.find((e) => e.title === 'do the dishes')!.id })
  return s
}

describe('the tray and the desk', () => {
  it('says an empty desk plainly, with nothing to press', () => {
    const d = trayDesk(emptyState(), T0, time)
    expect(d).toMatchObject({ status: 'Nothing on the desk', pause: { on: false }, switch: { label: 'Switch', go: null }, done: { label: 'Done', go: null } })
  })
  it('says what runs and until when, and that it is paused', () => {
    const s = desk()
    expect(trayDesk(s, T0 + 5 * MIN, time)).toMatchObject({ status: 'do the dishes, until +25', pause: { label: 'Pause', on: true } })
    const held = run(s, T0 + 5 * MIN, { type: 'desk/pause' })
    expect(trayDesk(held, T0 + 6 * MIN, time)).toMatchObject({ status: 'Paused: do the dishes', pause: { label: 'Resume' } })
  })
  it('switches as a tap of the shortcut does, inside one sitting too', () => {
    // The two tasks share a sitting, so nothing is parked: the menu's Switch was greyed out here.
    const s = start(desk(), 'outline the essay', T0 + 5 * MIN)
    expect(s.desk.holster).toBeNull()
    const d = trayDesk(s, T0 + 6 * MIN, time)
    expect(d.switch).toEqual({ label: 'Switch to do the dishes', go: quickSwitch(s) })
    const back = run(s, T0 + 6 * MIN, d.switch.go!)
    expect(back.entries.find((e) => e.id === back.desk.block!.entryId)!.title).toBe('do the dishes')
  })
  it('is done with whatever the shortcut would clear, a couch item too', () => {
    const s = desk()
    const d = trayDesk(s, T0 + MIN, time)
    expect(d.done.label).toBe('Done with do the dishes')
    expect(run(s, T0 + MIN, d.done.go!).entries.find((e) => e.title === 'do the dishes')!.doneAt).not.toBeNull()
    // The couch wants a coin in hand.
    const rich: MayorlyState = { ...s, tokens: [{ id: 'gift', at: T0, amount: 9, reason: 'harvest', tomatoes: 9, sittingId: 'old' }] }
    const couch = run(rich, T0 + 2 * MIN, { type: 'desk/select', leisureId: rich.leisure[0].id })
    expect(couch.desk.block?.kind).toBe('leisure')
    expect(trayDesk(couch, T0 + 3 * MIN, time)).toMatchObject({
      status: 'the next episode, until +25',
      done: { label: 'Done with the next episode', go: { type: 'leisure/clear', id: rich.leisure[0].id } },
    })
  })
  it('is done with the chore a rest asks for', () => {
    const s = run(desk(), T0, { type: 'chore/add', title: 'water the ferns' })
    const rest = run(s, T0 + 26 * MIN, { type: 'desk/tick' }, { type: 'desk/resume' })
    expect(rest.desk.block?.kind).toBe('rest')
    const d = trayDesk(rest, T0 + 27 * MIN, time)
    expect(d.status).toMatch(/^Rest/)
    expect(d.done).toMatchObject({ label: 'Chore done: water the ferns', go: { type: 'chore/done' } })
    const after = run(rest, T0 + 27 * MIN, d.done.go!)
    expect(trayDesk(after, T0 + 27 * MIN + 1000, time)).toMatchObject({ soon: true, done: { go: null } })
  })
  it('cuts a long title, whole letters only', () => {
    const long = `${'a very long title '.repeat(5)}`
    const s = run(firstRunState(T0, () => `f${++n}`), T0, { type: 'entry/capture', text: long })
    const on = run(s, T0, { type: 'desk/deploy', mode: 'pomodoro', entryId: s.entries[0].id })
    expect(trayDesk(on, T0, time).done.label.length).toBeLessThan(60)
  })
})
