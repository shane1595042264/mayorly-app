import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// What a row, a sheet and a swipe do to a task, on the phone's own engine: each says what it did, and its Undo
// puts back exactly that.
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove() {} }) } }))
vi.mock('./platform', () => ({ deviceName: 'Phone', readJson: async () => null, writeJson: async () => {} }))
vi.mock('./feel', () => ({ afterAct: () => {}, afterEvents: () => {}, beginAct: () => {}, announce: vi.fn() }))
const said = vi.hoisted(() => ({ text: '', undo: () => {}, still: () => true }))
vi.mock('./toast', () => ({ showToast: (text: string, o: { undo: () => void; still?: () => boolean }) => Object.assign(said, { text, undo: o.undo, still: o.still ?? (() => true) }) }))

import { onDeskId, openFlow } from '@core/index'
import { PhoneEngine } from './engine'
import { act, current, setEngine } from './store'
import { announce } from './feel'
import { addList, clearTask, deleteTask, putOff, reopenTask, restoreTask, startTask, toChores, toCouch } from './taskacts'

const TZ = 'America/Chicago'
const flow = () => openFlow(current()).map((e) => e.title)
const id = (title: string) => (current().entries.find((e) => e.title === title) ?? current().leisure.find((x) => x.title === title))!.id
const entry = (title: string) => current().entries.find((e) => e.title === title)

