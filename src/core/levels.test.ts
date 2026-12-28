import { describe, expect, it } from 'vitest'
import { byLevel, cleanLevel, emptyState, findTasks, levelOf, levelRank, levelSaid, levelText, levelWord, mergeStates, migrate, nextLevel, openFlow, reduce, searchAll, searchEntries, zonedEpoch, type Action, type Entry, type Level, type MayorlyState } from './index'
import { replanAction } from '../shared/windows'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
let n = 0
const run = (s: MayorlyState, now: number, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const world = (...lines: string[]) => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  return run(s, NOW, { type: 'ledger/create', name: 'Home', criterion: '', glyph: 'house' }, ...lines.map((text): Action => ({ type: 'entry/capture', text })))
}
const of = (s: MayorlyState, title: string): Entry => s.entries.find((e) => e.title === title && e.doneAt === null) ?? s.entries.find((e) => e.title === title)!
const names = (es: Entry[]) => es.map((e) => e.title)

describe('how much a task matters', () => {
  it('is said, typed and gone through in one way', () => {
    expect([1, 2, 3, 4, 0, '1', null].map(cleanLevel)).toEqual([1, 2, 3, null, null, null, null])
    expect([levelText(1), levelText(null), levelSaid(2), levelSaid(undefined)]).toEqual(['p1', '', 'priority 2', 'no priority'])
    expect([undefined, 1, 2, 3].map((l) => nextLevel(l as Level))).toEqual([1, 2, 3, null])
    expect(['p1', ' P2 ', '3', '4', 'priority 1', 'high', 'High priority', 'medium', 'low', 'none', '', 'p5', 'soon'].map(levelOf)).toEqual([1, 2, 3, null, 1, 1, 1, 2, 3, null, null, undefined, undefined])
    expect(['p1', 'P3', 'p4', 'p', 'p12', '1'].map(levelWord)).toEqual([1, 3, null, undefined, undefined, undefined])
    const l = (level?: Level | null) => ({ level })
    expect([l(), l(3), l(null), l(1), l(2)].sort(byLevel).map(levelRank)).toEqual([1, 2, 3, 4, 4])
  })
  it('is given by hand, to one or to many, and taken off again', () => {
    let s = world('a', 'b', 'c')
    const ids = s.entries.map((e) => e.id)
    expect('level' in s.entries[0]).toBe(false)
    // None taken off a task that has none leaves it as it was.
    s = run(s, NOW, { type: 'entry/update', id: ids[0], patch: { level: null } })
    expect('level' in s.entries[0]).toBe(false)
    s = run(s, NOW, { type: 'entry/batch', ids: ids.slice(0, 2), patch: { level: 2 } }, { type: 'entry/update', id: ids[0], patch: { level: 1 } })
    expect(s.entries.map((e) => e.level)).toEqual([1, 2, undefined])
    // What is no level changes nothing.
    s = run(s, NOW, { type: 'entry/update', id: ids[0], patch: { level: 7 as never } })
    expect(s.entries[0].level).toBe(1)
    s = run(s, NOW, { type: 'entry/update', id: ids[0], patch: { level: null } })
    expect(s.entries[0].level).toBeNull()
  })
  it('moves nothing in the flow and nothing on the desk', () => {
    let s = world('a ~30', 'b ~30', 'c ~30')
    s = run(s, NOW, { type: 'desk/deploy', mode: 'blitz' }, { type: 'entry/update', id: of(s, 'c').id, patch: { level: 1 } })
    expect(names(openFlow(s))).toEqual(['a', 'b', 'c'])
    s = run(s, NOW + 60_000, { type: 'entry/complete', id: of(s, 'a').id })
    expect(s.desk.block?.entryId).toBe(of(s, 'b').id)
  })
  it('stays with a task through a clear, a deletion, a copy, another ledger and coming back, and not on a step of it', () => {
    let s = world('water the ferns every day p1', 'pack p2')
    const [ferns, pack] = s.entries
    expect([ferns.level, pack.level]).toEqual([1, 2])
    s = run(s, NOW, { type: 'entry/complete', id: ferns.id }, { type: 'entry/complete', id: pack.id })
    expect(s.entries.filter((e) => e.title === 'water the ferns').map((e) => [e.doneAt === null, e.level])).toEqual([[false, 1], [true, 1]])
    s = run(s, NOW, { type: 'entry/reopen', id: pack.id }, { type: 'entry/delete', id: pack.id })
    expect(s.trash[0].level).toBe(2)
    s = run(s, NOW, { type: 'entry/restore', id: pack.id }, { type: 'entry/duplicate', id: pack.id }, { type: 'entry/update', id: pack.id, patch: { ledgerId: s.ledgers[0].id } }, { type: 'entry/subtask-add', id: pack.id, text: 'towels', subId: 't' }, { type: 'entry/subtask-promote', id: pack.id, subId: 't' })
    expect(s.entries.filter((e) => e.doneAt === null).map((e) => [e.title, e.level ?? null]).sort()).toEqual([['pack', 2], ['pack', 2], ['towels', null], ['water the ferns', 1]])
    // On the couch there is none, and in the trash it has it still.
    s = run(s, NOW, { type: 'entry/toLeisure', id: pack.id })
    expect([s.leisure[0], s.trash.at(-1)].map((x) => 'level' in x! && x.level)).toEqual([false, 2])
  })
  it('is found by its word, and so is a title with the word in it', () => {
    const s = world('paint the fence p1', 'p1 bug in the gate', 'sweep p2')
    expect(findTasks(s, 'p1').map((f) => f.kind === 'entry' && f.entry.title).sort()).toEqual(['p1 bug in the gate', 'paint the fence'])
    expect(names(searchEntries(s.entries, 'p2', s.ledgers))).toEqual(['sweep'])
    expect(searchAll(s, 'fence p1', { now: NOW }).found.map((f) => f.title)).toEqual(['paint the fence'])
    // One letter is the beginning of a word and no level.
    expect(findTasks(s, 'p', 9).map((f) => f.kind === 'entry' && f.entry.title).sort()).toEqual(['p1 bug in the gate', 'paint the fence'])
  })
})

