import { describe, expect, it } from 'vitest'
import { epochOf, readLine } from './when'
import { emptyState } from './seed'
import { reduce, type Action } from './reducer'
import type { HudEvent, MayorlyState } from './model'
import { zonedEpoch } from './zone'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const day = (d: string, min: number | null = null, whole: 'start' | 'end' = 'end') => epochOf({ day: d, min }, TZ, whole)
function world(at = NOW) {
  let n = 0
  const ctx = { now: at, newId: () => `id${++n}`, random: () => 0.5, device: 'mac' }
  const base = emptyState()
  const w = { s: { ...base, settings: { ...base.settings, calendar: { ...base.settings.calendar, tz: TZ } } } as MayorlyState, ev: [] as HudEvent[], ctx, do: (a: Action) => { const r = reduce(w.s, a, ctx); w.s = r.state; w.ev = r.events; return w }, find: (t: string) => w.s.entries.find((e) => e.title === t)! }
  w.do({ type: 'ledger/create', name: 'Work', code: 'WRK', glyph: 'briefcase', criterion: '' } as Action)
  w.do({ type: 'ledger/create', name: 'Home', code: 'HOM', glyph: 'house', criterion: '' } as Action)
  return w
}
const ids = (w: ReturnType<typeof world>) => w.s.entries.filter((e) => e.doneAt === null).map((e) => e.id)

describe('a line that says when', () => {
  it('lands with its day, its length and its ledger, and without those words', () => {
    const w = world().do({ type: 'entry/capture', text: 'wrk: send the form by friday 5pm ~30' })
    expect(w.s.entries[0]).toMatchObject({ title: 'send the form', estimateMin: 30, due: day('2027-01-01', 17 * 60), ledgerId: w.s.ledgers[0].id })
    w.do({ type: 'entry/capture', text: 'call the plumber 15m tomorrow' })
    expect(w.s.entries[1]).toMatchObject({ title: 'call the plumber', estimateMin: 15, due: day('2026-12-29'), notBefore: day('2026-12-29', null, 'start') })
  })
  it('keeps its day whatever the clerk calls it', () => {
    const w = world()
    const filing = { title: 'Send form', ledgerId: w.s.ledgers[0].id, estimateMin: null, log: 'filed', model: 'm', confidence: 'sure' as const }
    w.do({ type: 'entry/capture', text: 'send the form by friday', filing })
    expect(w.find('Send form')).toMatchObject({ due: day('2027-01-01') })
    w.do({ type: 'entry/capture', text: 'send the other form by friday', filing: { ...filing, title: 'Send the other form by Friday' } })
    expect(w.find('Send the other form')).toMatchObject({ due: day('2027-01-01') })
  })
  it('says so as it is typed', () => {
    const w = world()
    expect(readLine('hom: water the ferns sat', w.s.ledgers, NOW, TZ)).toMatchObject({ title: 'water the ferns', ledgerId: w.s.ledgers[1].id, due: day('2027-01-02') })
    expect(readLine('couch: watch the finale tonight', w.s.ledgers, NOW, TZ)).toMatchObject({ leisure: true, title: 'watch the finale tonight' })
  })
})

describe('many at once', () => {
  const four = () => { const w = world(); for (const t of ['one', 'two', 'three', 'four']) w.do({ type: 'entry/capture', text: t }); return w }
  it('moves, dates and measures them in one step', () => {
    const w = four()
    w.do({ type: 'entry/batch', ids: ids(w).slice(0, 3), patch: { ledgerId: w.s.ledgers[1].id, estimateMin: 25, due: day('2027-01-05') } })
    expect(w.s.entries.map((e) => [e.ledgerId === w.s.ledgers[1].id, e.estimateMin, e.due ?? null])).toEqual([[true, 25, day('2027-01-05')], [true, 25, day('2027-01-05')], [true, 25, day('2027-01-05')], [false, null, null]])
  })
  it('clears and deletes them, each into its place', () => {
    const w = four()
    const [a, b, c] = ids(w)
    w.do({ type: 'entry/batch', ids: [a, b], to: 'clear' })
    expect(w.ev.filter((e) => e.type === 'cleared')).toHaveLength(2)
    w.do({ type: 'entry/batch', ids: [a, c, 'nobody'], to: 'delete' })
    expect([ids(w).length, w.s.trash.map((t) => t.id)]).toEqual([1, [c]])
    w.do({ type: 'entry/batch', ids: ids(w), to: 'couch' })
    expect([ids(w).length, w.s.leisure.map((l) => l.title)]).toEqual([0, ['four']])
  })
  it('puts them off to a day, a due that falls before it going along at its time', () => {
    const w = four()
    const [a, b, c] = ids(w)
    w.do({ type: 'entry/update', id: a, patch: { due: day('2026-12-28', 17 * 60) } }).do({ type: 'entry/update', id: b, patch: { due: day('2027-01-08') } })
    w.do({ type: 'entry/batch', ids: [a, b, c], to: { day: '2026-12-29' } })
    expect(w.s.entries.slice(0, 3).map((e) => [e.notBefore, e.due ?? null])).toEqual([
      [day('2026-12-29', null, 'start'), day('2026-12-29', 17 * 60)], [day('2026-12-29', null, 'start'), day('2027-01-08')], [day('2026-12-29', null, 'start'), null],
    ])
  })
  it('the flow goes on past what is put off, and stands up when only that is left', () => {
    const w = four()
    const [a, b, c, d] = ids(w)
    w.do({ type: 'entry/batch', ids: [a, c], to: { day: '2026-12-29' } }).do({ type: 'desk/deploy', mode: 'blitz' })
    expect(w.s.desk.block?.entryId).toBe(b)
    w.do({ type: 'entry/complete', id: b })
    expect(w.s.desk.block?.entryId).toBe(d)
    w.do({ type: 'entry/complete', id: d })
    expect(w.s.desk.status).toBe('idle')
  })
})

