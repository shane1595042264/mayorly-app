import { describe, expect, it } from 'vitest'
import { choresOf, emptyState, reduce, zonedEpoch, type Action, type Ledger, type MayorlyState } from '../../core/index'
import { doneWords, planOf, takenBack, whatItWas, type Choices, type ImportItem, type Plan } from './index'
import { blankRow, type Read, type Row } from './rows'

/** Monday, 10 in the morning in Chicago. */
const NOW = Date.UTC(2026, 11, 28, 16)
const TZ = 'America/Chicago'
let n = 0
const ctx = () => ({ now: NOW, newId: () => `n${++n}`, random: () => 0.5, device: 'here' })
const ledger = (id: string, name: string, code: string): Ledger => ({ id, name, code, criterion: '', glyph: 'folder', handWritten: true, createdAt: 0 })
function state(...ledgers: Ledger[]): MayorlyState {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  s.ledgers = ledgers
  return s
}
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, ctx()).state, s)
const row = (title: string, more: Partial<Row> = {}): Row => ({ ...blankRow(title), ...more })
const file = (...rows: Row[]): Read => ({ kind: 'todoist', rows, unread: [], left: [] })
const plan = (s: MayorlyState, rows: Row[], c: Choices = {}) => planOf(s, file(...rows), c, NOW)
const items = (p: Plan): ImportItem[] => p.actions.flatMap((a) => (a.type === 'entry/import' ? a.items : []))
/** What the reducer's `entry/import` does with them, as far as a second import looks at it. */
const brought = (s: MayorlyState, p: Plan): MayorlyState => ({ ...s, entries: [...s.entries, ...items(p).map((x, i) => ({ id: x.id, title: x.title, ledgerId: x.ledgerId, estimateMin: x.estimateMin, order: i, createdAt: NOW, doneAt: x.doneAt ?? null, tomatoes: 0 }))] })
const at = (y: number, m: number, d: number, h: number, min = 0) => Date.UTC(y, m - 1, d, h + 6, min)

describe('what an import comes to', () => {
  it('is said as it was', () => {
    expect(whatItWas(file(row('Dishes', { group: 'Home' }), row('Dust', { group: 'home ' }), row('Ferns', { group: 'Garden' }), row('Bins')))).toBe('Todoist, 4 tasks in 2 projects')
    expect(whatItWas({ kind: 'text', rows: [row('Dishes')], unread: [], left: [] })).toBe('A list, 1 task')
  })
  it('files a project under the ledger of its name, makes one while there is room, and leaves the rest to the tray', () => {
    const s = state(ledger('h', 'Home', 'HOM'), ...Array.from({ length: 6 }, (_, i) => ledger(`x${i}`, `Other ${i}`, `OT${i}`)))
    const rows = [
      row('Dishes', { group: 'home' }), row('Bins', { group: 'Inbox' }), row('Dentist'),
      ...['Ferns', 'Roses', 'Beds'].map((t) => row(t, { group: 'Garden' })), ...['Bread', 'Milk'].map((t) => row(t, { group: 'Shopping' })), row('Towels', { group: 'Trip' }),
    ]
    const p = plan(s, rows)
    expect(p.groups.map((g) => [g.name, g.to.kind, g.coming])).toEqual([['Garden', 'new', 3], ['Shopping', 'new', 2], ['home', 'ledger', 1], ['Inbox', 'tray', 1], ['Trip', 'tray', 1], [null, 'tray', 1]])
    expect(p.room).toBe(0)
    const made = p.actions.filter((a) => a.type === 'ledger/create') as (Extract<Action, { type: 'ledger/create' }> & { id: string })[]
    expect(made.map((a) => [a.name, a.code, a.glyph])).toEqual([['Garden', 'GRD', 'plant'], ['Shopping', 'SHP', 'shopping-cart']])
    expect(made[0].criterion).toBe('What was in "Garden" in Todoist.')
    expect(new Set(made.map((a) => a.theme)).size).toBe(2)
    // The ledgers go first, and the tasks name them.
    expect(p.actions.map((a) => a.type)).toEqual(['ledger/create', 'ledger/create', 'entry/import'])
    expect(items(p).map((x) => [x.title, x.ledgerId])).toEqual([['Dishes', 'h'], ['Bins', null], ['Dentist', null], ['Ferns', made[0].id], ['Roses', made[0].id], ['Beds', made[0].id], ['Bread', made[1].id], ['Milk', made[1].id], ['Trip: Towels', null]])
    // The code it goes by is the one the reducer gives it.
    expect(run(state(), ...(made as Action[])).ledgers.map((l) => l.code)).toEqual(['GRD', 'SHP'])
  })
  it('goes by what the person said', () => {
    const s = state(ledger('h', 'Home', 'HOM'), ...Array.from({ length: 7 }, (_, i) => ledger(`x${i}`, `Other ${i}`, `OT${i}`)))
    const rows = [row('Ferns', { group: 'Garden', section: 'Beds' }), row('Roses', { group: 'Garden' }), row('Towels', { group: 'Trip' }), row('Bread', { group: 'Shopping' })]
    const p = plan(s, rows, { to: { garden: { kind: 'ledger', id: 'h' }, trip: { kind: 'new' }, shopping: { kind: 'skip' } } })
    expect(p.groups.map((g) => [g.name, g.to.kind])).toEqual([['Garden', 'ledger'], ['Trip', 'new'], ['Shopping', 'skip']])
    expect(items(p)[0]).toMatchObject({ ledgerId: 'h', sectionId: 'section:h:beds', notes: 'Was in: Garden' })
    expect(p.out.skip).toBe(1)
    // No room, or a ledger that is gone by now: the tray.
    const full = plan({ ...s, ledgers: [...s.ledgers, ledger('y', 'Last', 'LST')] }, rows, { to: { trip: { kind: 'new' }, garden: { kind: 'ledger', id: 'gone' } } })
    expect(full.groups.every((g) => g.to.kind === 'tray')).toBe(true)
  })
})

