import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Many tasks at once, on the phone's own engine: one act for all that is marked, said in one line, and one Undo for it.
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove() {} }) } }))
vi.mock('./platform', () => ({ deviceName: 'Phone', readJson: async () => null, writeJson: async () => {} }))
vi.mock('./feel', () => ({ afterAct: () => {}, afterEvents: () => {}, beginAct: () => {}, announce: vi.fn() }))
const said = vi.hoisted(() => ({ text: '', undo: () => {}, still: () => true }))
vi.mock('./toast', () => ({ showToast: (text: string, o?: { undo: () => void; still?: () => boolean }) => Object.assign(said, { text, undo: o?.undo ?? (() => {}), still: o?.still ?? (() => true) }) }))

import { onDeskId, openFlow } from '@core/index'
import { PhoneEngine } from './engine'
import { act, current, setEngine } from './store'
import { allMarked, doToMarked, hideMarkable, markAll, markedOnes, showMarkable, startMarks, stopMarks, toggleMark } from './marks'
import { startOfDayIn } from '../shared/windows'

const TZ = 'America/Chicago'
const NOW = Date.parse('2026-12-22T10:00:00-06:00')
const flow = () => openFlow(current()).map((e) => e.title)
const id = (title: string) => current().entries.find((e) => e.title === title)!.id
const entry = (title: string) => current().entries.find((e) => e.title === title)!
const ALL = ['water the ferns', 'book the dentist', 'sort the photos', 'wash the car']
const LIST = {}
const mark = (...titles: string[]) => {
  showMarkable(LIST, openFlow(current()).map((e) => e.id))
  startMarks()
  for (const t of titles) toggleMark(id(t))
}

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.stubGlobal('location', { search: '?fresh' })
  setEngine(await PhoneEngine.boot())
  act({ type: 'settings/update', patch: { calendar: { ...current().settings.calendar, tz: TZ } } })
  for (const e of current().entries) act({ type: 'entry/delete', id: e.id })
  act({ type: 'ledger/create', id: 'home', name: 'Home', criterion: '', glyph: 'house' })
  for (const title of ALL) act({ type: 'entry/add', title, ledgerId: null, estimateMin: null })
})
afterEach(() => {
  stopMarks()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('marking', () => {
  it('goes by what the list shows, in its order, and lets go of what left it', () => {
    mark('sort the photos', 'water the ferns')
    expect(markedOnes()).toEqual([id('water the ferns'), id('sort the photos')])
    toggleMark(id('water the ferns'))
    markAll()
    expect([markedOnes().length, allMarked()]).toEqual([4, true])
    showMarkable(LIST, [id('book the dentist')])
    expect(markedOnes()).toEqual([id('book the dentist')])
    markAll()
    expect(markedOnes()).toEqual([])
  })

  it('is of the list on the screen: one that slides away ends its own, never the next one’s', () => {
    mark('wash the car')
    const next = {}
    showMarkable(next, [id('water the ferns')])
    expect(markedOnes()).toEqual([])
    startMarks()
    toggleMark(id('water the ferns'))
    hideMarkable(LIST)
    expect(markedOnes()).toEqual([id('water the ferns')])
    hideMarkable(next)
    expect([markedOnes(), allMarked()]).toEqual([[], false])
  })

  it('is over once something was done with it', () => {
    mark('wash the car')
    doToMarked({ to: 'clear' })
    toggleMark(id('book the dentist'))
    expect(markedOnes()).toEqual([])
  })
})

describe('what is done to all of them', () => {
  it('clears, and has each back where it was', () => {
    mark('book the dentist', 'wash the car')
    doToMarked({ to: 'clear' })
    expect([said.text, flow(), said.still()]).toEqual(['Cleared 2 tasks', ['water the ferns', 'sort the photos'], true])
    said.undo()
    expect([flow(), said.still()]).toEqual([ALL, false])
  })

  it.each(['delete', 'clear'] as const)('puts the one that was on the desk back there (%s)', (to) => {
    act({ type: 'entry/batch', ids: ALL.map(id), patch: { ledgerId: 'home' } })
    act({ type: 'desk/deploy', mode: 'pomodoro', entryId: id('book the dentist') })
    mark('book the dentist', 'water the ferns')
    doToMarked({ to })
    expect(onDeskId(current())).toBe(id('sort the photos'))
    said.undo()
    expect([flow(), current().desk.block?.entryId, current().desk.status]).toEqual([ALL, id('book the dentist'), 'running'])
  })

  it('files, and gives each its own ledger back', () => {
    act({ type: 'entry/update', id: id('wash the car'), patch: { ledgerId: 'home' } })
    mark('book the dentist', 'wash the car', 'sort the photos')
    doToMarked({ ledgerId: 'home' })
    // The third was there already.
    expect([said.text, openFlow(current()).filter((e) => e.ledgerId === 'home').length]).toEqual(['2 tasks moved to Home', 3])
    said.undo()
    expect(ALL.map((t) => entry(t).ledgerId)).toEqual([null, null, null, 'home'])
  })

  it('gives them a day, today as well as any', () => {
    const today = startOfDayIn(NOW, TZ)
    mark('water the ferns', 'book the dentist')
    doToMarked({ day: today })
    expect([said.text, entry('water the ferns').notBefore]).toEqual(['2 tasks for today', today])
    mark('water the ferns')
    doToMarked({ day: startOfDayIn(NOW + 3 * 86_400_000, TZ) })
    expect([said.text, entry('water the ferns').notBefore]).toEqual(['1 task for Fri', Date.parse('2026-12-25T00:00:00-06:00')])
    said.undo()
    expect(entry('water the ferns').notBefore).toBe(today)
  })

  it('sends them to the couch and has them back', () => {
    mark('sort the photos', 'wash the car')
    doToMarked({ to: 'couch' })
    expect([said.text, flow(), current().leisure.filter((x) => x.archivedAt === null).map((x) => x.title)]).toEqual(['2 tasks moved to the couch list', ALL.slice(0, 2), expect.arrayContaining(['sort the photos', 'wash the car'])])
    said.undo()
    expect([flow(), current().leisure.some((x) => x.archivedAt === null && x.title === 'wash the car')]).toEqual([ALL, false])
  })

  it('puts them up next and says so where nothing was to change', () => {
    mark('wash the car')
    doToMarked({ rush: true })
    expect([said.text, entry('wash the car').rush]).toEqual(['1 task up next', true])
    mark('wash the car')
    doToMarked({ rush: true })
    expect(said.text).toBe('Nothing to change')
  })

  it('gives them a priority, all alike, and each its own back', () => {
    act({ type: 'entry/update', id: id('wash the car'), patch: { level: 3 } })
    mark('water the ferns', 'wash the car')
    doToMarked({ level: 1 })
    expect([said.text, ALL.map((t) => entry(t).level ?? null), flow()]).toEqual(['2 tasks with priority 1', [1, null, null, 1], ALL])
    said.undo()
    expect(ALL.map((t) => entry(t).level ?? null)).toEqual([null, null, null, 3])
    mark('wash the car', 'book the dentist')
    doToMarked({ level: null })
    expect([said.text, entry('wash the car').level ?? null]).toEqual(['1 task with no priority', null])
  })

  it('takes back only what is still as it was left', () => {
    mark('water the ferns', 'book the dentist')
    doToMarked({ ledgerId: 'home' })
    act({ type: 'ledger/create', id: 'garden', name: 'Garden', criterion: '', glyph: 'plant' })
    act({ type: 'entry/update', id: id('water the ferns'), patch: { ledgerId: 'garden' } })
    said.undo()
    expect([entry('water the ferns').ledgerId, entry('book the dentist').ledgerId]).toEqual(['garden', null])
  })
})
