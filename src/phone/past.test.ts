import { describe, expect, it } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '@core/index'
import { byDay, clearedOnes, daysLeft, daysLeftSaid, pastDay, thrownOnes, tookOf, withWords } from './past'
import { dayInitial, recordOf, stretchOf, stretchSaid } from './record'

// By the phone's own clock, whatever zone the tests run in.
const day = (d: number, h = 10, min = 0) => new Date(2026, 11, d, h, min).getTime()
const MIN = 60_000

let n = 0
const ctx = (now: number) => ({ now, newId: () => `id-${++n}`, random: () => 0.5, device: 'phone-1', deviceName: 'iPhone' })
const run = (s: MayorlyState, now: number, ...actions: Action[]) => actions.reduce((x, a) => reduce(x, a, ctx(now) as never).state, s)
const id = (s: MayorlyState, title: string) => ([...s.entries, ...s.trash].find((e) => e.title === title) ?? s.leisure.find((x) => x.title === title))!.id

/** Two days of work in two ledgers, a film finished, one task thrown away. */
function lived(): MayorlyState {
  let s = run(emptyState(), day(20), { type: 'ledger/create', name: 'Home', code: 'HOM', criterion: '', glyph: 'House' as never }, { type: 'ledger/create', name: 'Garden', code: 'GRD', criterion: '', glyph: 'Leaf' as never })
  const [home, garden] = s.ledgers.map((l) => l.id)
  s = run(s, day(20), ...[['wash the car', home], ['water the ferns', garden], ['sort the photos', home], ['call the plumber', null]].map(([title, ledgerId]): Action => ({ type: 'entry/add', title: title as string, ledgerId, estimateMin: null })), { type: 'leisure/add', title: 'a long film' })
  s = run(s, day(20), { type: 'entry/note', id: id(s, 'sort the photos'), text: 'the box in the attic' })
  const work = (title: string, from: number, min: number, ledgerId: string) => {
    s = run(s, from, { type: 'desk/deploy', mode: 'pomodoro', entryId: id(s, title), ledgerId })
    for (let t = 1; t <= min; t++) s = run(s, from + t * MIN, { type: 'desk/tick' })
    s = run(s, from + min * MIN, { type: 'desk/standDown' })
  }
  work('wash the car', day(21, 10), 20, home)
  s = run(s, day(21, 11), { type: 'entry/complete', id: id(s, 'wash the car') }, { type: 'leisure/clear', id: id(s, 'a long film') })
  work('water the ferns', day(22, 9), 10, garden)
  s = run(s, day(22, 10), { type: 'entry/complete', id: id(s, 'water the ferns') })
  return run(s, day(22, 11), { type: 'entry/delete', id: id(s, 'call the plumber') })
}
const NOW = day(22, 12)

describe('what was cleared', () => {
  it('is there by day, the last first, the couch with it', () => {
    const list = byDay(clearedOnes(lived()), NOW)
    expect(list.map((d) => [d.title, d.items.map((x) => x.title).sort()])).toEqual([['Today', ['water the ferns']], ['Yesterday', ['a long film', 'wash the car']]])
  })
  it('says what each took', () => {
    const s = lived()
    const took = tookOf(s, clearedOnes(s).find((x) => x.title === 'wash the car')!, NOW)
    expect([Math.round(took.ms / MIN), took.tomatoes]).toEqual([20, 20 / s.settings.focusMin])
  })
  it('is found by its words, its notes and its ledger', () => {
    const s = lived()
    const done = run(s, NOW, { type: 'entry/complete', id: id(s, 'sort the photos') })
    const is = (words: string) => withWords(done, clearedOnes(done), words).map((x) => x.title).sort()
    expect([is('ATTIC'), is('garden'), is('hom'), is('couch film'), is('nothing like it')]).toEqual([['sort the photos'], ['water the ferns'], ['sort the photos', 'wash the car'], ['a long film'], []])
    expect(is(' ')).toHaveLength(4)
  })
  it('names a day the way one says it, with its year once that is another', () => {
    expect([pastDay(day(22, 0), NOW), pastDay(day(21, 0), NOW)]).toEqual(['Today', 'Yesterday'])
    expect(pastDay(day(16, 0), NOW)).toMatch(/16/)
    expect(pastDay(day(16, 0), NOW)).not.toMatch(/2026/)
    expect(pastDay(new Date(2025, 5, 3).getTime(), NOW)).toMatch(/2025/)
  })
})

