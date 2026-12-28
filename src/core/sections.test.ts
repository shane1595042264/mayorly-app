import { describe, expect, it } from 'vitest'
import {
  bySection, droppedOn, emptyState, findTasks, matchSection, mergeStates, migrate, openFlow, placeInShelf, reduce, searchAll, searchEntries, sectionIdOf, sectionOf, sectionRefused, SECTIONS_MAX, sectionsOf, steppedBy, typedSection, zonedEpoch,
  type Action, type Entry, type MayorlyState,
} from './index'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
let n = 0
const run = (s: MayorlyState, now: number, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const ledger = (id: string, name: string): Action => ({ type: 'ledger/create', id, name, criterion: '', glyph: 'house' })
const section = (ledgerId: string, name: string, to?: number): Action => ({ type: 'section/add', ledgerId, name, ...(to === undefined ? {} : { to }) })
/** Home with Garden and Shed, Work with Garden alone. */
const world = (...lines: string[]) => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  return run(s, NOW, ledger('home', 'Home'), ledger('work', 'Work'), section('home', 'Garden'), section('home', 'Shed'), section('work', 'garden'), ...lines.map((text): Action => ({ type: 'entry/capture', text })))
}
const [GARDEN, SHED, WORKS] = [sectionIdOf('home', 'Garden'), sectionIdOf('home', 'Shed'), sectionIdOf('work', 'garden')]
const of = (s: MayorlyState, title: string): Entry => s.entries.find((e) => e.title === title && e.doneAt === null) ?? s.entries.find((e) => e.title === title)!
const under = (s: MayorlyState, title: string) => sectionOf(s, of(s, title))?.name ?? null
const heads = (s: MayorlyState, id = 'home') => sectionsOf(s, id).map((x) => x.name)
const page = (s: MayorlyState, id = 'home') => bySection(s, id, openFlow(s).filter((e) => e.ledgerId === id)).map((g) => [g.section?.name ?? null, g.tasks.map((e) => e.title)])

