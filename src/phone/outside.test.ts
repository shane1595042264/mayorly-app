import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import '@core/frozen.setup'
import { firstRunState, reduce, type Action, type MayorlyState } from '@core/index'
import { FOUND_MOST, foundOf, widgetFile } from './outside'
import { widgetsOf, type WidgetFile } from './widgets'

const MIN = 60_000
const HOUR = 60 * MIN
/** Wednesday, 9 AM in Chicago. */
const T0 = Date.UTC(2026, 10, 11, 15)

let n = 0
const go = (s: MayorlyState, now: number, ...actions: Action[]) => actions.reduce((st, a) => reduce(st, a, { now, newId: () => `id-${n++}`, random: () => 0.5, device: 'phone' }).state, s)
const account = (...lines: string[]) => {
  const s = firstRunState(T0, () => `id-${n++}`)
  return go(s, T0, { type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, autoStartRest: true, autoStartFocus: true, calendar: { ...s.settings.calendar, tz: 'America/Chicago' } } }, ...lines.map((text): Action => ({ type: 'entry/capture', text })))
}

describe('what the server says the widgets show', () => {
  it('is what the page writes for them, in every kind of day', () => {
    const plain = account('Send the form by today 5pm', 'Sweep the porch', 'Dentist letter tomorrow', 'Water the ferns today', 'Mop by yesterday', 'Wash the car friday 8am', 'Fold the laundry 90m')
    const on = go(plain, T0, { type: 'desk/deploy', mode: 'pomodoro', entryId: plain.entries.find((e) => e.title === 'Water the ferns')!.id })
    const many = account(...Array.from({ length: 9 }, (_, i) => `Pot ${i + 1} today`))
    const planned = go(plain, T0, { type: 'schedule/replan', windows: [{ start: T0, end: T0 + 8 * HOUR }], work: [], horizonEnd: T0 + 14 * HOUR })
    expect(planned.calendar.blocks.length).toBeGreaterThan(0)
    for (const s of [account(), plain, on, go(on, T0 + 5 * MIN, { type: 'desk/pause' }), go(on, T0 + 26 * MIN, { type: 'desk/tick' }), many, planned]) {
      for (const now of [T0 + 27 * MIN, T0 + 9 * HOUR, T0 + 40 * HOUR]) {
        for (const device of ['phone', 'another']) {
          const same: WidgetFile = widgetFile(s, now, device)
          expect(same).toEqual(widgetsOf(s, now, device))
        }
      }
    }
  })

  it('can be bundled by the server, which knows no alias', () => {
    expect(readFileSync('src/phone/outside.ts', 'utf8')).not.toMatch(/from '@core/)
  })
})

describe("the tasks in the phone's own search", () => {
  it('are the open ones, with where each is, and go as they are cleared', () => {
    let s = go(account(), T0, { type: 'ledger/create', name: 'Garden', criterion: 'plants', glyph: 'plant' })
    s = go(s, T0, { type: 'entry/capture', text: 'garden: Water the ferns' }, { type: 'entry/capture', text: 'Call the dentist' }, { type: 'leisure/add', title: 'A long game' })
    expect(foundOf(s).map(({ title, place }) => [title, place]).sort()).toEqual([['Call the dentist', 'Tray'], ['Water the ferns', 'Garden']])
    s = go(s, T0, { type: 'entry/complete', id: s.entries.find((e) => e.title === 'Call the dentist')!.id })
    expect(foundOf(s).map((t) => t.title)).toEqual(['Water the ferns'])
  })

  it('are no more than there is a use for', () => {
    const one = account('Pot 1').entries[0]
    const s = { ...account(), entries: Array.from({ length: FOUND_MOST + 50 }, (_, i) => ({ ...one, id: `pot-${i}`, title: `Pot ${i}` })) }
    expect(foundOf(s)).toHaveLength(FOUND_MOST)
  })
})
