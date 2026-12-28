import { describe, expect, it } from 'vitest'
import { bySection, droppedOn, emptyState, epochOf, onDeskId, openFlow, reduce, type Action, type Ctx, type MayorlyState } from '../core/index'
import { eventsIn, onId } from '../core/calevents'
import { movesTo } from './ordering'
import { makeUndo, type UndoNote } from './undo'

const T0 = Date.UTC(2026, 11, 28, 15, 30)
const TZ = 'America/New_York'
function world(...titles: string[]) {
  let n = 0
  const base = emptyState()
  const notes: UndoNote[] = []
  const w = {
    s: { ...base, settings: { ...base.settings, calendar: { ...base.settings.calendar, tz: TZ } } } as MayorlyState,
    now: T0,
    ctx: (): Ctx => ({ now: w.now, newId: () => `id${++n}`, random: () => 0.5, device: 'mac' }),
    /** As the app does what the clerk or the clock does. */
    run: (a: Action) => { w.s = reduce(w.s, a, w.ctx()).state },
    /** As somebody does it; the next one is another moment. */
    act: async (...list: Action[]) => { for (const a of list) { const before = w.s; w.run(a); undo.acted(a, before) } await Promise.resolve(); w.now += 10_000 },
    id: (t: string) => [...w.s.entries, ...w.s.leisure].find((e) => e.title === t)!.id,
    open: () => w.s.entries.filter((e) => e.doneAt === null).map((e) => e.title),
    notes, says: () => notes.at(-1)?.says,
  }
  const undo = makeUndo({ state: () => w.s, ctx: w.ctx, act: w.run, note: (x) => notes.push(x) })
  w.run({ type: 'ledger/create', name: 'Work', code: 'WRK', glyph: 'briefcase', criterion: '' } as Action)
  for (const title of titles) w.run({ type: 'entry/add', title, ledgerId: null, estimateMin: null })
  return Object.assign(w, { undo })
}

