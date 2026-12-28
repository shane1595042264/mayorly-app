import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyState, openFlow, reduce, type Action, type Entry, type MayorlyState } from '@core/index'
import { flowSaid, inOrder, placeAt, seenIn, sideGroups } from './flowlist'
import { placeOf } from './tasks'

const TZ = 'America/Chicago'
/** Tuesday 22 December 2026, 10:00 in Chicago. */
const NOW = Date.parse('2026-12-22T10:00:00-06:00')
const at = (iso: string) => Date.parse(iso)

let n = 0
const ctx = { now: NOW, newId: () => `id-${++n}`, random: () => 0.5, device: 'phone-1', deviceName: 'iPhone' }
const run = (s: MayorlyState, ...actions: Action[]) => actions.reduce((x, a) => reduce(x, a, ctx as never).state, s)
const task = (s: MayorlyState, title: string) => s.entries.find((e) => e.title === title)!
const titles = (l: Entry[]) => l.map((e) => e.title)
const flow = (s: MayorlyState) => titles(openFlow(s))

/** Six tasks in the flow: one late, two for today, one each for two days to come, one with no day. */
function week(): MayorlyState {
  let s = run(emptyState(), { type: 'settings/update', patch: { calendar: { ...emptyState().settings.calendar, tz: TZ } } })
  for (const title of ['wash the car', 'water the ferns', 'book the dentist', 'sort the photos', 'mend the fence', 'call the plumber']) s = run(s, { type: 'entry/add', title, ledgerId: null, estimateMin: null })
  const set = (title: string, patch: Partial<Pick<Entry, 'due' | 'notBefore'>>): Action => ({ type: 'entry/update', id: task(s, title).id, patch })
  return run(s,
    set('book the dentist', { due: at('2026-12-21T17:00:00-06:00') }),
    set('water the ferns', { due: at('2026-12-22T23:59:00-06:00') }),
    set('sort the photos', { due: at('2026-12-22T18:00:00-06:00') }),
    set('mend the fence', { due: at('2026-12-26T23:59:00-06:00') }),
    set('call the plumber', { notBefore: at('2026-12-23T00:00:00-06:00') }),
  )
}

beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ['Date'] }))
afterEach(() => void vi.useRealTimers())

describe('the flow, a side at a time', () => {
  it('has all of it in its own order', () => {
    const s = week()
    const [g, ...none] = sideGroups(s, 'all', NOW)
    expect([titles(g.tasks), g.title, none.length]).toEqual([flow(s), null, 0])
  })
  it('has today with what is late first, late alone, and later day by day', () => {
    const s = week()
    const of = (side: Parameters<typeof sideGroups>[1]) => sideGroups(s, side, NOW).filter((g) => g.key !== 'planned').map((g) => [g.title, titles(g.tasks)])
    expect(of('today')).toEqual([['Late', ['book the dentist']], ['Today', ['water the ferns', 'sort the photos']]])
    expect(of('late')).toEqual([[null, ['book the dentist']]])
    expect(of('later')).toEqual([['Tomorrow, Dec 23', ['call the plumber']], ['Saturday, Dec 26', ['mend the fence']]])
  })
  it('says how much there is', () => {
    expect(flowSaid(week(), NOW)).toBe('6 open, 2 for today, 1 late')
    expect(flowSaid(emptyState(), NOW)).toBe('0 open')
  })
  it('lets only what is in the flow’s own order be carried', () => {
    expect(['list', 'today', 'day:2026-12-23', 'late', 'planned'].map((key) => inOrder({ key: key as never }))).toEqual([true, true, true, false, false])
  })
})

describe('a place in it', () => {
  const move = (s: MayorlyState, title: string, over: string) => run(s, { type: 'entry/move', id: task(s, title).id, toIndex: placeAt(s, task(s, over).id)! })
  it('is taken from the one it is carried to, up and down alike', () => {
    const s = week()
    expect(flow(move(s, 'wash the car', 'sort the photos'))).toEqual(['water the ferns', 'book the dentist', 'sort the photos', 'wash the car', 'mend the fence', 'call the plumber'])
    expect(flow(move(s, 'call the plumber', 'water the ferns'))).toEqual(['wash the car', 'call the plumber', 'water the ferns', 'book the dentist', 'sort the photos', 'mend the fence'])
    expect(placeAt(s, 'gone')).toBeNull()
  })
  it('goes past the next one seen where the sheet was opened, and not only past the next one there is', () => {
    let s = week()
    const today = sideGroups(s, 'today', NOW).find((g) => g.key === 'today')!
    const seen = seenIn(s, today)!
    const ferns = task(s, 'water the ferns').id
    const p = placeOf(openFlow(s), ferns, seen)!
    expect([p.words, p.up]).toEqual(['First of 2 for today. 2 of 6 in all', null])
    s = run(s, { type: 'entry/move', id: ferns, toIndex: p.down! })
    expect(titles(sideGroups(s, 'today', NOW).find((g) => g.key === 'today')!.tasks)).toEqual(['sort the photos', 'water the ferns'])
    expect(placeOf(openFlow(s), ferns, seen)!.words).toBe('2 of 2 for today, after sort the photos. 4 of 6 in all')
  })
  it('is the whole flow’s for one that left that list on its sheet', () => {
    let s = week()
    const seen = seenIn(s, sideGroups(s, 'today', NOW).find((g) => g.key === 'today')!)!
    const { id } = task(s, 'water the ferns')
    s = run(s, { type: 'entry/update', id, patch: { due: null } })
    expect(placeOf(openFlow(s), id, seen)!.words).toBe('2 of 6, after wash the car')
  })
})
