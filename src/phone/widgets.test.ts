import { describe, expect, it } from 'vitest'
import '@core/frozen.setup'
import { firstRunState, reduce, type Action, type MayorlyState } from '@core/index'
import { COUCH_COLOR } from '../shared/pulse'
import { placesOf, widgetsOf } from './widgets'

const MIN = 60_000
const HOUR = 60 * MIN
const TZ = 'America/Chicago'
/** Wednesday, 9 AM there. */
const T0 = Date.UTC(2026, 10, 11, 15)

let n = 0
const ctx = (now: number) => ({ now, newId: () => `id-${n++}`, random: () => 0.5, device: 'phone' })
const go = (s: MayorlyState, now: number, ...actions: Action[]) => actions.reduce((st, a) => reduce(st, a, ctx(now)).state, s)
const account = () => {
  const s = firstRunState(T0, () => `id-${n++}`)
  return go(s, T0, { type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, autoStartRest: true, autoStartFocus: true, calendar: { ...s.settings.calendar, tz: TZ } } })
}
const add = (s: MayorlyState, ...lines: string[]) => go(s, T0, ...lines.map((text): Action => ({ type: 'entry/capture', text })))
const titles = (s: MayorlyState, day = 0, now = T0) => widgetsOf(s, now, 'phone').days[day].tasks.map((t) => t.title)

describe('the tasks in a widget', () => {
  it('are the ones for today, with their time, and none that has no day', () => {
    const s = add(account(), 'Send the form by today 5pm', 'Sweep the porch', 'Dentist letter tomorrow', 'Water the ferns today')
    const [today, tomorrow] = widgetsOf(s, T0, 'phone').days
    expect(today.tasks.map((t) => [t.title, t.at?.replace(/\s/, ' ')])).toEqual([['Send the form', '5:00 PM'], ['Water the ferns', undefined]])
    expect(today.tasks[0].due).toBe(T0 + 8 * HOUR)
    // Known today: what is still open then, and what is for that day.
    expect(tomorrow.tasks.map((t) => [t.title, t.at])).toEqual([['Send the form', 'late'], ['Water the ferns', 'late'], ['Dentist letter', undefined]])
  })

  it('change at each midnight of the calendar', () => {
    const { days } = widgetsOf(add(account(), 'Mop tomorrow'), T0, 'phone')
    const midnight = Date.UTC(2026, 10, 12, 6)
    expect(days.map((d) => d.from)).toEqual([midnight - 24 * HOUR, midnight, midnight + 24 * HOUR])
  })

  it('are six at most, and it says how many more there are', () => {
    const s = add(account(), ...['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'].map((x) => `Pot ${x} today`))
    const [today] = widgetsOf(s, T0, 'phone').days
    expect(today.tasks).toHaveLength(6)
    expect(today.more).toBe(2)
  })

  it('leave out the one on the desk today', () => {
    let s = add(account(), 'Water the ferns today', 'Mop today')
    s = go(s, T0, { type: 'desk/deploy', mode: 'pomodoro', entryId: s.entries.find((e) => e.title === 'Mop')!.id })
    expect(titles(s)).toEqual(['Water the ferns'])
    expect(titles(s, 1)).toContain('Mop')
  })
})

describe('the file', () => {
  it('is the same through a block, a pause and an hour with nothing on, so nothing is written for the time alone', () => {
    let s = add(account(), 'Water the ferns today')
    const same = (st: MayorlyState, a: number, b: number) => expect(JSON.stringify(widgetsOf(st, b, 'phone'))).toBe(JSON.stringify(widgetsOf(st, a, 'phone')))
    same(s, T0, T0 + HOUR)
    s = go(s, T0, { type: 'desk/deploy', mode: 'pomodoro', entryId: s.entries.at(-1)!.id })
    expect(widgetsOf(s, T0, 'phone').desk).toMatchObject({ title: 'Water the ferns', start: T0, end: T0 + 25 * MIN })
    same(s, T0 + 1, T0 + 20 * MIN)
    const paused = go(s, T0 + 5 * MIN, { type: 'desk/pause' })
    expect(widgetsOf(paused, T0 + 6 * MIN, 'phone').desk).toMatchObject({ paused: true, start: 0, end: 25 * MIN, left: 20 * MIN })
    same(paused, T0 + 6 * MIN, T0 + 50 * MIN)
  })

  it('has no desk where that runs elsewhere, and none that stands', () => {
    const s = add(account(), 'Water the ferns today')
    expect(widgetsOf(s, T0, 'phone').desk).toBeNull()
    expect(widgetsOf(go(s, T0, { type: 'desk/claim', name: 'iPhone' }, { type: 'desk/deploy', mode: 'pomodoro' }), T0, 'another phone').desk).toBeNull()
  })
})

describe('where a shared line may go', () => {
  it('is the tray, each ledger and the couch, and the word for each really files it there', () => {
    let s = go(account(), T0, ...['Garden', 'Back office', '花园'].map((name): Action => ({ type: 'ledger/create', name, criterion: 'x', glyph: 'plant' })))
    s = { ...s, ledgers: s.ledgers.filter((l) => ['Garden', 'Back office', '花园'].includes(l.name)) }
    const places = placesOf(s)
    expect(places[0]).toEqual({ prefix: '', name: 'Tray' })
    expect(places.at(-1)).toEqual({ prefix: 'couch', name: 'Couch', color: COUCH_COLOR })
    expect(places.map((p) => p.name)).toEqual(expect.arrayContaining(['Garden', 'Back office']))
    for (const p of places.slice(1, -1)) {
      const after = go(s, T0, { type: 'entry/capture', text: `${p.prefix}: Fern care https://example.com/ferns` })
      expect(after.entries.at(-1)).toMatchObject({ title: 'Fern care https://example.com/ferns', ledgerId: s.ledgers.find((l) => l.name === p.name)!.id })
    }
  })
})
