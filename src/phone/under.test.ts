import { describe, expect, it } from 'vitest'
import { firstRunState, reduce, type Action } from '@core/index'
import { foundUnder, partOf } from './under'

const T0 = new Date(2026, 11, 14, 9).getTime()

function world() {
  let n = 0
  const ctx = { now: T0, newId: () => `id-${++n}`, random: () => 0.5, device: 'phone' }
  let s = firstRunState(T0, ctx.newId)
  const run = (a: Action) => (s = reduce(s, a, ctx).state)
  const add = (id: string, title: string) => run({ type: 'entry/add', id, title, ledgerId: null, estimateMin: null })
  add('sink', 'Mend the sink')
  add('ferns', 'Water the ferns')
  add('trip', 'Pack for the lake')
  add('lamp', 'Buy a lamp')
  run({ type: 'entry/note', id: 'sink', text: 'The plumber said Tuesday, before noon.' })
  run({ type: 'entry/subtask-add', id: 'trip', text: 'Ask the plumber about the key' })
  run({ type: 'entry/update', id: 'ferns', patch: { tags: ['balcony'] } })
  return { get s() { return s }, run }
}
const said = (w: ReturnType<typeof world>, q: string, but: string[] = []) => foundUnder(w.s, q, T0, new Set(but)).map((f) => [f.kind, f.id, partOf(f) + (f.hit?.pieces.filter((p) => p.on).map((p) => p.text).join('+') ?? '')])

describe('what the picker finds under a title', () => {
  it('has the notes, the checklist and the tags, with the words themselves', () => {
    const w = world()
    expect(said(w, 'plumber')).toEqual([['entry', 'sink', 'Notes: plumber'], ['entry', 'trip', 'Checklist: plumber']])
    expect(said(w, 'balcony')).toEqual([['entry', 'ferns', 'balcony']])
  })

  it('leaves what shows already, and what its title found, to the rows above', () => {
    const w = world()
    expect(said(w, 'plumber', ['sink'])).toEqual([['entry', 'trip', 'Checklist: plumber']])
    expect(said(w, 'lamp')).toEqual([])
  })

  it('has what no pick can start as well: an event, and what was thrown away', () => {
    const w = world()
    w.run({ type: 'calendar/event-add', title: 'Plumber', start: T0 + 86_400_000, end: T0 + 90_000_000 })
    w.run({ type: 'entry/delete', id: 'lamp' })
    expect(said(w, 'plumber').map(([kind]) => kind)).toEqual(['entry', 'entry', 'event'])
    expect(said(w, 'lamp')).toEqual([['trash', 'lamp', '']])
  })
})