describe('the sections of a ledger', () => {
  it('are added, once each, renamed, put in another order and taken off', () => {
    let s = world()
    expect([heads(s), heads(s, 'work'), sectionsOf(s, null)]).toEqual([['Garden', 'Shed'], ['garden'], []])
    s = run(s, NOW, section('home', '  Roof  '), section('home', 'GARDEN'), section('home', ' '), section('home', 'Attic', 0))
    expect(heads(s)).toEqual(['Attic', 'Garden', 'Shed', 'Roof'])
    s = run(s, NOW, { type: 'section/move', ledgerId: 'home', id: GARDEN, to: 9 }, { type: 'section/rename', ledgerId: 'home', id: SHED, name: 'Tool shed' })
    expect(heads(s)).toEqual(['Attic', 'Tool shed', 'Roof', 'Garden'])
    // One of that name is there already: nothing, and why.
    const same = run(s, NOW, { type: 'section/rename', ledgerId: 'home', id: SHED, name: 'garden' })
    expect(heads(same)).toEqual(heads(s))
    const home = s.ledgers[0]
    expect([sectionRefused(home, 'garden'), sectionRefused(home, 'garden', GARDEN), sectionRefused(home, ''), sectionRefused(home, 'Cellar')]).toEqual(['Home has a section called Garden already.', null, 'A section needs a name.', null])
    s = run(s, NOW, ...s.ledgers[0].sections!.map((x): Action => ({ type: 'section/remove', ledgerId: 'home', id: x.id })))
    // The list stays though it is empty: a ledger with none at all is one an older app wrote.
    expect(s.ledgers[0].sections).toEqual([])
  })
  it('are twenty at most, forty letters each, and make a ledger the person\'s own', () => {
    let s = run(emptyState(), NOW, { ...ledger('l', 'Plants'), byClerk: true } as Action)
    expect(s.ledgers[0].handWritten).toBe(false)
    s = run(s, NOW, ...Array.from({ length: 23 }, (_, i) => section('l', `Bed ${i + 1}`)))
    expect([heads(s, 'l').length, sectionRefused(s.ledgers[0], 'Bed 21'), s.ledgers[0].handWritten]).toEqual([SECTIONS_MAX, 'A ledger holds 20 sections at most.', true])
    expect(heads(run(s, NOW, { type: 'section/rename', ledgerId: 'l', id: sectionIdOf('l', 'Bed 1'), name: 'x'.repeat(60) }), 'l')[0]).toBe('x'.repeat(40))
  })
  it('are one thing by their name: made on two devices, or made again, it is the same one', () => {
    const s = run(world(), NOW, { type: 'section/remove', ledgerId: 'home', id: GARDEN }, section('home', 'garden'))
    expect(sectionsOf(s, 'home').at(-1)).toEqual({ id: GARDEN, name: 'garden' })
    // One that was given another name keeps its id, and a new one of the old name has one of its own.
    const two = run(world(), NOW, { type: 'section/rename', ledgerId: 'home', id: GARDEN, name: 'Yard' }, section('home', 'Garden'))
    expect(sectionsOf(two, 'home')).toEqual([{ id: GARDEN, name: 'Yard' }, { id: SHED, name: 'Shed' }, { id: `${GARDEN}+`, name: 'Garden' }])
  })
  it('are found by the start of their name where only one begins so', () => {
    const list = [{ id: 'a', name: 'Garden shed' }, { id: 'b', name: 'Garage' }, { id: 'c', name: 'Attic' }, { id: 'd', name: '花园' }]
    expect(['garden-shed', 'gard', 'ga', 'ATTIC', '花', 'cellar', ' '].map((w) => matchSection(w, list)?.id ?? null)).toEqual(['a', 'a', null, 'c', 'd', null, null])
    expect(['attic', '', 'none', 'cellar'].map((w) => typedSection(list, w))).toEqual(['c', null, null, undefined])
  })
})