beforeEach(async () => {
  vi.useFakeTimers({ now: Date.parse('2026-12-22T10:00:00-06:00'), toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.stubGlobal('location', { search: '?fresh' })
  const engine = await PhoneEngine.boot()
  setEngine(engine)
  act({ type: 'settings/update', patch: { calendar: { ...current().settings.calendar, tz: TZ } } })
  for (const e of current().entries) act({ type: 'entry/delete', id: e.id })
  for (const title of ['water the ferns', 'book the dentist', 'sort the photos']) act({ type: 'entry/add', title, ledgerId: null, estimateMin: null })
  vi.mocked(announce).mockClear()
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a task from anywhere', () => {
  it('cleared, and opened again where it was', () => {
    clearTask(id('book the dentist'))
    expect([said.text, flow(), said.still()]).toEqual(['Cleared book the dentist', ['water the ferns', 'sort the photos'], true])
    said.undo()
    expect([flow(), said.still()]).toEqual([['water the ferns', 'book the dentist', 'sort the photos'], false])
  })
  it('cleared on the desk comes back to the desk', () => {
    const it = id('book the dentist')
    startTask(it)
    expect(onDeskId(current())).toBe(it)
    clearTask(it)
    expect(onDeskId(current())).not.toBe(it)
    said.undo()
    expect([onDeskId(current()), entry('book the dentist')!.doneAt]).toEqual([it, null])
  })
  it('cleared twice says it once', () => {
    const it = id('book the dentist')
    clearTask(it)
    said.text = ''
    clearTask(it)
    expect(said.text).toBe('')
  })
  it('deleted, and back out of the trash in its place', () => {
    deleteTask(id('book the dentist'))
    expect(flow()).toEqual(['water the ferns', 'sort the photos'])
    said.undo()
    expect(flow()).toEqual(['water the ferns', 'book the dentist', 'sort the photos'])
  })
  it('put off until tomorrow in the calendar\'s zone, back to today with the same button, and Undo either way', () => {
    const it = id('sort the photos')
    putOff(it)
    expect([entry('sort the photos')!.notBefore, said.text]).toEqual([Date.parse('2026-12-23T00:00:00-06:00'), 'sort the photos is off until tomorrow'])
    putOff(it)
    expect([entry('sort the photos')!.notBefore, said.text]).toEqual([null, 'sort the photos can start today'])
    said.undo()
    expect(entry('sort the photos')!.notBefore).toBe(Date.parse('2026-12-23T00:00:00-06:00'))
  })
  it('due today goes along, and says so', () => {
    const it = id('sort the photos')
    const due = Date.parse('2026-12-22T17:00:00-06:00')
    act({ type: 'entry/update', id: it, patch: { due } })
    putOff(it)
    expect([entry('sort the photos')!.due, said.text]).toEqual([Date.parse('2026-12-23T17:00:00-06:00'), 'sort the photos is off until tomorrow, and due then'])
    said.undo()
    expect([entry('sort the photos')!.due, entry('sort the photos')!.notBefore]).toEqual([due, null])
  })
  it('an Undo left standing does nothing once the task has moved on', () => {
    putOff(id('sort the photos'))
    clearTask(id('sort the photos'))
    const { still } = { ...said }
    expect(still()).toBe(true)
    act({ type: 'entry/reopen', id: id('sort the photos') })
    expect(still()).toBe(false)
  })
  it('started while it runs still takes you to the timer', () => {
    startTask(id('water the ferns'))
    startTask(id('water the ferns'))
    expect(announce).toHaveBeenCalledWith('start')
  })
  it('onto the chores or the couch, and back as it was', () => {
    act({ type: 'entry/note', id: id('sort the photos'), text: 'the blue box' })
    toChores(id('water the ferns'))
    expect(flow()).not.toContain('water the ferns')
    said.undo()
    expect(flow()).toContain('water the ferns')
    toCouch(id('sort the photos'))
    expect([flow().includes('sort the photos'), current().leisure.find((x) => x.title === 'sort the photos')?.notes]).toEqual([false, 'the blue box'])
    said.undo()
    expect([entry('sort the photos')?.notes, current().leisure.some((x) => x.title === 'sort the photos' && x.archivedAt === null)]).toEqual(['the blue box', false])
  })
})

describe('a thing on the couch', () => {
  it('is cleared and taken off with a way back, which it had not on a phone', () => {
    act({ type: 'leisure/add', title: 'a long film' })
    const it = id('a long film')
    const there = () => current().leisure.find((x) => x.id === it)!
    clearTask(it)
    expect([there().archivedAt !== null, there().doneAt !== undefined]).toEqual([true, true])
    said.undo()
    expect([there().archivedAt, there().doneAt]).toEqual([null, undefined])
    deleteTask(it)
    expect([there().archivedAt !== null, said.text]).toEqual([true, 'Took a long film off the couch list'])
    said.undo()
    expect(there().archivedAt).toBeNull()
  })
})

describe('one that is over', () => {
  it('is opened again where it stood in the flow, and Undo clears it again without paying twice', () => {
    const it = id('water the ferns')
    startTask(it)
    vi.setSystemTime(Date.now() + 60 * 60_000)
    act({ type: 'desk/tick' })
    clearTask(it)
    const coins = () => current().tokens.reduce((n, t) => n + t.amount, 0)
    const had = coins()
    expect(had).toBeGreaterThan(0)
    reopenTask(it)
    expect([flow(), said.text, said.still()]).toEqual([['water the ferns', 'book the dentist', 'sort the photos'], 'water the ferns is open again', true])
    said.undo()
    expect([entry('water the ferns')!.doneAt !== null, coins(), said.still()]).toEqual([true, had, false])
  })
  it('that is open already is left as it is', () => {
    said.text = ''
    reopenTask(id('water the ferns'))
    expect([flow().length, said.text]).toEqual([3, ''])
  })
  it('deleted from the history, comes back as cleared and moves nobody', () => {
    const it = id('book the dentist')
    clearTask(it)
    deleteTask(it)
    expect([entry('book the dentist'), said.text]).toEqual([undefined, 'Deleted book the dentist'])
    said.undo()
    expect([entry('book the dentist')!.doneAt !== null, flow()]).toEqual([true, ['water the ferns', 'sort the photos']])
  })
  it('comes out of the trash to where it was, said by name, and Undo throws it away again', () => {
    act({ type: 'ledger/create', name: 'Home', criterion: '', glyph: 'house' })
    act({ type: 'entry/update', id: id('sort the photos'), patch: { ledgerId: current().ledgers.find((l) => l.name === 'Home')!.id } })
    const it = id('sort the photos')
    act({ type: 'entry/delete', id: it })
    restoreTask(it)
    expect([entry('sort the photos')?.doneAt, said.text]).toEqual([null, 'sort the photos is back in Home'])
    said.undo()
    expect([entry('sort the photos'), said.still(), current().trash.some((x) => x.id === it)]).toEqual([undefined, false, true])
  })
  it('on the couch goes back on that list, and Undo takes it off as it was', () => {
    act({ type: 'leisure/add', title: 'a long film' })
    const it = id('a long film')
    const there = () => current().leisure.find((x) => x.id === it)!
    act({ type: 'leisure/clear', id: it })
    reopenTask(it)
    expect([there().archivedAt, said.text]).toEqual([null, 'a long film is back on the couch list'])
    said.undo()
    expect(!!there().doneAt).toBe(true)
    act({ type: 'leisure/restore', id: it })
    act({ type: 'leisure/delete', id: it })
    reopenTask(it)
    said.undo()
    expect([there().archivedAt !== null, there().doneAt]).toEqual([true, undefined])
  })
})

describe('a list pasted into Capture', () => {
  it('is so many tasks, without its bullets and without what is on the list, and one Undo for all', () => {
    act({ type: 'leisure/add', title: 'a long film' })
    expect(addList('Weekend\n- [ ] Water the ferns\n- descale the kettle ~20m\n\n3. couch: the harbour game\n- a long film\n- descale the kettle ~20m')).toBe(3)
    expect([flow().slice(3), entry('descale the kettle')?.estimateMin, current().leisure.some((x) => x.title === 'the harbour game')]).toEqual([['Weekend', 'descale the kettle'], 20, true])
    expect([said.text, said.still()]).toEqual(['Added 3 tasks', true])
    // One started meanwhile and cleared is not taken back.
    act({ type: 'entry/complete', id: id('Weekend') })
    said.undo()
    expect([flow(), current().leisure.filter((x) => x.archivedAt === null).map((x) => x.title), said.still()]).toEqual([['water the ferns', 'book the dentist', 'sort the photos'], ['a long film'], false])
    expect(entry('Weekend')!.doneAt).not.toBeNull()
  })
  it('that is all there already adds nothing and says nothing', () => {
    said.text = ''
    expect([addList('water the ferns\nBook the dentist'), said.text]).toEqual([0, ''])
  })
  it('of a hundred lines is planned once', () => {
    const at = performance.now()
    expect(addList(Array.from({ length: 100 }, (_, i) => `box ${i} up to the attic`).join('\n'))).toBe(100)
    expect(performance.now() - at).toBeLessThan(2000)
  })
})
