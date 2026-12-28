import { describe, expect, it } from 'vitest'
import { emptyState, mergeStates, migrate, reduce, searchAll, syncContent, type Action, type FileRef, type MayorlyState } from './index'
import { cleanFile, cleanFileName, cleanFiles, FILES_MOST, filesChanged, filesNamed } from './files'
import { zonedEpoch } from './zone'

const TZ = 'America/New_York'
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const id = (n: number) => n.toString(16).padStart(64, '0')
const pic = (n: number, more: Partial<FileRef> = {}): FileRef => ({ id: id(n), name: `fern ${n}.jpg`, type: 'image/jpeg', size: 1000 + n, at: NOW, w: 800, h: 600, ...more })

let n = 0
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: NOW, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const world = (...as: Action[]) => { const s = emptyState(); s.settings.calendar.tz = TZ; return run(s, { type: 'entry/add', title: 'Repot the ferns', ledgerId: null, estimateMin: null }, ...as) }
const task = (s: MayorlyState, title = 'Repot the ferns') => s.entries.find((e) => e.title === title)!
const names = (x: { files?: FileRef[] } | undefined) => x?.files?.map((f) => f.name)
const add = (s: MayorlyState, ...files: FileRef[]) => run(s, ...files.map((file): Action => ({ type: 'task/file-add', id: task(s).id, file })))

describe('a file on a task', () => {
  it('is put on, renamed, taken off and put back where it was, each once', () => {
    let s = add(world(), pic(1), pic(2), pic(3), pic(2))
    expect(names(task(s))).toEqual(['fern 1.jpg', 'fern 2.jpg', 'fern 3.jpg'])
    s = run(s, { type: 'task/file-rename', id: task(s).id, fileId: id(2), name: '  the big\none ' }, { type: 'task/file-remove', id: task(s).id, fileId: id(1) })
    expect(names(task(s))).toEqual(['the big one', 'fern 3.jpg'])
    s = run(s, { type: 'task/file-add', id: task(s).id, file: pic(1), to: 0 })
    expect(names(task(s))).toEqual(['fern 1.jpg', 'the big one', 'fern 3.jpg'])
    expect(names(task(run(s, { type: 'task/file-rename', id: task(s).id, fileId: id(2), name: ' ' })))![1]).toBe('the big one')
  })

  it('stands on a couch item as well, and goes along to the couch, to a copy and to the next one of a task that comes back', () => {
    let s = add(world(), pic(1))
    s = run(s, { type: 'entry/duplicate', id: task(s).id })
    expect(s.entries.map((e) => names(e))).toEqual([['fern 1.jpg'], ['fern 1.jpg']])
    s = run(s, { type: 'entry/toLeisure', id: s.entries[0].id })
    expect(names(s.leisure[0])).toEqual(['fern 1.jpg'])
    s = run(s, { type: 'task/file-add', id: s.leisure[0].id, file: pic(5) })
    expect(names(s.leisure[0])).toEqual(['fern 1.jpg', 'fern 5.jpg'])
    // Onto the couch where one of that name is: with what each had.
    let two = add(world({ type: 'entry/capture', text: 'couch: Repot the ferns' }), pic(2))
    two = run(two, { type: 'task/file-add', id: two.leisure[0].id, file: pic(3) }, { type: 'entry/toLeisure', id: task(two).id })
    expect(names(two.leisure[0])).toEqual(['fern 3.jpg', 'fern 2.jpg'])

    let again = add(world(), pic(4))
    again = run(again, { type: 'entry/update', id: task(again).id, patch: { repeat: { every: 'day', n: 1 }, due: NOW } }, { type: 'entry/complete', id: task(again).id })
    expect(names(again.entries.find((e) => e.doneAt === null))).toEqual(['fern 4.jpg'])
  })

  it('comes in with a captured line, which then is a task, whatever the clerk made of it', () => {
    const s = world({ type: 'entry/capture', text: 'Ask about the sink', files: [pic(1), pic(1), { id: 'nonsense' } as FileRef] })
    expect(names(task(s, 'Ask about the sink'))).toEqual(['fern 1.jpg'])
    const said = run(world(), { type: 'entry/capture', text: 'dentist', files: [pic(1)], filing: { title: 'Dentist', ledgerId: null, estimateMin: null, leisure: false, log: 'x', event: { start: NOW, end: NOW + 3_600_000 } } })
    expect(said.calendar.events).toEqual([])
    expect(names(task(said, 'Dentist'))).toEqual(['fern 1.jpg'])
    const chore = run(world(), { type: 'entry/capture', text: 'chore: dishes', files: [pic(1)] })
    expect(chore.chores).toEqual([])
    expect(names(chore.entries.find((e) => /dishes/i.test(e.title)))).toEqual(['fern 1.jpg'])
    const couch = run(world(), { type: 'entry/capture', text: 'couch: Chess', files: [pic(1)] })
    expect(names(couch.leisure[0])).toEqual(['fern 1.jpg'])
  })

  it('is no more than twenty on one task', () => {
    const s = add(world(), ...Array.from({ length: 25 }, (_, i) => pic(i + 1)))
    expect(task(s).files).toHaveLength(FILES_MOST)
  })

  it('is found by its name, and named in the trash and in the history too', () => {
    let s = add(world(), pic(1, { name: 'windowsill plan.pdf' }))
    expect(searchAll(s, 'windowsill', { now: NOW }).found.map((x) => x.title)).toEqual(['Repot the ferns'])
    expect([...filesNamed(s).keys()]).toEqual([id(1)])
    s = run(s, { type: 'entry/delete', id: task(s).id })
    expect([...filesNamed(s).keys()]).toEqual([id(1)])
    s = run(s, { type: 'trash/empty' })
    expect(filesNamed(s).size).toBe(0)
  })
})