describe('a task in a section', () => {
  const filled = () => {
    let s = world('home: dishes', 'home/garden: mend the fence', 'home: paint', 'home/shed: shelves', 'home/garden: ferns')
    return (s = run(s, NOW, { type: 'entry/capture', text: 'letter' }))
  }
  it('stands under its heading, those with none first, and an empty heading is there too', () => {
    const s = run(filled(), NOW, section('home', 'Roof', 0))
    expect(page(s)).toEqual([[null, ['dishes', 'paint']], ['Roof', []], ['Garden', ['mend the fence', 'ferns']], ['Shed', ['shelves']]])
    expect(page(s, 'work')).toEqual([[null, []], ['garden', []]])
    expect([placeInShelf(s, of(s, 'ferns')), placeInShelf(s, of(s, 'paint')), placeInShelf(s, of(s, 'letter'))]).toEqual(['Home, Garden', 'Home', 'Tray'])
    // The flow knows nothing of them.
    expect(openFlow(s).map((e) => e.title)).toEqual(['dishes', 'mend the fence', 'paint', 'shelves', 'ferns', 'letter'])
  })
  it('is put into one of its own ledger\'s and taken out, one or many', () => {
    let s = filled()
    const ids = ['dishes', 'paint', 'letter'].map((t) => of(s, t).id)
    s = run(s, NOW, { type: 'entry/batch', ids, patch: { sectionId: SHED } })
    // The tray has none.
    expect(['dishes', 'paint', 'letter'].map((t) => under(s, t))).toEqual(['Shed', 'Shed', null])
    s = run(s, NOW, { type: 'entry/update', id: ids[0], patch: { sectionId: null } }, { type: 'entry/update', id: ids[1], patch: { sectionId: 'nowhere' } }, { type: 'entry/update', id: ids[2], patch: { sectionId: null } })
    expect([of(s, 'dishes').sectionId, of(s, 'paint').sectionId, 'sectionId' in of(s, 'letter')]).toEqual([null, SHED, false])
    s = run(s, NOW, { type: 'entry/add', title: 'gate', ledgerId: 'home', estimateMin: null, sectionId: GARDEN, level: 2 }, { type: 'entry/add', title: 'desk', ledgerId: null, estimateMin: null, sectionId: GARDEN })
    expect([under(s, 'gate'), of(s, 'gate').level, 'sectionId' in of(s, 'desk')]).toEqual(['Garden', 2, false])
  })
  it('goes under the heading of the same name in another ledger, else under none', () => {
    let s = filled()
    const [ferns, shelves] = [of(s, 'ferns').id, of(s, 'shelves').id]
    s = run(s, NOW, { type: 'entry/batch', ids: [ferns, shelves], patch: { ledgerId: 'work' } })
    expect([of(s, 'ferns').sectionId, of(s, 'shelves').sectionId]).toEqual([WORKS, null])
    // Both said at once: the section is the new ledger's.
    s = run(s, NOW, { type: 'entry/update', id: shelves, patch: { ledgerId: 'home', sectionId: GARDEN } }, { type: 'entry/file', id: ferns, ledgerId: 'home', estimateMin: null, log: 'filed' })
    expect([under(s, 'shelves'), under(s, 'ferns')]).toEqual(['Garden', 'Garden'])
    s = run(s, NOW, { type: 'entry/update', id: ferns, patch: { ledgerId: null } })
    expect(of(s, 'ferns').sectionId).toBeNull()
  })
  it('keeps it through a clear, a deletion, a copy, coming back, and a step has it too', () => {
    let s = world('home/garden: water the ferns every day', 'home/shed: shelves')
    const [ferns, shelves] = s.entries.map((e) => e.id)
    s = run(s, NOW, { type: 'entry/complete', id: ferns }, { type: 'entry/delete', id: shelves })
    expect(s.entries.map((e) => [e.doneAt === null, sectionOf(s, e)?.name])).toEqual([[false, 'Garden'], [true, 'Garden']])
    s = run(s, NOW, { type: 'entry/restore', id: shelves }, { type: 'entry/duplicate', id: shelves }, { type: 'entry/subtask-add', id: shelves, text: 'screws', subId: 't' }, { type: 'entry/subtask-promote', id: shelves, subId: 't' })
    expect(s.entries.filter((e) => sectionOf(s, e)?.name === 'Shed').map((e) => e.title).sort()).toEqual(['screws', 'shelves', 'shelves'])
    // Its section went while it lay in the trash.
    s = run(s, NOW, { type: 'entry/delete', id: shelves }, { type: 'section/remove', ledgerId: 'home', id: SHED }, { type: 'entry/restore', id: shelves })
    expect(s.entries.find((e) => e.id === shelves)!.sectionId).toBeNull()
    s = run(s, NOW, { type: 'entry/toLeisure', id: shelves })
    expect('sectionId' in s.leisure[0]).toBe(false)
  })
  it('stays in the ledger as its heading goes, and is under it again as that is put back', () => {
    const s = filled()
    const gone = run(s, NOW, { type: 'section/remove', ledgerId: 'home', id: GARDEN })
    expect(page(gone)).toEqual([[null, ['dishes', 'mend the fence', 'paint', 'ferns']], ['Shed', ['shelves']]])
    const back = run(gone, NOW, { type: 'section/add', ledgerId: 'home', name: 'Garden', to: 0, id: GARDEN, entries: [of(s, 'mend the fence').id, of(s, 'ferns').id, of(s, 'letter').id] })
    expect(page(back)).toEqual(page(s))
  })
  it('goes with its ledger: into the tray, or into the one that ledger is folded into', () => {
    const s = filled()
    const gone = run(s, NOW, { type: 'ledger/delete', id: 'home' })
    expect(gone.entries.every((e) => e.ledgerId === null && !e.sectionId)).toBe(true)
    const one = run(run(s, NOW, { type: 'entry/delete', id: of(s, 'shelves').id }), NOW, { type: 'ledger/merge', from: 'home', into: 'work', asked: true })
    expect(page(one, 'work')).toEqual([[null, ['dishes', 'paint']], ['garden', ['mend the fence', 'ferns']], ['Shed', []]])
    expect(sectionOf(run(one, NOW, { type: 'entry/restore', id: of(s, 'shelves').id }), { ledgerId: 'work', sectionId: one.trash[0].sectionId })?.name).toBe('Shed')
  })
  it('takes the whole list at once, as an undo and an assistant write it', () => {
    const s = run(filled(), NOW, { type: 'ledger/update', id: 'home', patch: { sections: [{ id: SHED, name: 'Tool shed' }, { id: 'new', name: 'Roof' }, { id: 'x', name: ' ' }] } })
    expect(page(s)).toEqual([[null, ['dishes', 'mend the fence', 'paint', 'ferns']], ['Tool shed', ['shelves']], ['Roof', []]])
  })
  it('is found by its section, which is a thing to find itself', () => {
    const s = filled()
    const titles = (q: string) => findTasks(s, q, 9).map((f) => (f.kind === 'entry' ? f.entry.title : '')).sort()
    expect(titles('garden')).toEqual(['ferns', 'mend the fence'])
    expect(titles('home/garden: f')).toEqual(['ferns', 'mend the fence'])
    expect(titles('#home/shed')).toEqual(['shelves'])
    expect(searchEntries(s.entries, 'home > garden: ferns', s.ledgers).map((e) => e.title)).toEqual(['ferns'])
    const found = searchAll(s, 'garden', { now: NOW }).found
    expect(found.filter((f) => f.kind === 'section').map((f) => [f.title, f.place, f.ledgerId])).toEqual([['Garden', 'Home', 'home'], ['garden', 'Work', 'work']])
    expect(found.find((f) => f.title === 'ferns')?.place).toBe('Home, Garden')
    expect(searchAll(s, 'home/garden: shelves', { now: NOW }).found).toEqual([])
  })
})