describe('a task that is brought in', () => {
  it('has its days, its checklist and all that was said of it', () => {
    const p = plan(state(ledger('h', 'Home', 'HOM')), [row('Plan the picnic', {
      group: 'Home', section: 'Soon', notes: 'By the lake.', due: { day: '2026-12-30', min: null, zone: null }, notBefore: { day: '2026-12-29', min: 540, zone: 'Europe/Berlin' }, estimateMin: 45, priority: 'medium', tags: ['food', 'fun'], link: 'https://example.com',
      checklist: [{ text: 'bread', done: false, depth: 0 }, { text: 'rye', done: true, depth: 1 }], repeat: { words: 'every first Monday', as: null }, createdAt: { day: '2026-12-01', min: null, zone: null },
    })])
    expect(items(p)).toEqual([{
      id: items(p)[0].id, title: 'Plan the picnic', ledgerId: 'h', estimateMin: 45, rush: false,
      level: 2, sectionId: 'section:h:soon', notes: 'By the lake.\n\nhttps://example.com\nRepeats: every first Monday',
      due: at(2026, 12, 30, 23, 59), notBefore: Date.UTC(2026, 11, 29, 8), createdAt: at(2026, 12, 1, 0), checklist: ['bread', '[x] - rye'], tags: ['food', 'fun'],
    }])
  })
  it('keeps its priority, and is up next only where a file of ours says so', () => {
    const got = items(plan(state(), [row('Dentist', { priority: 'high' }), row('Bins', { priority: 'medium' }), row('Dust', { priority: 'low' }), row('Mop'), row('Rent', { rush: true })]))
    expect(got.map((x) => [x.level, x.rush])).toEqual([[1, false], [2, false], [3, false], [undefined, false], [undefined, true]])
  })
  it('keeps what fits, and the plan says what did not', () => {
    const p = plan(state(), [row('Long', { notes: 'x'.repeat(12_000), tags: ['kept', '4'], checklist: [{ text: 'y'.repeat(200), done: false, depth: 0 }] })])
    expect(items(p)[0].notes.length).toBe(10_000)
    expect(items(p)[0].notes.endsWith('\n\nTags: 4')).toBe(true)
    expect(items(p)[0].tags).toEqual(['kept'])
    expect(items(p)[0].checklist[0].length).toBe(160)
    expect(p.short).toEqual(['1 note longer than 10,000 characters, cut there.', '1 checklist with lines too long to keep whole.'])
  })
  it('does not begin after it is due', () => {
    expect(items(plan(state(), [row('Dentist', { due: { day: '2026-12-29', min: 600, zone: null }, notBefore: { day: '2026-12-30', min: null, zone: null } })]))[0].notBefore).toBeNull()
  })
})