describe('the plan by it', () => {
  const plan = (s: MayorlyState, now = NOW) => run(s, now, replanAction(s, now) as Action)
  const order = (s: MayorlyState) => [...new Set(s.calendar.blocks.map((b) => s.entries.find((e) => e.id === b.entryId)!.title))]
  it('goes by the due, then the level, then the flow, with up next above them all', () => {
    let s = world('a ~30', 'b ~30 p3', 'c ~30 p1', 'd ~30 by tomorrow', 'e ~30')
    s = run(s, NOW, { type: 'entry/update', id: of(s, 'e').id, patch: { rush: true } })
    expect(order(plan(s))).toEqual(['e', 'd', 'c', 'b', 'a'])
    const once = plan(s)
    expect(reduce(once, replanAction(once, NOW) as Action, { now: NOW, newId: () => 'x', random: () => 0, device: 'mac' }).state).toBe(once)
  })
  it('is made again as a level changes as it is when the order does: what is planned stays until it is over', () => {
    const s = plan(world('a ~30', 'b ~30', 'c ~30'))
    const moved = plan(run(s, NOW, { type: 'entry/move', id: of(s, 'c').id, toIndex: 0 }))
    const ranked = plan(run(s, NOW, { type: 'entry/update', id: of(s, 'c').id, patch: { level: 1 } }))
    expect([order(moved), order(ranked)]).toEqual([['a', 'b', 'c'], ['a', 'b', 'c']])
  })
})

describe('two copies', () => {
  const synced = () => world('dishes p2', 'fence', 'water the ferns every day p1')
  /** What an app from before levels leaves of a task it writes anew. */
  const older = (s: MayorlyState) => ({ ...s, entries: s.entries.map(({ level: _, sectionId: __, ...e }) => e) }) as MayorlyState
  it('keep what each changed', () => {
    const base = synced()
    const here = run(base, NOW + 1, { type: 'entry/update', id: of(base, 'fence').id, patch: { level: 3 } })
    const there = run(base, NOW + 2, { type: 'entry/update', id: of(base, 'dishes').id, patch: { level: null } }, { type: 'entry/note', id: of(base, 'fence').id, text: 'the green paint' })
    const s = mergeStates(here, there, NOW, 'mac', base)
    expect([of(s, 'dishes').level, of(s, 'fence').level, of(s, 'fence').notes]).toEqual([null, 3, 'the green paint'])
  })
  it('lose none to an app that knows of no levels, and one taken off stays off', () => {
    const base = synced()
    for (const type of ['sync/replace', 'sync/merge'] as const) {
      const take = (s: MayorlyState, state: MayorlyState) => run(s, NOW, type === 'sync/merge' ? { type, state, syncedAt: NOW, base: s } : { type, state })
      expect(of(take(base, older(base)), 'dishes').level).toBe(2)
      const off = run(base, NOW, { type: 'entry/update', id: of(base, 'dishes').id, patch: { level: null } })
      expect(of(take(base, off), 'dishes').level).toBeNull()
      // It cleared one that comes back: the next one there is as this one was.
      const next = older(run(older(base), NOW + 5, { type: 'entry/complete', id: of(base, 'water the ferns').id }))
      expect(take(base, next).entries.filter((e) => e.title === 'water the ferns').map((e) => [e.doneAt !== null, e.level])).toEqual([[true, 1], [false, 1]])
    }
  })
  it('are cleaned as they are loaded, and a task with none is left as it was', () => {
    const s = synced()
    const raw = structuredClone(s) as unknown as { entries: Record<string, unknown>[]; trash: unknown[] }
    raw.entries[0].level = 'high'
    raw.trash = [{ ...raw.entries[1], id: 'gone', level: 9, deletedAt: NOW }]
    const m = migrate(raw)!
    expect([m.entries[0].level, 'level' in m.entries[1], m.entries[2].level, m.trash[0].level]).toEqual([null, false, 1, null])
  })
})