describe('a task that is to be done on its day', () => {
  it('goes to another day whole, while one that is only due by a day keeps when it may begin', () => {
    const w = world().do({ type: 'entry/capture', text: 'call the plumber friday at 3pm' }).do({ type: 'entry/capture', text: 'send the form by friday' })
    const [a, b] = ids(w)
    w.do({ type: 'entry/update', id: a, patch: { due: day('2026-12-30', 15 * 60) } }).do({ type: 'entry/update', id: b, patch: { due: day('2026-12-30') } })
    expect(w.s.entries.map((e) => [e.due, e.notBefore ?? null])).toEqual([[day('2026-12-30', 15 * 60), day('2026-12-30', null, 'start')], [day('2026-12-30'), null]])
    w.do({ type: 'entry/update', id: a, patch: { due: null } })
    expect([w.s.entries[0].due, w.s.entries[0].notBefore]).toEqual([null, null])
  })
})

describe('a task on its way through the ledgers', () => {
  it('teaches the clerk where it ends, and nothing when it comes back', () => {
    const w = world()
    const [work, home] = w.s.ledgers.map((l) => l.id)
    w.do({ type: 'entry/capture', text: 'fix the gate', filing: { title: 'fix the gate', ledgerId: work, estimateMin: null, log: '', model: 'm', confidence: 'sure' } })
    const id = w.s.entries[0].id
    w.do({ type: 'entry/update', id, patch: { ledgerId: null } }).do({ type: 'entry/update', id, patch: { ledgerId: home } })
    expect(w.s.houseRules.map((r) => [r.learnedFrom?.fromLedgerId, r.learnedFrom?.toLedgerId])).toEqual([[work, home]])
    w.do({ type: 'entry/update', id, patch: { ledgerId: work } })
    expect(w.s.houseRules).toEqual([])
  })
})

describe('a list from somewhere else', () => {
  it('comes in whole, once', () => {
    const w = world()
    const plain = { ledgerId: null, notes: '', due: null, notBefore: null, checklist: [], estimateMin: null, rush: false }
    const items = [{ ...plain, id: 'x:1', title: '  Renew   the passport ', ledgerId: w.s.ledgers[1].id, notes: 'at the office', due: day('2027-02-01'), checklist: ['photo', ' ', 'form'], estimateMin: 40, rush: true, createdAt: NOW - 86_400_000 }, { ...plain, id: 'x:2', title: '' }, { ...plain, id: 'x:3', title: 'Call Dana', ledgerId: 'gone' }]
    w.do({ type: 'entry/import', items }).do({ type: 'entry/import', items })
    expect(w.s.entries).toHaveLength(2)
    expect(w.s.entries[0]).toMatchObject({ id: 'x:1', title: 'Renew the passport', notes: 'at the office', due: day('2027-02-01'), estimateMin: 40, rush: true, createdAt: NOW - 86_400_000 })
    expect([w.s.entries[0].subtasks?.map((t) => t.text), w.s.entries[1].ledgerId]).toEqual([['photo', 'form'], null])
    w.do({ type: 'entry/batch', ids: ['x:1', 'x:3'], to: 'delete' }).do({ type: 'entry/import', items })
    expect([w.s.entries.length, w.s.trash.length]).toEqual([2, 0])
  })
})