describe('undo of what is done by hand', () => {
  it('brings back what was cleared or deleted, where it stood, and does it again', async () => {
    const w = world('one', 'two', 'three')
    await w.act({ type: 'entry/complete', id: w.id('two') })
    expect([w.open(), w.notes.at(-1)]).toEqual([['one', 'three'], { says: 'Cleared: two', at: T0, next: 'undo', loud: true }])
    await w.act({ type: 'entry/delete', id: w.id('one') })
    expect([w.open(), w.says()]).toEqual([['three'], 'Deleted: one'])
    expect(w.undo.undo()).toBe('Undone: deleted one')
    expect(w.undo.undo()).toBe('Undone: cleared two')
    expect(w.s.entries.filter((e) => !e.doneAt).sort((a, b) => a.order - b.order).map((e) => e.title)).toEqual(['one', 'two', 'three'])
    expect([w.undo.undo(), w.open().length]).toEqual(['Nothing to undo', 3])
    expect(w.undo.redo()).toBe('Done again: cleared two')
    expect(w.open()).toEqual(['three', 'one'].filter((t) => w.open().includes(t)).sort((a, b) => w.open().indexOf(a) - w.open().indexOf(b)))
    expect(w.open()).not.toContain('two')
    expect(w.undo.undo()).toBe('Undone: cleared two')
    expect(w.open()).toHaveLength(3)
  })
  it('takes back a flow put into another order as one thing, however many moves it was, and one row held on to', async () => {
    const titles = Array.from({ length: 90 }, (_, i) => `task ${i}`)
    const w = world(...titles)
    const flow = () => openFlow(w.s).map((e) => e.title)
    // As the shell hears it: each move by itself, one right after the other.
    const move = async (id: string, toIndex: number, after = 5) => {
      const before = w.s
      w.now += after
      w.run({ type: 'entry/move', id, toIndex })
      w.undo.acted({ type: 'entry/move', id, toIndex }, before)
      await Promise.resolve()
    }
    const turned = openFlow(w.s).map((e) => e.id).reverse()
    for (const m of movesTo(openFlow(w.s).map((e) => e.id), turned)) await move(m.id, m.toIndex)
    expect(flow()).toEqual([...titles].reverse())
    expect(w.notes.at(-1)).toMatchObject({ says: 'Moved 89 tasks in the flow', loud: true })
    expect(w.undo.undo()).toBe('Undone: moved 89 tasks in the flow')
    expect(flow()).toEqual(titles)
    expect(w.undo.redo()).toBe('Done again: moved 89 tasks in the flow')
    expect(flow()).toEqual([...titles].reverse())
    w.undo.undo()
    expect(w.undo.undo()).toBe('Nothing to undo')
    // One row, step by step with the key held down, is one move; another one later is another.
    for (const at of [1, 2, 3]) await move(w.id('task 0'), at, 40)
    await move(w.id('task 9'), 0, 2_000)
    expect(flow().slice(0, 5)).toEqual(['task 9', 'task 1', 'task 2', 'task 3', 'task 0'])
    w.undo.undo()
    expect(flow().slice(0, 4)).toEqual(['task 1', 'task 2', 'task 3', 'task 0'])
    w.undo.undo()
    expect(flow()).toEqual(titles)
    // Somebody put them into yet another order meanwhile: that stays. One written since stays where it is.
    await move(w.id('task 5'), 0, 2_000)
    w.run({ type: 'entry/move', id: w.id('task 7'), toIndex: 0 })
    expect(w.undo.undo()).toBe('Changed since, so it stays: moved in the flow')
    expect(flow().slice(0, 3)).toEqual(['task 7', 'task 5', 'task 0'])
    await move(w.id('task 5'), 0, 2_000)
    w.run({ type: 'entry/add', title: 'new', ledgerId: null, estimateMin: null })
    w.undo.undo()
    expect([flow().slice(0, 2), flow().at(-1)]).toEqual([['task 7', 'task 5'], 'new'])
  })
  it('takes back a tag, a wait, a copy and a step made a task', async () => {
    const w = world('one', 'two')
    await w.act({ type: 'entry/update', id: w.id('one'), patch: { tags: ['phone'] } })
    await w.act({ type: 'entry/update', id: w.id('one'), patch: { wait: { kind: 'waiting', on: w.id('two'), at: T0 } } })
    await w.act({ type: 'entry/subtask-add', id: w.id('two'), text: 'three' })
    await w.act({ type: 'entry/subtask-promote', id: w.id('two'), subId: w.s.entries.find((e) => e.title === 'two')!.subtasks![0].id })
    expect(w.open()).toContain('three')
    await w.act({ type: 'entry/duplicate', id: w.id('two') })
    expect(w.open()).toHaveLength(4)
    for (let i = 0; i < 5; i++) w.undo.undo()
    const one = w.s.entries.find((e) => e.title === 'one')!
    expect([w.open().sort(), one.tags ?? [], one.wait ?? null, w.s.entries.find((e) => e.title === 'two')!.subtasks ?? []]).toEqual([['one', 'two'], [], null, []])
  })

  it('says how much a task matters, one or many, and takes it back', async () => {
    const w = world('one', 'two', 'three')
    await w.act({ type: 'entry/update', id: w.id('one'), patch: { level: 1 } })
    expect(w.notes.at(-1)).toMatchObject({ says: 'one: priority 1', loud: true })
    await w.act({ type: 'entry/batch', ids: [w.id('one'), w.id('two')], patch: { level: 3 } })
    expect(w.says()).toBe('2 tasks: priority 3')
    await w.act({ type: 'entry/update', id: w.id('two'), patch: { level: null } })
    expect(w.says()).toBe('two: no priority')
    const levels = () => w.s.entries.map((e) => e.level ?? null)
    w.undo.undo()
    expect(levels()).toEqual([3, 3, null])
    w.undo.undo()
    expect(levels()).toEqual([1, null, null])
    w.undo.undo()
    expect(levels()).toEqual([null, null, null])
    expect(w.undo.redo()).toBe('Done again: one: priority 1')
    expect(levels()).toEqual([1, null, null])
  })
  it('puts a section back where it stood with the tasks that were under it, and takes out one that was made', async () => {
    const w = world('one', 'two', 'three')
    const l = w.s.ledgers[0].id
    const page = () => bySection(w.s, l, openFlow(w.s).filter((e) => e.ledgerId === l)).map((g) => `${g.section?.name ?? '-'}: ${g.tasks.map((e) => e.title).join(' ')}`)
    const section = (name: string) => w.s.ledgers[0].sections!.find((x) => x.name === name)!.id
    for (const t of ['one', 'two', 'three']) w.run({ type: 'entry/update', id: w.id(t), patch: { ledgerId: l } })
    await w.act({ type: 'section/add', ledgerId: l, name: 'Garden' })
    expect(w.notes.at(-1)).toMatchObject({ says: 'New section: Garden', loud: false })
    await w.act({ type: 'section/add', ledgerId: l, name: 'Shed' })
    await w.act({ type: 'entry/batch', ids: [w.id('one'), w.id('two')], patch: { sectionId: section('Garden') } })
    expect(w.says()).toBe('2 tasks under Garden')
    const was = page()
    expect(was).toEqual(['-: three', 'Garden: one two', 'Shed: '])
    await w.act({ type: 'section/remove', ledgerId: l, id: section('Garden') })
    expect(w.notes.at(-1)).toMatchObject({ says: 'Section taken off: Garden, its 2 tasks stay in Work', loud: true })
    expect(page()).toEqual(['-: one two three', 'Shed: '])
    expect(w.undo.undo()).toBe('Undone: section taken off Garden, its 2 tasks stay in Work')
    expect(page()).toEqual(was)
    w.undo.redo()
    expect(page()).toEqual(['-: one two three', 'Shed: '])
    w.undo.undo()
    await w.act({ type: 'section/move', ledgerId: l, id: section('Shed'), to: 0 })
    expect([w.says(), page()]).toEqual(['Section moved: Shed', ['-: three', 'Shed: ', 'Garden: one two']])
    await w.act({ type: 'section/rename', ledgerId: l, id: section('Garden'), name: 'Yard' })
    expect([w.says(), page()[2]]).toEqual(['Section renamed: Yard', 'Yard: one two'])
    w.undo.undo()
    w.undo.undo()
    expect(page()).toEqual(was)
    w.undo.undo()
    w.undo.undo()
    expect(page()).toEqual(['-: one two three', 'Garden: '])
  })
  it('takes a task dropped under a heading for one thing, its place there and all', async () => {
    const w = world('one', 'two', 'three', 'four')
    const l = w.s.ledgers[0].id
    for (const t of ['one', 'two', 'three', 'four']) w.run({ type: 'entry/update', id: w.id(t), patch: { ledgerId: l } })
    w.run({ type: 'section/add', ledgerId: l, name: 'Garden' })
    const g = w.s.ledgers[0].sections![0].id
    for (const t of ['one', 'two']) w.run({ type: 'entry/update', id: w.id(t), patch: { sectionId: g } })
    const flow = () => openFlow(w.s).map((e) => e.title)
    await w.act(...droppedOn(w.s, [w.id('four')], { ledgerId: l, sectionId: g, before: w.id('two') }))
    expect([flow(), w.s.entries.find((e) => e.title === 'four')!.sectionId, w.says()]).toEqual([['one', 'four', 'two', 'three'], g, 'four under Garden'])
    expect(w.undo.undo()).toBe('Undone: four under Garden')
    expect([flow(), w.s.entries.find((e) => e.title === 'four')!.sectionId ?? null]).toEqual([['one', 'two', 'three', 'four'], null])
    await w.act({ type: 'entry/update', id: w.id('one'), patch: { ledgerId: null } })
    expect(w.says()).toBe('one to the tray')
  })
  it('puts a picture back where it stood, takes one off that was put on, and gives one its name back', async () => {
    const w = world('ferns')
    const file = (n: number) => ({ id: n.toString(16).padStart(64, '0'), name: `fern ${n}.jpg`, type: 'image/jpeg', size: 9, at: T0 })
    const names = () => w.s.entries[0].files?.map((f) => f.name)
    await w.act({ type: 'task/file-add', id: w.id('ferns'), file: file(1) })
    expect(w.says()).toBe('Added: fern 1.jpg on ferns')
    await w.act({ type: 'task/file-add', id: w.id('ferns'), file: file(2) })
    await w.act({ type: 'task/file-remove', id: w.id('ferns'), fileId: file(1).id })
    expect([w.notes.at(-1)!.loud, w.says(), names()]).toEqual([true, 'Taken off: fern 1.jpg', ['fern 2.jpg']])
    await w.act({ type: 'task/file-rename', id: w.id('ferns'), fileId: file(2).id, name: 'sink.jpg' })
    expect(w.undo.undo()).toBe('Undone: renamed sink.jpg')
    expect(w.undo.undo()).toBe('Undone: taken off fern 1.jpg')
    expect(names()).toEqual(['fern 1.jpg', 'fern 2.jpg'])
    expect(w.undo.redo()).toBe('Done again: taken off fern 1.jpg')
    expect(names()).toEqual(['fern 2.jpg'])
    w.undo.undo()
    // Taken off elsewhere meanwhile: nothing is left to take back.
    w.run({ type: 'task/file-remove', id: w.id('ferns'), fileId: file(2).id })
    expect(w.undo.undo()).toBe('Changed since, so it stays: added fern 2.jpg on ferns')
    // Together with something else in one moment.
    const before = w.s
    w.run({ type: 'entry/update', id: w.id('ferns'), patch: { rush: true } })
    w.undo.acted({ type: 'entry/update', id: w.id('ferns'), patch: { rush: true } }, before)
    w.run({ type: 'task/file-add', id: w.id('ferns'), file: file(3) })
    w.undo.acted({ type: 'task/file-add', id: w.id('ferns'), file: file(3) }, before)
    await Promise.resolve()
    w.undo.undo()
    expect([names(), !!w.s.entries[0].rush]).toEqual([['fern 1.jpg'], false])
  })
  it('puts back one of an event that comes back, the later ones, or all of them', async () => {
    const w = world()
    await w.act({ type: 'calendar/event-add', title: 'Standup', start: epochOf({ day: '2026-12-28', min: 570 }, TZ), end: epochOf({ day: '2026-12-28', min: 585 }, TZ), entryId: null, repeat: { every: 'week', n: 1, days: [1, 2, 3, 4, 5] } })
    expect(w.says()).toBe('Added: Standup')
    const id = w.s.calendar.events[0].id
    const seen = () => eventsIn(w.s, T0 - 86_400_000, T0 + 9 * 86_400_000).map((e) => `${e.day} ${e.title} ${new Date(e.start).toISOString().slice(11, 16)}`)
    const was = seen()
    const on = onId(id, '2026-12-30')
    for (const [a, says] of [
      [{ type: 'calendar/event-delete', id: on }, 'Deleted: Standup, Wednesday'],
      [{ type: 'calendar/event-delete', id: on, scope: 'later' }, 'Deleted: Standup from Wednesday on'],
      [{ type: 'calendar/event-delete', id: on, scope: 'all' }, 'Deleted: Standup, all of them'],
      [{ type: 'calendar/event-update', id: on, patch: { start: epochOf({ day: '2026-12-30', min: 660 }, TZ), end: epochOf({ day: '2026-12-30', min: 690 }, TZ) } }, 'Changed: Standup, Wednesday'],
      [{ type: 'calendar/event-update', id: on, scope: 'later', patch: { title: 'Short standup' } }, 'Changed: Standup from Wednesday on'],
      [{ type: 'calendar/event-update', id: on, scope: 'all', patch: { repeat: { every: 'day', n: 2 } } }, 'Changed: Standup, all of them'],
    ] as [Action, string][]) {
      await w.act(a)
      expect(w.says()).toBe(says)
      const is = seen()
      expect(is, says).not.toEqual(was)
      w.undo.undo()
      expect(seen(), says).toEqual(was)
      w.undo.redo()
      expect(seen(), says).toEqual(is)
      w.undo.undo()
      expect(seen(), says).toEqual(was)
    }
  })
  it('takes the next one back with one that was cleared, and says when it is', async () => {
    const w = world()
    await w.act({ type: 'entry/capture', text: 'Send the hours every friday at 5pm' })
    const id = w.id('Send the hours')
    await w.act({ type: 'entry/complete', id })
    expect([w.says(), w.s.entries.length]).toEqual(['Cleared: Send the hours. Next: Jan 8 5 PM', 2])
    expect(w.undo.undo()).toMatch(/^Undone: cleared Send the hours/)
    expect([w.s.entries.map((e) => [e.id, e.doneAt]), w.s.trash]).toEqual([[[id, null]], []])
    w.undo.redo()
    expect(w.s.entries.map((e) => e.doneAt === null)).toEqual([false, true])
    w.undo.undo()
    await w.act({ type: 'entry/skip', id })
    expect(w.says()).toBe('Skipped: Send the hours. Next: Jan 8 5 PM')
    w.undo.undo()
    expect(w.s.entries[0].due).toBe(epochOf({ day: '2027-01-01', min: 17 * 60 }, TZ))
    await w.act({ type: 'entry/update', id, patch: { repeat: { every: 'day', n: 1 } } })
    expect(w.says()).toBe('Send the hours comes back every day')
    w.undo.undo()
    expect(w.s.entries[0]).toMatchObject({ repeat: { every: 'week', n: 1, days: [5] }, due: epochOf({ day: '2027-01-01', min: 17 * 60 }, TZ) })
  })
  it('puts one deleted for good into the trash again, as it was, and back in its place after that', async () => {
    const w = world('one', 'two', 'three')
    const ledger = w.s.ledgers[0].id
    w.run({ type: 'entry/note', id: w.id('two'), text: 'the blue one' })
    w.run({ type: 'superset/save', superset: { id: 'ss', name: 'Evening', slots: [{ id: 'a', target: { kind: 'entry', entryId: w.id('two') }, minutes: 10 }, { id: 'b', target: { kind: 'ledger', ledgerId: ledger }, minutes: 10 }], rounds: 1, restMin: 5, roundRestMin: 5, order: 'fixed', onClear: 'next-slot' } })
    w.run({ type: 'calendar/event-add', title: '', start: T0 + 3600_000, end: T0 + 7200_000, entryId: w.id('two'), origin: 'clerk' })
    const id = w.id('two')
    const was = w.s
    await w.act({ type: 'entry/delete', id })
    const binned = w.s.trash
    await w.act({ type: 'trash/drop', id })
    expect([w.s.trash, w.says(), w.notes.at(-1)!.loud]).toEqual([[], 'Deleted for good: two', true])
    expect([w.undo.undo(), w.s.trash]).toEqual(['Undone: deleted for good two', binned])
    expect([w.undo.redo(), w.s.trash]).toEqual(['Done again: deleted for good two', []])
    w.undo.undo()
    expect(w.undo.undo()).toBe('Undone: deleted two')
    expect([w.s.entries.find((e) => e.id === id)!.notes, openFlow(w.s).map((e) => e.title), w.s.supersets, w.s.trash]).toEqual(['the blue one', ['one', 'two', 'three'], was.supersets, []])
    // Its pin is there once, though both the task and the undo put it back.
    expect(w.s.calendar.events.map((e) => [e.entryId, e.start, e.origin])).toEqual([[id, T0 + 3600_000, 'clerk']])
  })
  it('puts several deleted for good back at once, and not one somebody wrote again since', async () => {
    const w = world('one', 'two', 'three')
    const ids = ['one', 'two'].map(w.id)
    await w.act({ type: 'entry/batch', ids, to: 'delete' })
    await w.act(...ids.map((id): Action => ({ type: 'trash/drop', id })))
    expect(w.says()).toBe('Deleted for good: 2 tasks')
    w.s = { ...w.s, entries: [...w.s.entries, { ...w.s.entries[0], id: ids[0], title: 'one again' }] }
    expect([w.undo.undo(), w.s.trash.map((t) => t.title)]).toEqual(['Undone: deleted for good 2 tasks', ['two']])
  })
  it('leaves an emptied trash empty: that was asked about', async () => {
    const w = world('one')
    await w.act({ type: 'entry/delete', id: w.id('one') })
    await w.act({ type: 'trash/empty' })
    expect(w.undo.next()).toBe('Deleted: one')
  })
  it('takes many at once for one', async () => {
    const w = world('one', 'two', 'three')
    const ids = ['one', 'two', 'three'].map(w.id)
    await w.act({ type: 'entry/batch', ids, patch: { ledgerId: w.s.ledgers[0].id } })
    expect(w.says()).toBe('3 tasks to Work')
    await w.act({ type: 'entry/batch', ids, patch: { due: epochOf({ day: '2027-01-01', min: null }, TZ) } })
    expect(w.says()).toBe('3 tasks due Fri')
    await w.act({ type: 'entry/batch', ids, to: { day: '2026-12-29' } })
    expect(w.says()).toBe('3 tasks put off to tomorrow')
    await w.act({ type: 'entry/batch', ids, to: 'clear' })
    expect([w.says(), w.open()]).toEqual(['Cleared: 3 tasks', []])
    for (let i = 0; i < 4; i++) w.undo.undo()
    expect(w.s.entries.map((e) => [e.ledgerId, e.due ?? null, e.notBefore ?? null, e.doneAt])).toEqual([[null, null, null, null], [null, null, null, null], [null, null, null, null]])
    // And what several acts of one moment did goes back in one.
    await w.act({ type: 'entry/complete', id: ids[0] }, { type: 'entry/complete', id: ids[1] })
    expect(w.open()).toEqual(['three'])
    w.undo.undo()
    expect(w.open()).toHaveLength(3)
  })
  it('takes what is typed letter by letter for one change', async () => {
    const w = world('one')
    const id = w.id('one')
    for (const estimateMin of [4, 45]) { await w.act({ type: 'entry/update', id, patch: { estimateMin } }); w.now -= 9_000 }
    w.now += 60_000
    expect(w.undo.undo()).toBe('Undone: one: 45 min')
    expect([w.s.entries[0].estimateMin, w.undo.undo()]).toEqual([null, 'Nothing to undo'])
  })
  it('leaves what was changed since, and says so', async () => {
    const w = world('one')
    const id = w.id('one')
    await w.act({ type: 'entry/update', id, patch: { due: epochOf({ day: '2027-01-01', min: null }, TZ) } })
    w.run({ type: 'entry/update', id, patch: { due: epochOf({ day: '2027-01-02', min: null }, TZ) } })
    expect(w.undo.undo()).toBe('Changed since, so it stays: one due Fri')
    expect(w.s.entries[0].due).toBe(epochOf({ day: '2027-01-02', min: null }, TZ))
  })
  it('takes out a line that was added, also once the clerk has filed it', async () => {
    const w = world()
    await w.act({ type: 'entry/capture', text: 'buy stamps' })
    w.run({ type: 'entry/file', id: w.id('buy stamps'), ledgerId: w.s.ledgers[0].id, estimateMin: 5, log: '', model: 'm', confidence: 'sure' } as Action)
    expect([w.undo.undo(), w.open()]).toEqual(['Undone: added buy stamps', []])
  })
  it('puts a task back on the running desk it was cleared from, its clock going on, and leaves another desk alone', async () => {
    const w = world('one', 'two')
    w.run({ type: 'desk/deploy', mode: 'blitz' })
    w.now += 60_000
    await w.act({ type: 'entry/complete', id: w.id('one') })
    expect(onDeskId(w.s)).toBe(w.id('two'))
    w.undo.undo()
    expect([onDeskId(w.s), w.s.desk.status, w.open()]).toEqual([w.id('one'), 'running', ['one', 'two']])
    await w.act({ type: 'entry/complete', id: w.id('one') })
    w.run({ type: 'desk/pause' })
    w.undo.undo()
    expect([onDeskId(w.s), w.s.desk.status]).toEqual([w.id('two'), 'paused'])
  })
  it('knows the other lists, and not the timer or a setting', async () => {
    const w = world('one')
    await w.act({ type: 'desk/deploy', mode: 'pomodoro' })
    await w.act({ type: 'settings/update', patch: { hudScale: 1.2 } })
    expect([w.undo.next(), w.notes]).toEqual([null, []])
    await w.act({ type: 'leisure/add', title: 'Tetris' })
    await w.act({ type: 'leisure/delete', id: w.id('Tetris') })
    expect(w.says()).toBe('Removed: Tetris')
    w.undo.undo()
    expect(w.s.leisure[0].archivedAt).toBeNull()
    await w.act({ type: 'chore/add', title: 'Dishes' })
    await w.act({ type: 'chore/done', id: w.s.chores[0].id })
    expect([w.says(), w.s.chores[0].doneAt !== null]).toEqual(['Done: Dishes', true])
    w.undo.undo()
    expect(w.s.chores[0].doneAt).toBeNull()
  })
})