describe('the sections of what is brought in', () => {
  const adds = (p: Plan) => p.actions.flatMap((a) => (a.type === 'section/add' ? [[a.ledgerId, a.name]] : []))
  const of = (s: MayorlyState, title: string) => { const e = s.entries.find((x) => x.title === title)!; return s.ledgers.find((l) => l.id === e.ledgerId)?.sections?.find((x) => x.id === e.sectionId)?.name ?? null }
  const rows = [row('Dig', { group: 'Garden', section: 'Beds' }), row('Rake', { group: 'Garden', section: 'Lawn' }), row('Weed', { group: 'Garden', section: 'beds ' }), row('Gate', { group: 'Garden' }), row('Mop', { group: 'Home', section: 'Kitchen' }), row('Stamps', { section: 'Soon' })]
  const home = () => run(state(ledger('h', 'Home', 'HOM')), { type: 'section/add', ledgerId: 'h', name: 'kitchen' })
  it('are made in the ledgers they go into, once each, in the order of the file', () => {
    const p = plan(home(), rows)
    const garden = p.groups.find((g) => g.name === 'Garden')!
    expect([garden.to.kind, p.sections]).toEqual(['new', 2])
    const made = (p.actions[0] as { id: string }).id
    // First the ledger, then its sections, then the tasks that name them.
    expect(p.actions.map((a) => a.type)).toEqual(['ledger/create', 'section/add', 'section/add', 'entry/import'])
    expect(adds(p)).toEqual([[made, 'Beds'], [made, 'Lawn']])
    const s = run(home(), ...p.actions)
    expect(s.ledgers.map((l) => l.sections?.map((x) => x.name))).toEqual([['kitchen'], ['Beds', 'Lawn']])
    expect(['Dig', 'Rake', 'Weed', 'Gate', 'Mop', 'Stamps'].map((t) => of(s, t))).toEqual(['Beds', 'Lawn', 'Beds', null, 'kitchen', null])
    // The tray has none: there it is told in the notes, as it was.
    expect(s.entries.filter((e) => e.notes).map((e) => [e.title, e.notes])).toEqual([['Stamps', 'Was in: Soon']])
  })
  it('come once, however often the file is taken, and one that was renamed since is still that one', () => {
    let s = run(home(), ...plan(home(), rows).actions)
    expect(plan(s, rows)).toMatchObject({ tasks: 0, sections: 0, actions: [] })
    const garden = s.ledgers[1]
    s = run(s, { type: 'section/rename', ledgerId: garden.id, id: garden.sections![0].id, name: 'Vegetables' })
    const p = plan(s, [...rows, row('Seeds', { group: 'Garden', section: 'Beds' })])
    expect([p.tasks, p.sections, of(run(s, ...p.actions), 'Seeds')]).toEqual([1, 0, 'Vegetables'])
  })
  it('go again with an undo, but for one that something else stands in', () => {
    const p = plan(home(), rows)
    const s = run(home(), ...p.actions)
    expect(run(s, ...takenBack(p, s)).ledgers.map((l) => [l.name, l.sections?.map((x) => x.name)])).toEqual([['Home', ['kitchen']]])
    const mine = run(s, { type: 'entry/add', title: 'Hedge', ledgerId: s.ledgers[1].id, estimateMin: null, sectionId: s.ledgers[1].sections![1].id })
    expect(run(mine, ...takenBack(p, mine)).ledgers.map((l) => [l.name, l.sections?.map((x) => x.name)])).toEqual([['Home', ['kitchen']], ['Garden', ['Lawn']]])
  })
  it('are twenty in a ledger, and what stood under any more says so in its notes, as does a long heading', () => {
    const many = Array.from({ length: 22 }, (_, i) => row(`Pot ${i}`, { group: 'Home', section: `Shelf ${i}` }))
    const p = plan(home(), [row('Bread', { group: 'Home', section: `The ${'very '.repeat(10)}long list` }), ...many])
    expect([p.sections, items(p).filter((x) => x.sectionId).length]).toEqual([19, 19])
    expect([items(p)[0].notes.startsWith('Was in: The very very'), items(p)[0].sectionId !== undefined, items(p).at(-1)!.notes, items(p)[1].notes]).toEqual([true, true, 'Was in: Shelf 21', ''])
  })
})