describe('a drop, and a step up or down the page', () => {
  const filled = () => world('home: a', 'home/garden: b', 'home/garden: c', 'work: d', 'home/shed: e', 'letter')
  const go = (s: MayorlyState, as: Action[]) => run(s, NOW, ...as)
  it('puts a task under a heading, before another one there or last, and leaves the flow alone where no place is said', () => {
    const s = filled()
    const [a, b, d, e] = ['a', 'b', 'd', 'e'].map((t) => of(s, t).id)
    const flow = (x: MayorlyState) => openFlow(x).map((y) => y.title).join('')
    const onto = go(s, droppedOn(s, [a], { ledgerId: 'home', sectionId: SHED }))
    expect([page(onto), flow(onto)]).toEqual([[[null, []], ['Garden', ['b', 'c']], ['Shed', ['a', 'e']]], 'abcdeletter'])
    expect(page(go(s, droppedOn(s, [e], { ledgerId: 'home', sectionId: GARDEN, before: b })))).toEqual([[null, ['a']], ['Garden', ['e', 'b', 'c']], ['Shed', []]])
    expect(page(go(s, droppedOn(s, [a], { ledgerId: 'home', sectionId: GARDEN, before: null })))).toEqual([[null, []], ['Garden', ['b', 'c', 'a']], ['Shed', ['e']]])
    // Out of another ledger, and several at once.
    const many = go(s, droppedOn(s, [a, d], { ledgerId: 'home', sectionId: GARDEN }))
    expect(page(many)).toEqual([[null, []], ['Garden', ['a', 'b', 'c', 'd']], ['Shed', ['e']]])
    // Where it stands already, nothing is sent.
    expect(droppedOn(s, [b], { ledgerId: 'home', sectionId: GARDEN })).toEqual([])
    expect(droppedOn(s, [b], { ledgerId: 'home', sectionId: GARDEN, before: of(s, 'c').id })).toEqual([])
  })
  it('steps past the next one under the same heading, and on under the next', () => {
    let s = run(filled(), NOW, section('home', 'Roof', 1))
    const step = (title: string, by: 1 | -1) => {
      const groups = bySection(s, 'home', openFlow(s).filter((x) => x.ledgerId === 'home'))
      s = go(s, steppedBy(s, groups, of(s, title).id, by))
      return page(s).map(([, tasks]) => (tasks as string[]).join('')).join('|')
    }
    expect(page(s).map(([h]) => h)).toEqual([null, 'Garden', 'Roof', 'Shed'])
    expect(['a', 'a', 'a', 'a', 'a', 'a', 'a'].map((t) => step(t, 1))).toEqual(['|abc||e', '|bac||e', '|bca||e', '|bc|a|e', '|bc||ae', '|bc||ea', '|bc||ea'])
    expect(['a', 'a', 'a', 'a', 'a', 'a', 'a'].map((t) => step(t, -1))).toEqual(['|bc||ae', '|bc|a|e', '|bca||e', '|bac||e', '|abc||e', 'a|bc||e', 'a|bc||e'])
  })
})

