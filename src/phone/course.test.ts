import { describe, expect, it } from 'vitest'
import '@core/frozen.setup'
import { firstRunState, reduce, type Action, type MayorlyState } from '@core/index'
import { COURSE, courseOf, shownOf } from './course'
import { endings } from './endings'
import { glanceOf } from './glance'

const MIN = 60_000
const T0 = new Date('2026-11-11T09:00:00').getTime()

let n = 0
const ctx = (now: number) => ({ now, newId: () => `id-${n++}`, random: () => 0.5, device: 'phone' })
const go = (s: MayorlyState, now: number, ...actions: Action[]) => actions.reduce((st, a) => reduce(st, a, ctx(now)).state, s)

function desk(patch: Partial<MayorlyState['settings']> = {}) {
  let s = go(firstRunState(T0, () => `id-${n++}`), T0,
    { type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, longRestMin: 15, longRestEvery: 4, autoStartRest: true, autoStartFocus: true, ...patch } },
    { type: 'ledger/create', name: 'Garden', criterion: 'Anything that grows', glyph: 'plant' })
  s = go(s, T0, { type: 'entry/add', title: 'Water the ferns', ledgerId: s.ledgers[0].id, estimateMin: null }, { type: 'entry/add', title: 'Repot the fig', ledgerId: null, estimateMin: null })
  return go(s, T0, { type: 'desk/deploy', mode: 'pomodoro', entryId: s.entries[0].id })
}

describe('the blocks after the one on the desk', () => {
  it('are the ones the desk will run, each beginning where the one before it ends', () => {
    const s = desk()
    const blocks = courseOf(s, T0, 'phone')
    expect(blocks).toHaveLength(COURSE)
    expect(blocks.slice(0, 3).map(({ title, kind, start, end, rest }) => [title, kind, (start - T0) / MIN, (end! - T0) / MIN, !!rest])).toEqual([
      ['Rest', 'Rest', 25, 30, true],
      ['Water the ferns', 'Focus, round 2', 30, 55, false],
      ['Rest', 'Rest', 55, 60, true],
    ])
    // The very moments the notifications ring at.
    expect(blocks.map((b) => b.start)).toEqual(endings(s, T0, 'phone').slice(0, COURSE).map((e) => e.at))
    for (const [i, b] of blocks.slice(1).entries()) expect(b.start).toBe(blocks[i].end)
  })

  it('are called what the lock screen calls each of them once it is on, and Done clears the same', () => {
    let s = desk()
    for (const title of ['Dishes', 'Dust']) s = go(s, T0, { type: 'chore/add', title })
    for (const b of courseOf(s, T0, 'phone')) {
      const then = go(s, b.start, { type: 'desk/tick' })
      expect(shownOf(then, b.start, 'phone')!.show).toMatchObject({ title: b.title, kind: b.kind, color: b.color, start: b.start, end: b.end, done: b.done })
    }
  })

  it('end with a block that waits, and say how long that one is', () => {
    const [first, ...none] = courseOf(desk({ autoStartRest: false }), T0, 'phone')
    expect(first).toMatchObject({ title: 'Rest', kind: 'Rest, waiting to start', start: T0 + 25 * MIN, left: 5 * MIN })
    expect(first.end).toBeUndefined()
    expect(none).toEqual([])
  })

  it('leave out what is over by now', () => {
    expect(courseOf(desk(), T0 + 31 * MIN, 'phone')[0]).toMatchObject({ kind: 'Focus, round 2', start: T0 + 30 * MIN })
  })

  it('are none for a desk that stands', () => {
    expect(courseOf(go(desk(), T0 + MIN, { type: 'desk/pause' }), T0 + MIN, 'phone')).toEqual([])
    expect(courseOf(go(desk(), T0 + MIN, { type: 'desk/standDown' }), T0 + MIN, 'phone')).toEqual([])
  })
})

describe('the desk outside the app', () => {
  it('is the glance, with the blocks to come and what Done clears', () => {
    const s = desk()
    const { show } = shownOf(s, T0, 'phone')!
    expect(show).toMatchObject(glanceOf(s, T0, 'phone')!.show)
    expect(show.done).toBe(s.entries[0].id)
    expect(show.blocks).toHaveLength(COURSE)
    expect(show.rest).toBeUndefined()
    expect(show.waits).toBeUndefined()
  })

  it('is small enough for a Live Activity, however long the titles are', () => {
    let s = desk()
    s = go(s, T0, { type: 'entry/update', id: s.entries[0].id, patch: { title: '换盆'.repeat(400) } }, { type: 'chore/add', title: '擦'.repeat(120) })
    const { show } = shownOf(s, T0, 'phone')!
    expect(new TextEncoder().encode(JSON.stringify(show)).length).toBeLessThan(3500)
  })

  it('has no Done in a rest but for the chore that rest asks for', () => {
    const at = T0 + 26 * MIN
    const plain = shownOf(go(desk(), at, { type: 'desk/tick' }), at, 'phone')!.show
    expect(plain.rest).toBe(true)
    expect(plain.done).toBeUndefined()
    let s = go(desk(), T0, { type: 'chore/add', title: 'Dishes' })
    s = go(s, at, { type: 'desk/tick' })
    expect(shownOf(s, at, 'phone')!.show).toMatchObject({ rest: true, title: 'Dishes', done: s.chores[0].id })
  })

  it('has nothing to come while it is paused or waits, and tells the two apart', () => {
    const paused = shownOf(go(desk(), T0 + MIN, { type: 'desk/pause' }), T0 + MIN, 'phone')!.show
    expect(paused.paused).toBe(true)
    expect(paused.blocks).toBeUndefined()
    expect(paused.waits).toBeUndefined()
    const waits = shownOf(go(desk({ autoStartRest: false }), T0 + 26 * MIN, { type: 'desk/tick' }), T0 + 26 * MIN, 'phone')!.show
    expect(waits).toMatchObject({ paused: true, waits: true, rest: true })
  })

  it('has another key once what comes later is another, and the same while nothing changed', () => {
    const s = desk()
    const { key } = shownOf(s, T0, 'phone')!
    expect(shownOf(s, T0 + 5 * MIN, 'phone')!.key).toBe(key)
    expect(shownOf(go(s, T0 + MIN, { type: 'settings/update', patch: { shortRestMin: 10 } }), T0 + MIN, 'phone')!.key).not.toBe(key)
    // The same blocks on another object: nothing to send.
    expect(shownOf(go(s, T0 + MIN, { type: 'entry/capture', text: 'Buy soap' }), T0 + MIN, 'phone')!.key).toBe(key)
  })

  it('is nothing where the desk runs on another device', () => {
    expect(shownOf(go(desk(), T0, { type: 'desk/claim', name: 'iPhone' }), T0, 'another phone')).toBeNull()
  })
})