describe('what is done, and what is here already', () => {
  it('stays behind unless it is asked for', () => {
    const rows = [row('Bins', { done: true, doneAt: { day: '2026-12-20', min: 600, zone: null } }), row('Dishes')]
    expect(plan(state(), rows)).toMatchObject({ tasks: 1, out: { done: 1 } })
    const p = plan(state(), rows, { done: true })
    expect(items(p).map((x) => [x.title, x.doneAt])).toEqual([['Bins', at(2026, 12, 20, 10)], ['Dishes', undefined]])
  })
  it('is found by its title, in the tray too, on the couch and among the chores', () => {
    let s = run(state(ledger('h', 'Home', 'HOM')), { type: 'entry/add', title: 'Fix  the Tap', ledgerId: 'h', estimateMin: null }, { type: 'entry/add', title: 'Trip: Towels', ledgerId: null, estimateMin: null }, { type: 'leisure/add', title: 'The long film' }, { type: 'chore/add', title: 'Dust' })
    const rows = [row('Fix the tap', { group: 'Home' }), row('Towels', { group: 'Trip' }), row('The long film'), row('Dust'), row('Ferns')]
    const p = plan(s, rows)
    expect(p.rows.map((x) => x.why)).toEqual(['here', 'here', 'here', 'here', null])
    expect(p.out.here).toBe(4)
    expect(plan(s, rows, { again: true }).tasks).toBe(5)
    // One that is cleared here does not keep a new one of its name away.
    s = run(s, { type: 'entry/complete', id: s.entries[0].id })
    expect(plan(s, rows).rows[0].why).toBeNull()
  })
  it('is never brought in by the same file twice, whatever it is called here since', () => {
    const rows = [row('Dishes', { group: 'Home' }), row('Dishes', { group: 'Home', notes: 'the other ones' }), row('Dentist', { key: 'a1' })]
    const p = plan(state(), rows)
    expect(new Set(items(p).map((x) => x.id)).size).toBe(3)
    let s = brought(state(), p)
    s = run(s, { type: 'entry/update', id: s.entries[0].id, patch: { title: 'Pans' } }, { type: 'entry/delete', id: s.entries[1].id })
    const next = plan(s, [...rows, row('Ferns')])
    expect(next.rows.map((x) => x.why)).toEqual(['before', 'before', 'before', null])
    // Asked for all the same, each is one of its own.
    const again = plan(s, rows, { again: true })
    expect(items(again).some((x) => [...s.entries, ...s.trash].some((e) => e.id === x.id))).toBe(false)
  })
  it('is one when a list has the very same line twice', () => {
    expect(plan(state(), [row('Dishes'), row('dishes '), row('Dishes', { due: { day: '2026-12-30', min: null, zone: null } })]).rows.map((x) => x.why)).toEqual([null, 'twice', null])
  })
})