describe('two copies', () => {
  const synced = () => world('home/garden: ferns', 'home/garden: fence', 'home: dishes')
  it('keep the sections each made, renamed and took off, and the tasks in them', () => {
    const base = synced()
    const here = run(base, NOW + 1, section('home', 'Roof'), section('home', 'Attic'), { type: 'entry/update', id: of(base, 'dishes').id, patch: { sectionId: GARDEN } })
    const there = run(base, NOW + 2, section('home', 'Attic'), { type: 'section/rename', ledgerId: 'home', id: GARDEN, name: 'Yard' }, { type: 'section/remove', ledgerId: 'home', id: SHED })
    const s = mergeStates(here, there, NOW, 'mac', base)
    expect(sectionsOf(s, 'home').map((x) => x.name)).toEqual(['Yard', 'Attic', 'Roof'])
    expect(['ferns', 'fence', 'dishes'].map((t) => under(s, t))).toEqual(['Yard', 'Yard', 'Yard'])
  })
  it('that made two of one name between them have one, with the tasks of both', () => {
    const base = synced()
    const here = run(base, NOW + 1, { type: 'section/rename', ledgerId: 'home', id: GARDEN, name: 'Yard' })
    const there = run(base, NOW + 2, section('home', 'Yard'), { type: 'entry/update', id: of(base, 'dishes').id, patch: { sectionId: sectionIdOf('home', 'Yard') } })
    const s = mergeStates(here, there, NOW, 'mac', base)
    expect(sectionsOf(s, 'home')).toEqual([{ id: GARDEN, name: 'Yard' }, { id: SHED, name: 'Shed' }])
    expect(['ferns', 'fence', 'dishes'].map((t) => under(s, t))).toEqual(['Yard', 'Yard', 'Yard'])
  })
  it('leave no task under a heading its ledger does not have', () => {
    const base = synced()
    const here = run(base, NOW + 1, { type: 'section/remove', ledgerId: 'home', id: GARDEN })
    const there = run(base, NOW + 2, { type: 'entry/update', id: of(base, 'dishes').id, patch: { sectionId: GARDEN } }, { type: 'entry/update', id: of(base, 'fence').id, patch: { ledgerId: 'work' } })
    const s = mergeStates(here, there, NOW, 'mac', base)
    expect(s.entries.map((e) => [e.title, e.ledgerId, e.sectionId ?? null])).toEqual([['ferns', 'home', null], ['fence', 'work', WORKS], ['dishes', 'home', null]])
  })
  it('lose none to an app that knows of no sections', () => {
    const base = synced()
    const older = (s: MayorlyState) => ({ ...s, ledgers: s.ledgers.map(({ sections: _, ...l }) => l), entries: s.entries.map(({ sectionId: _, level: __, ...e }) => e) }) as MayorlyState
    for (const type of ['sync/replace', 'sync/merge'] as const) {
      const take = (s: MayorlyState, state: MayorlyState) => run(s, NOW, type === 'sync/merge' ? { type, state, syncedAt: NOW, base: s } : { type, state })
      const s = take(base, run(older(base), NOW + 1, { type: 'entry/update', id: of(base, 'ferns').id, patch: { title: 'the ferns' } }))
      expect([heads(s), under(s, 'the ferns'), under(s, 'fence')]).toEqual([['Garden', 'Shed'], 'Garden', 'Garden'])
      // It moved one to another ledger and left the section on it.
      const moved = { ...base, entries: base.entries.map((e) => (e.title === 'fence' ? { ...e, ledgerId: 'work' } : e)) }
      expect(of(take(base, moved), 'fence').sectionId).toBe(WORKS)
      // Taken off here they stay off.
      const off = run(base, NOW, { type: 'section/remove', ledgerId: 'home', id: GARDEN }, { type: 'section/remove', ledgerId: 'home', id: SHED })
      expect(heads(take(base, off))).toEqual([])
    }
  })
  it('are cleaned as they are loaded', () => {
    const raw = structuredClone(synced()) as unknown as { ledgers: { sections?: unknown }[]; entries: Record<string, unknown>[]; trash: unknown[] }
    raw.ledgers[0].sections = [{ id: 'a', name: ' Front  room ' }, { id: 'a', name: 'Again' }, { name: 'No id' }, null, { id: 'b', name: '' }, { id: 'c', name: 'front room' }]
    delete raw.ledgers[1].sections
    raw.entries[0].sectionId = 'c'
    raw.entries[1].sectionId = 4
    const s = migrate(raw)!
    expect([sectionsOf(s, 'home'), 'sections' in s.ledgers[1], s.entries.map((e) => e.sectionId)]).toEqual([[{ id: 'a', name: 'Front room' }], false, ['a', null, undefined]])
  })
})