describe('what a file may be', () => {
  it('has a hash for an id, a name with no path in it, and a kind', () => {
    expect(cleanFile({ id: 'x', name: 'a', type: 'image/png', size: 1 })).toBeNull()
    expect(cleanFile({ id: id(1), name: 'a' })).toBeNull()
    expect(cleanFile({ id: id(1), name: '../../etc/passwd', type: 'text', size: 3.2, w: 5 })).toEqual({ id: id(1), name: '.. .. etc passwd', type: 'application/octet-stream', size: 3, at: 0 })
    expect(cleanFileName('bill\u202Egpj.exe')).toBe('billgpj.exe')
    expect(cleanFile({ id: id(1), name: '', type: 'IMAGE/PNG', size: 3 })).toMatchObject({ name: 'File', type: 'image/png' })
    expect(cleanFiles('files')).toEqual([])
  })

  it('is put right as a save is loaded, and a task without any gets none', () => {
    const s = add(world(), pic(1))
    const raw = JSON.parse(JSON.stringify(s)) as MayorlyState
    raw.entries[0].files = 'broken' as unknown as FileRef[]
    raw.entries.push({ ...raw.entries[0], id: 'other', files: undefined })
    const back = migrate(JSON.parse(JSON.stringify(raw)))!
    expect(back.entries[0].files).toEqual([])
    expect('files' in back.entries[1]).toBe(false)
  })
})

describe('a task with files and the clerk', () => {
  it('is made no event and no chore by it, since neither holds a file; a hand may', () => {
    const s = add(world(), pic(1))
    const id = task(s).id
    expect(run(s, { type: 'entry/toEvent', id, start: NOW + 3_600_000, end: NOW + 7_200_000 }).entries.some((e) => e.id === id)).toBe(true)
    expect(run(s, { type: 'entry/toChore', id, byClerk: true }).entries.some((e) => e.id === id)).toBe(true)
    const by = run(s, { type: 'entry/toChore', id })
    expect(names(by.trash[0])).toEqual(['fern 1.jpg'])
  })
})

describe('two copies of a task with files', () => {
  const at = (s: MayorlyState) => JSON.parse(JSON.stringify(s)) as MayorlyState

  it('keep what each put on and lose what either took off', () => {
    const base = add(world(), pic(1), pic(2))
    const here = run(base, { type: 'task/file-add', id: task(base).id, file: pic(3) }, { type: 'task/file-remove', id: task(base).id, fileId: id(1) })
    const there = run(base, { type: 'task/file-add', id: task(base).id, file: pic(4) }, { type: 'task/file-rename', id: task(base).id, fileId: id(2), name: 'renamed.jpg' })
    expect(names(task(mergeStates(here, there, null, 'mac', base)))).toEqual(['renamed.jpg', 'fern 4.jpg', 'fern 3.jpg'])
    expect(syncContent(here, 'mac')).not.toBe(syncContent(base, 'mac'))
  })

  it('an app that does not know them wrote the task anew: they are put back; taken off by hand, they are not', () => {
    const s = add(world(), pic(1))
    const old = at(s)
    delete old.entries[0].files
    old.entries[0].title = 'Repot the big ferns'
    const taken = run(s, { type: 'sync/replace', state: old })
    expect(task(taken, 'Repot the big ferns').files).toEqual([pic(1)])
    const merged = run(s, { type: 'sync/merge', state: old, syncedAt: NOW, base: s })
    expect(names(task(merged, 'Repot the big ferns'))).toEqual(['fern 1.jpg'])
    const off = at(run(s, { type: 'task/file-remove', id: task(s).id, fileId: id(1) }))
    expect(task(run(s, { type: 'sync/replace', state: off })).files).toEqual([])
    // Thrown away over there meanwhile, by that same app.
    const gone = at(run(old, { type: 'entry/delete', id: old.entries[0].id }))
    expect(names(run(s, { type: 'sync/replace', state: gone }).trash[0])).toEqual(['fern 1.jpg'])
  })
})

it('says what changed between two states, of tasks that are in both', () => {
  const a = add(world(), pic(1), pic(2))
  const b = run(a, { type: 'task/file-remove', id: task(a).id, fileId: id(1) }, { type: 'task/file-add', id: task(a).id, file: pic(3) }, { type: 'task/file-rename', id: task(a).id, fileId: id(2), name: 'two.jpg' },
    { type: 'entry/capture', text: 'Another', files: [pic(9)] })
  expect(filesChanged(a, b).map((c) => [c.did, c.file.name, c.at, c.was])).toEqual([['off', 'fern 1.jpg', 0, undefined], ['named', 'two.jpg', 0, 'fern 2.jpg'], ['on', 'fern 3.jpg', 1, undefined]])
  expect(filesChanged(a, a)).toEqual([])
})
