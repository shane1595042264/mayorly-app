import { describe, expect, it } from 'vitest'
import {
  cleanTags, emptyState, findTasks, mergeStates, migrate, nextOfFlow, openFlow, reduce, searchAll, tagsOf, typedTags, typedWait, waitingOf, waitSaid, zonedEpoch,
  type Action, type Entry, type MayorlyState,
} from './index'
import { replanAction } from '../shared/windows'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const MIN = 60_000
let n = 0
const run = (s: MayorlyState, now: number, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const home: Action = { type: 'ledger/create', name: 'Home', criterion: 'The house', glyph: 'House' as never }
const world = (...lines: string[]) => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  return run(s, NOW, home, ...lines.map((text): Action => ({ type: 'entry/capture', text })))
}
const of = (s: MayorlyState, title: string): Entry => s.entries.find((e) => e.title === title)!
const names = (es: Entry[]) => es.map((e) => e.title)

describe('tags', () => {
  it.each([
    ['call the plumber #phone', 'call the plumber', ['phone'], null],
    ['#errand buy stamps #home', 'buy stamps', ['errand'], 'Home'],
    ['home: fix the tap #waiting-room #Phone ~20', 'fix the tap', ['waiting-room', 'phone'], 'Home'],
    ['read issue #12', 'read issue #12', undefined, null],
    ['look at https://example.com/a#part', 'look at https://example.com/a#part', undefined, null],
    ['买牛奶 #路上', '买牛奶', ['路上'], null],
    ['pay the rent #money by friday', 'pay the rent', ['money'], null],
    ['#phone', '#phone', undefined, null],
  ])('are read off "%s"', (line, title, tags, ledger) => {
    const s = world(line)
    const e = s.entries[0]
    expect([e.title, e.tags, s.ledgers.find((l) => l.id === e.ledgerId)?.name ?? null]).toEqual([title, tags, ledger])
  })
  it('are kept where the clerk leaves them out of what it calls the task', () => {
    const s = run(world(), NOW, { type: 'entry/capture', text: 'ring the bank about the card #phone', filing: { title: 'Ring the bank', ledgerId: null, estimateMin: 10, log: 'x', model: 'm' } })
    expect(s.entries[0]).toMatchObject({ title: 'Ring the bank', tags: ['phone'] })
  })
  it('are cleaned, counted and changed for many at once', () => {
    expect(cleanTags(['#Phone', 'phone', ' two words ', '12', 4, ''])).toEqual(['phone', 'two-words'])
    expect(typedTags('#phone, errand  Deep')).toEqual(['phone', 'errand', 'deep'])
    let s = world('a #phone', 'b #phone #errand', 'c')
    expect(tagsOf(s)).toEqual([{ tag: 'phone', n: 2 }, { tag: 'errand', n: 1 }])
    s = run(s, NOW, { type: 'entry/batch', ids: s.entries.map((e) => e.id), patch: { tags: ['desk'] } })
    expect(s.entries.map((e) => e.tags)).toEqual([['desk'], ['desk'], ['desk']])
    s = run(s, NOW, { type: 'entry/update', id: of(s, 'a').id, patch: { tags: [] } })
    expect('tags' in of(s, 'a')).toBe(false)
  })
  it('are found by the search', () => {
    const s = world('call the plumber #phone', 'water the ferns')
    expect(searchAll(s, 'phone', { now: NOW }).found.map((f) => f.title)).toEqual(['call the plumber'])
  })
})