describe('a series, and the heading of one of it', () => {
  it('is that one\'s alone as the account is taken in', () => {
    let s = world('home: stretch every day')
    s = run(s, NOW, { type: 'entry/complete', id: of(s, 'stretch').id })
    const [done, next] = [s.entries.find((e) => e.doneAt !== null)!.id, s.entries.find((e) => e.doneAt === null)!.id]
    s = run(s, NOW, { type: 'entry/update', id: next, patch: { sectionId: SHED, level: 1 } })
    // What the server has is the very same: neither way of taking it in gives the one that is done what tomorrow's has.
    for (const type of ['sync/replace', 'sync/merge'] as const) {
      const took = run(s, NOW + 1000, { type, state: structuredClone(s), at: NOW + 1000, revision: 3 } as unknown as Action)
      const [a, b] = [done, next].map((id) => took.entries.find((e) => e.id === id)!)
      expect([a.sectionId, a.level, b.sectionId, b.level], type).toEqual([undefined, undefined, SHED, 1])
    }
  })
  it('is not given to the next one by a copy that hears of both at once', () => {
    const base = world('home: stretch every day')
    const id = of(base, 'stretch').id
    // Given a priority here, and done on a phone with no signal, which knew of none.
    const here = run(base, NOW + 1000, { type: 'entry/update', id, patch: { level: 1, sectionId: SHED } })
    const phone = mergeStates(run(base, NOW + 2000, { type: 'entry/complete', id }), here, NOW + 3000, 'phone', base)
    const next = phone.entries.find((e) => e.doneAt === null)!
    expect([phone.entries.find((e) => e.id === id)!.level, next.level, next.sectionId]).toEqual([1, undefined, undefined])
    const took = run(here, NOW + 4000, { type: 'sync/replace', state: structuredClone(phone) }).entries.find((e) => e.id === next.id)!
    expect([took.level, took.sectionId]).toEqual([undefined, undefined])
  })
})
