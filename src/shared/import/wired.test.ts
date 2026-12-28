import { expect, it } from 'vitest'
import { accountCopy, choresOf, emptyState, mergeStates, migrate, reduce, sampleState, type Action, type MayorlyState } from '../../core/index'
import { planOf, read, takenBack } from './index'

// An import all the way through the reducer: in, a second time, and back out again.

const NOW = Date.UTC(2026, 11, 28, 16)
let n = 0
const run = (s: MayorlyState, as: Action[], now = NOW) => as.reduce((x, a) => reduce(x, a, { now, newId: () => `n${++n}`, random: () => 0.5, device: 'here' }).state, s)
const fresh = () => {
  const s = emptyState()
  s.settings.calendar.tz = 'America/Chicago'
  return s
}

it('goes in once, however often the file is taken, and comes out again', () => {
  const text = 'TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE\ntask,Dishes,by hand,1,1,,,2026-12-30,en,\ntask,plates,,4,2,,,,en,\ntask,Mop,,4,1,,,every Sunday,en,\n'
  const got = read(text, 'Home.csv', { today: '2026-12-28', tz: 'America/Chicago' })
  const p = planOf(fresh(), got, {}, NOW)
  const s = run(fresh(), p.actions as Action[])
  expect(s.ledgers.map((l) => [l.name, l.handWritten])).toEqual([['Home', true]])
  expect(s.entries.map((e) => [e.title, e.ledgerId, e.notes, e.rush, e.subtasks?.map((x) => x.text)])).toEqual([['Dishes', s.ledgers[0].id, 'by hand', true, ['plates']], ['Mop', s.ledgers[0].id, undefined, undefined, undefined]])
  expect(s.entries[1].repeat).toEqual({ every: 'week', n: 1, days: [0] })
  expect(planOf(s, got, {}, NOW).actions).toEqual([])
  expect(run(s, p.actions as Action[]).entries.length).toBe(2)
  const back = run(s, takenBack(p, s))
  expect([back.entries.length, back.ledgers.length, choresOf(back).length, back.trash.length]).toEqual([0, 0, 0, 2])
})

it('brings in what was done as cleared, with no coins, and an old task as made now for a merge', () => {
  const s = run(fresh(), [{ type: 'entry/import', items: [{ id: 'import:1', title: 'Old', ledgerId: 'gone', notes: '', due: null, notBefore: null, checklist: ['[x] a', 'b'], estimateMin: null, rush: false, createdAt: NOW - 9e9, doneAt: NOW - 8e9 }] }])
  expect(s.entries[0]).toMatchObject({ ledgerId: null, doneAt: NOW - 8e9, createdAt: NOW - 9e9, restoredAt: NOW, subtasks: [{ text: 'a', done: true }, { text: 'b', done: false }] })
  expect(s.tokens).toEqual([])
})

it('puts an older export of Mayorly together with what is here, and what is here now stands', () => {
  let s = run(sampleState(NOW, () => `id${++n}`), [{ type: 'desk/claim', name: 'Mac' }, { type: 'entry/add', title: 'Dishes', ledgerId: null, estimateMin: null }, { type: 'entry/add', title: 'Bins', ledgerId: null, estimateMin: null }])
  const [a, b] = s.entries.filter((e) => e.doneAt === null)
  const file = migrate(JSON.parse(JSON.stringify(accountCopy(run(s, [{ type: 'entry/add', title: 'Only in the file', ledgerId: null, estimateMin: null }])))))!
  s = run(s, [{ type: 'entry/update', id: a.id, patch: { title: 'Named anew' } }, { type: 'entry/delete', id: b.id }, { type: 'desk/select', entryId: a.id }], NOW + 60_000)
  const is = run(s, [{ type: 'sync/replace', state: mergeStates(file, s, null, 'here') }], NOW + 120_000)
  expect(is.entries.find((e) => e.id === a.id)?.title).toBe('Named anew')
  expect(is.entries.some((e) => e.id === b.id)).toBe(false)
  expect(is.entries.some((e) => e.title === 'Only in the file')).toBe(true)
  expect([is.desk.status, is.desk.block?.entryId]).toEqual([s.desk.status, a.id])
})