describe('what repeats', () => {
  const sunday = { words: 'every Sunday', as: { every: 'week' as const, n: 1, days: [0] } }
  const weekdays = { words: 'every weekday', as: { every: 'week' as const, n: 1, days: [1, 2, 3, 4, 5] } }
  it('is a task that comes back, with all that belongs to it', () => {
    const p = plan(state(ledger('h', 'Home', 'HOM')), [row('Mop', { group: 'Home', repeat: sunday, notes: 'The hall too', due: { day: '2027-01-03', min: 600, zone: null } })])
    expect(p).toMatchObject({ tasks: 1, chores: 0, recipes: 0, short: [] })
    const after = run(state(ledger('h', 'Home', 'HOM')), ...(p.actions as Action[]))
    expect(after.entries[0]).toMatchObject({ title: 'Mop', notes: 'The hall too', repeat: sunday.as, due: zonedEpoch(after.settings.calendar.tz, 2027, 1, 3, 600) })
  })
  it('is a chore, or a recipe where it is for a ledger on every weekday', () => {
    const s = state(ledger('w', 'Work', 'WRK'), ledger('h', 'Home', 'HOM'))
    const p = plan(s, [row('Mop', { group: 'Home', repeat: sunday, due: { day: '2027-01-03', min: null, zone: null }, tags: ['wet'] }), row('Water the desk fern', { group: 'Work', repeat: weekdays, due: { day: '2026-12-29', min: 555, zone: null }, estimateMin: 5 })], { repeats: 'back' })
    expect(p).toMatchObject({ tasks: 0, chores: 1, recipes: 1, short: ['1 repeating one keeping only the name and the days.'] })
    const after = run(s, ...(p.actions as Action[]))
    expect(choresOf(after).map((c) => [c.title, c.repeat, c.due])).toEqual([['Mop', sunday.as, '2027-01-03']])
    expect(after.recipes.map((r) => [r.line, r.when, r.estimateMin])).toEqual([['WRK: Water the desk fern', { kind: 'daily', days: 'weekdays', at: 555, holidays: false }, 5]])
    expect(plan(after, p.rows.map((x) => x.row)).tasks).toBe(0)
  })
  it('is a task to do once where a chore would lose something, where it is work, and when somebody says so', () => {
    const s = state(ledger('w', 'Work', 'WRK'))
    s.settings.calendar.work.ledgerIds = ['w']
    const p = plan(s, [row('Mop', { repeat: sunday, notes: 'The hall too' }), row('Send the list', { group: 'Work', repeat: sunday }), row('Odd', { repeat: { words: 'every full moon', as: null } })], { repeats: 'back' })
    expect(items(p).map((x) => [x.notes, x.repeat ?? null])).toEqual([['The hall too', sunday.as], ['', sunday.as], ['Repeats: every full moon', null]])
    expect(items(plan(state(), [row('Mop', { repeat: sunday })], { repeats: 'once' }))[0]).toMatchObject({ notes: 'Repeats: every Sunday' })
    expect(plan(state(), [row('Mop', { repeat: sunday })], { repeats: 'once' })).toMatchObject({ tasks: 1, chores: 0 })
  })
  it('stops at what the chore list holds', () => {
    const p = plan(state(), Array.from({ length: 103 }, (_, i) => row(`Chore ${i}`, { repeat: sunday })), { repeats: 'back' })
    expect([p.chores, p.tasks]).toEqual([100, 3])
  })
})

describe('an import that is through', () => {
  it('says what it made', () => {
    const s = state(ledger('h', 'Home', 'HOM'))
    expect(doneWords(plan(s, [row('Dishes', { group: 'Home' }), row('Bins'), row('Mop', { repeat: { words: 'daily', as: { every: 'day', n: 1 } } })], { repeats: 'back' }))).toBe('Imported 2 tasks into 1 ledger, 1 of them in the tray, and 1 chore.')
    expect(doneWords(plan(s, []))).toBe('Nothing was imported.')
  })
  it('can be taken back, but for what was worked on', () => {
    const s = state()
    const p = plan(s, [row('Dishes', { group: 'Home' }), row('Bins', { group: 'Home' }), row('Ferns', { group: 'Garden' }), row('Mop', { group: 'Home', repeat: { words: 'daily', as: { every: 'day', n: 1 } } })])
    const made = p.actions.filter((a) => a.type === 'ledger/create') as (Extract<Action, { type: 'ledger/create' }> & { id: string })[]
    let after = brought({ ...s, ledgers: made.map((a) => ledger(a.id, a.name, a.code!)) }, p)
    after = run(after, ...(p.actions.filter((a) => a.type === 'chore/add') as Action[]), { type: 'desk/deploy', mode: 'pomodoro', entryId: after.entries.find((e) => e.title === 'Bins')!.id })
    const back = takenBack(p, after)
    const is = run(after, ...back)
    expect(is.entries.map((e) => e.title)).toEqual(['Bins'])
    expect(is.ledgers.map((l) => l.name)).toEqual(['Home'])
    expect(choresOf(is)).toEqual([])
  })
})

it('sets an open Someday task aside even when repeats can become chores', () => {
  const s = state()
  const p = plan(s, [
    row('Water the plants', { someday: true, repeat: { words: 'daily', as: { every: 'day', n: 1 } } }),
    row('Send the invoice', { someday: true, done: true }),
    row('Water the flowers', { tags: ['someday'] }),
  ], { repeats: 'back', done: true })
  const after = run(s, ...p.actions)
  expect(after.entries.map((e) => e.wait)).toEqual([{ kind: 'someday', at: NOW }, undefined, undefined])
  expect(after.entries[0].tags).toBeUndefined()
  expect(after.entries[2].tags).toEqual(['someday'])
})