describe('what was thrown away', () => {
  it('is there for thirty days, and what left the couch list for good', () => {
    const s = run(lived(), NOW, { type: 'leisure/add', title: 'a board game' })
    const t = run(s, NOW, { type: 'leisure/delete', id: id(s, 'a board game') })
    expect(thrownOnes(t, NOW).map((x) => [x.title, x.kind])).toEqual([['a board game', 'couch'], ['call the plumber', 'entry']])
    expect(thrownOnes(t, NOW + 31 * 24 * 60 * MIN).map((x) => x.title)).toEqual(['a board game'])
  })
  it('says how long is left', () => {
    expect([daysLeft(NOW, NOW), daysLeft(NOW - 29.5 * 24 * 60 * MIN, NOW), daysLeft(0, NOW)]).toEqual([30, 1, 0])
    expect([daysLeftSaid(12), daysLeftSaid(1)]).toEqual(['12 days left', 'gone for good within a day'])
  })
})

describe('the record', () => {
  it('has the days of a day, a week and a month', () => {
    // 22 December 2026 is a Tuesday.
    expect(stretchOf('day', NOW)).toEqual({ start: day(22, 0), end: day(23, 0), days: [day(22, 0)] })
    const week = stretchOf('week', NOW)
    expect([week.start, week.end, week.days.length]).toEqual([day(20, 0), day(27, 0), 7])
    expect(stretchOf('week', NOW, 1).end).toBe(week.start)
    const month = stretchOf('month', NOW)
    expect([month.start, month.end, month.days.length]).toEqual([day(1, 0), new Date(2027, 0, 1).getTime(), 31])
    expect(stretchOf('month', new Date(2026, 2, 31, 12).getTime(), 1).days).toHaveLength(28)
  })
  it('has a week from Monday where a week begins then', () => {
    expect([stretchOf('week', NOW, 0, 1).start, stretchOf('week', day(20, 12), 0, 1).start, stretchOf('week', NOW, 1, 6).start]).toEqual([day(21, 0), day(14, 0), day(12, 0)])
  })
  it('says which one it is, and what stands under a bar', () => {
    const said = (span: 'day' | 'week' | 'month', back: number) => stretchSaid(span, stretchOf(span, NOW, back), back)
    expect([said('day', 0), said('day', 1), said('week', 0)]).toEqual(['Today', 'Yesterday', 'This week'])
    expect([said('day', 2), said('week', 1), said('month', 1)]).toEqual([expect.stringContaining('20'), expect.stringMatching(/13.* to .*19/), expect.stringContaining('2026')])
    expect([0, 1, 7, 8, 28].map((i) => dayInitial('month', NOW, i))).toEqual(['1', '', '8', '', '29'])
    expect(dayInitial('week', NOW, 2)).toHaveLength(1)
  })
  it('counts the time and what was cleared, by ledger and by day', () => {
    const s = lived()
    const r = recordOf(s, stretchOf('week', NOW), NOW)
    expect([r.focusMs / MIN, r.cleared]).toEqual([30, 2])
    expect(r.byLedger.map((b) => [s.ledgers.find((l) => l.id === b.ledgerId)?.name, b.focusMs / MIN, b.cleared])).toEqual([['Home', 20, 1], ['Garden', 10, 1]])
    expect(r.days.map((d) => [d.focusMs / MIN, d.cleared])).toEqual([[0, 0], [20, 1], [10, 1], [0, 0], [0, 0], [0, 0], [0, 0]])
    expect(recordOf(s, stretchOf('day', NOW), NOW)).toMatchObject({ focusMs: 10 * MIN, cleared: 1 })
    expect(recordOf(s, stretchOf('week', NOW, 1), NOW)).toMatchObject({ focusMs: 0, cleared: 0, byLedger: [] })
  })
  it('splits a run over midnight between its two days', () => {
    let s = run(emptyState(), day(20), { type: 'settings/update', patch: { focusMin: 60 } }, { type: 'entry/add', title: 'sort the photos', ledgerId: null, estimateMin: null })
    s = run(s, day(20, 23, 40), { type: 'desk/deploy', mode: 'pomodoro', entryId: s.entries[0].id, ledgerId: null })
    s = run(s, day(21, 0, 10), { type: 'desk/standDown' })
    expect(recordOf(s, stretchOf('week', NOW), NOW).days.slice(0, 2).map((d) => d.focusMs / MIN)).toEqual([20, 10])
  })
})
