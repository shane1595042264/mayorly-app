import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyState, reduce, sayLike, type Action, type Entry, type MayorlyState } from '@core/index'
import { sameFields } from '../lib/held'
import { useTaskList, type TaskList } from './TaskList'

vi.mock('../lib/art', async (real) => ({ ...(await real<typeof import('../lib/art')>()), art: () => undefined }))
vi.mock('../bridge', () => ({ bridge: {} }))
vi.mock('../store', () => ({ current: () => null, dispatch: () => {}, useNow: () => 0 }))

const T0 = Date.UTC(2026, 11, 28, 15)
const MIN = 60_000
let n = 0
const run = (s: MayorlyState, at: number, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: at, newId: () => `id${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const at = (s: MayorlyState, title: string) => s.entries.find((e) => e.title === title)!
const some = () => run(emptyState(), T0,
  { type: 'ledger/create', id: 'home', name: 'Home', code: 'HOM', criterion: '', glyph: 'house' } as Action,
  { type: 'entry/add', title: 'Water the ferns', ledgerId: 'home', estimateMin: null },
  { type: 'entry/add', title: 'Book the dentist', ledgerId: null, estimateMin: 20 },
  { type: 'entry/add', title: 'Send the invoice', ledgerId: null, estimateMin: null })

/** What the list says a row shows. */
function look(s: MayorlyState, e: Entry, now = T0, live = false): string {
  let list: TaskList | null = null
  renderToStaticMarkup(createElement(() => ((list = useTaskList(s, s.entries.map((x) => x.id), () => false)), null)))
  return list!.look(e, live, now)
}

describe('a row that did not change is not drawn again', () => {
  afterEach(() => sayLike({ h24: false }))

  it('after something was done to another one, or five seconds later', () => {
    const s = some()
    const after = run(s, T0, { type: 'entry/update', id: at(s, 'Book the dentist').id, patch: { title: 'Call the dentist' } }, { type: 'entry/complete', id: at(s, 'Send the invoice').id })
    const [was, is] = [at(s, 'Water the ferns'), at(after, 'Water the ferns')]
    // reduce copies it, and it is the same task all the same.
    expect([was === is, sameFields(was, is)]).toEqual([false, true])
    expect(look(after, is, T0 + 5000)).toBe(look(s, was))
    expect(sameFields(at(s, 'Book the dentist'), at(after, 'Call the dentist'))).toBe(false)
    expect(sameFields({ a: 1, b: undefined }, { a: 1, c: undefined } as never)).toBe(false)
  })

  it('and is where anything it shows is another', () => {
    const s = some()
    const e = at(s, 'Water the ferns')
    const line = look(s, e)
    // A ledger's code and colour stand in every row, and a chore of its name takes a choice away.
    expect(look(run(s, T0, { type: 'ledger/update', id: 'home', patch: { code: 'HSE' } }), e)).not.toBe(line)
    // And the sections there are, which its menu has.
    expect(look(run(s, T0, { type: 'section/add', ledgerId: 'home', name: 'Garden' }), e)).not.toBe(line)
    const p1 = run(s, T0, { type: 'entry/update', id: e.id, patch: { level: 1 } })
    expect(sameFields(e, at(p1, e.title))).toBe(false)
    expect(look(run(s, T0, { type: 'chore/add', title: 'Water the ferns' } as Action), e)).not.toBe(line)
    sayLike({ h24: true })
    expect(look(s, e)).not.toBe(line)
    sayLike({ h24: false })
    // Time on it, also what another device had.
    const worked = run(run(s, T0, { type: 'desk/deploy', mode: 'pomodoro', entryId: e.id }), T0 + 10 * MIN, { type: 'desk/standDown' })
    expect(look(worked, at(worked, e.title), T0 + 10 * MIN)).not.toBe(line)
    expect(look(worked, at(worked, e.title), T0 + 20 * MIN)).toBe(look(worked, at(worked, e.title), T0 + 10 * MIN))
  })

  it('goes by the minute where it says a day, and by the name of what it waits for', () => {
    let s = some()
    s = run(s, T0, { type: 'entry/update', id: at(s, 'Water the ferns').id, patch: { due: T0 + 5 * MIN } }, { type: 'entry/update', id: at(s, 'Send the invoice').id, patch: { wait: { kind: 'waiting', at: T0, on: at(s, 'Book the dentist').id } } })
    const due = at(s, 'Water the ferns')
    expect([look(s, due, T0 + 20_000) === look(s, due), look(s, due, T0 + MIN) === look(s, due)]).toEqual([true, false])
    const waits = at(s, 'Send the invoice')
    const renamed = run(s, T0, { type: 'entry/update', id: at(s, 'Book the dentist').id, patch: { title: 'Call the dentist' } })
    expect(look(renamed, at(renamed, 'Send the invoice'))).not.toBe(look(s, waits))
  })

  it('is always drawn while it is on the desk', () => {
    const s = some()
    let list: TaskList | null = null
    renderToStaticMarkup(createElement(() => ((list = useTaskList(s, [], () => false)), null)))
    expect(list!.look(s.entries[0], true, T0)).not.toBe(list!.look(s.entries[0], true, T0))
  })
})