describe('a task that waits', () => {
  const waiting = (s: MayorlyState, title: string, text: string) => run(s, NOW, { type: 'entry/update', id: of(s, title).id, patch: { wait: typedWait(s, of(s, title).id, text, NOW) } })
  it('is typed as one would say it', () => {
    const s = world('book the train', 'pack')
    const said = (text: string) => { const w = typedWait(s, of(s, 'pack').id, text, NOW); return w && waitSaid(s, w) }
    expect(['someday', "for the bank's reply", 'waiting for Dana', 'after Book the train', 'pack', 'none', '', 'waiting'].map(said))
      .toEqual(['someday', "waiting for the bank's reply", 'waiting for Dana', 'after book the train', 'waiting for pack', null, null, 'waiting'])
  })
  it('is out of the flow, the plan and what comes next, and can still be found and started', () => {
    let s = waiting(world('one ~30', 'two ~30', 'three ~30'), 'one', 'for a reply')
    expect(names(openFlow(s))).toEqual(['two', 'three'])
    expect(names(waitingOf(s))).toEqual(['one'])
    expect(nextOfFlow(s, null, NOW)?.title).toBe('two')
    s = run(s, NOW, replanAction(s, NOW) as Action)
    expect(s.calendar.blocks.some((b) => b.entryId === of(s, 'one').id)).toBe(false)
    expect(findTasks(s, 'one').map((f) => f.kind === 'entry' && f.entry.title)).toEqual(['one'])
    s = run(s, NOW, { type: 'desk/select', entryId: of(s, 'one').id } as Action)
    expect(s.desk.block?.entryId).toBe(of(s, 'one').id)
    expect('wait' in of(s, 'one')).toBe(false)
  })
  it('goes off the desk as it begins to wait, its time kept, and the desk goes on', () => {
    let s = world('home: one', 'home: two')
    s = run(s, NOW, { type: 'desk/deploy', mode: 'blitz', entryId: of(s, 'one').id })
    s = run(s, NOW + 5 * MIN, { type: 'desk/tick' }, { type: 'entry/update', id: of(s, 'one').id, patch: { wait: { kind: 'waiting', said: 'paint', at: NOW } } })
    expect(s.desk.block?.entryId).toBe(of(s, 'two').id)
    expect(s.segments.filter((g) => g.entryId === of(s, 'one').id).reduce((n, g) => n + (g.end ?? 0) - g.start, 0)).toBe(5 * MIN)
  })
  it('for another is back once that one is done, deleted, or gone on another device', () => {
    const s = waiting(world('book the train', 'pack'), 'pack', 'after book the train')
    const first = of(s, 'book the train').id
    expect(of(s, 'pack').wait?.on).toBe(first)
    expect('wait' in of(run(s, NOW, { type: 'entry/complete', id: first }), 'pack')).toBe(false)
    expect('wait' in of(run(s, NOW, { type: 'entry/delete', id: first }), 'pack')).toBe(false)
    const there = run(s, NOW + MIN, { type: 'entry/complete', id: first })
    const here = run(s, NOW + MIN, { type: 'entry/next', id: of(s, 'pack').id, text: 'the blue bag' })
    const both = mergeStates(here, there, NOW, 'mac', s)
    expect(of(both, 'pack')).toMatchObject({ next: 'the blue bag' })
    expect(of(both, 'pack').wait).toBeUndefined()
  })
  it('never waits for itself, by way of others either, nor for one that is done', () => {
    let s = waiting(world('a', 'b', 'c'), 'b', 'after a')
    s = waiting(s, 'c', 'after b')
    const set = (title: string, on: string) => run(s, NOW, { type: 'entry/update', id: of(s, title).id, patch: { wait: { kind: 'waiting', on: of(s, on).id, at: NOW } } })
    expect(of(set('a', 'c'), 'a').wait).toBeUndefined()
    expect(of(set('a', 'a'), 'a').wait).toBeUndefined()
    s = run(s, NOW, { type: 'entry/complete', id: of(s, 'a').id })
    expect(of(set('c', 'a'), 'c').wait?.on).toBe(of(s, 'b').id)
  })
  it('comes through a save, and what makes no sense there does not', () => {
    const s = waiting(world('a', 'b'), 'a', 'someday')
    const again = migrate(JSON.parse(JSON.stringify(s)))!
    expect(of(again, 'a').wait).toEqual({ kind: 'someday', at: NOW })
    const odd = migrate(JSON.parse(JSON.stringify({ ...s, entries: s.entries.map((e) => ({ ...e, wait: { kind: 'x' }, tags: 'no' })) })))!
    expect(odd.entries.map((e) => [e.wait, e.tags])).toEqual([[undefined, []], [undefined, []]])
  })
})

describe('the next step, a copy, and a step that grew', () => {
  it('keeps where one left off, on a task and on the couch', () => {
    let s = run(world('essay'), NOW, { type: 'leisure/add', title: 'Chess' } as Action)
    for (const id of [s.entries[0].id, s.leisure[0].id]) s = run(s, NOW, { type: 'entry/next', id, text: '  check the \n totals ' })
    expect([s.entries[0].next, s.leisure[0].next]).toEqual(['check the totals', 'check the totals'])
    s = run(s, NOW, { type: 'entry/next', id: s.entries[0].id, text: ' ' })
    expect('next' in s.entries[0]).toBe(false)
  })
  it('makes a copy right under it, with nothing done on it', () => {
    let s = world('home: trip ~30 #errand by friday', 'other')
    const id = of(s, 'trip').id
    s = run(s, NOW, { type: 'entry/subtask-add', id, text: 'passport' }, { type: 'entry/note', id, text: 'gate 4' })
    s = run(s, NOW, { type: 'entry/subtask-toggle', id, subId: of(s, 'trip').subtasks![0].id }, { type: 'desk/deploy', mode: 'pomodoro', entryId: id })
    s = run(s, NOW + 26 * MIN, { type: 'desk/tick' }, { type: 'entry/duplicate', id })
    expect(names(openFlow(s))).toEqual(['trip', 'trip', 'other'])
    const copy = openFlow(s)[1]
    expect(copy).toMatchObject({ estimateMin: 30, tags: ['errand'], notes: 'gate 4', due: of(s, 'trip').due, tomatoes: 0, ledgerId: of(s, 'trip').ledgerId })
    expect(copy.subtasks).toMatchObject([{ text: 'passport', done: false }])
    expect(copy.subtasks![0].id).not.toBe(of(s, 'trip').subtasks![0].id)
  })
  it('moves a step, and makes one a task of its own', () => {
    let s = world('move house #home-move', 'later')
    const id = s.entries[0].id
    for (const text of ['boxes', 'van', 'keys']) s = run(s, NOW, { type: 'entry/subtask-add', id, text })
    const step = (text: string) => s.entries[0].subtasks!.find((t) => t.text === text)!.id
    s = run(s, NOW, { type: 'entry/subtask-move', id, subId: step('keys'), to: 0 })
    expect(s.entries[0].subtasks!.map((t) => t.text)).toEqual(['keys', 'boxes', 'van'])
    s = run(s, NOW, { type: 'entry/subtask-promote', id, subId: step('van') })
    expect(names(openFlow(s))).toEqual(['move house', 'van', 'later'])
    expect(s.entries[0].subtasks!.map((t) => t.text)).toEqual(['keys', 'boxes'])
    expect(of(s, 'van').tags).toEqual(['home-move'])
  })
  it('holds a ledger to the hours one would like it to have, and lets go of them', () => {
    let s = world()
    const id = s.ledgers[0].id
    s = run(s, NOW, { type: 'ledger/update', id, patch: { aimMin: 300 } })
    expect(s.ledgers[0].aimMin).toBe(300)
    s = run(s, NOW, { type: 'ledger/update', id, patch: { aimMin: null } })
    expect('aimMin' in s.ledgers[0]).toBe(false)
  })
})
