import { beforeEach, describe, expect, it, vi } from 'vitest'

const here = vi.hoisted(() => ({
  ai: true, up: true, answer: null as unknown, steps: null as unknown[] | null, followed: [] as string[],
  toasts: [] as { text: string; undo?: () => void; action?: string }[], left: new Set<string>(),
}))
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove() {} }) } }))
vi.mock('./platform', () => ({ deviceName: 'Phone', API_URL: '', native: false, web: false, readJson: async () => null, writeJson: async () => {} }))
vi.mock('./feel', () => ({ afterAct: () => {}, afterEvents: () => {}, beginAct: () => {} }))
vi.mock('./links', () => ({ follow: (to: string) => void here.followed.push(to) }))
vi.mock('./feedback', () => ({ submitFeedback: async () => null }))
vi.mock('./ai', () => ({
  clerkEnabled: () => here.ai,
  captureUp: () => here.up,
  instruct: async () => (here.answer === null ? null : { text: JSON.stringify(here.answer), model: 'made-up' }),
  understand: () => (here.steps ? async () => here.steps : undefined),
  longer: () => undefined,
  pickTask: async () => null,
  addLine: async (line: string) => {
    const { act, current } = await import('./store')
    const had = new Set(current().entries.map((e) => e.id))
    act({ type: 'entry/capture', text: line })
    return current().entries.filter((e) => !had.has(e.id)).map((e) => ({ type: 'entry/delete', id: e.id }))
  },
}))
vi.mock('./toast', () => ({ showToast: (text: string, o: { undo?: () => void; action?: string } = {}) => void here.toasts.push({ text, ...o }) }))
vi.mock('./typed', () => ({ reading: (t: string) => { here.left.add(t); return () => void here.left.delete(t) } }))
vi.mock('react', async (real) => ({ ...(await real<object>()), useSyncExternalStore: (_: unknown, get: () => unknown) => get() }))
import { onDeskId } from '@core/index'
import { PhoneEngine } from './engine'
import { closeOrder, useOrder } from './orders'
import { act, current, setEngine } from './store'
import { closeTalk, giveLine, leaveTalk, say, talkLeft, undoTalk, useTalk, wayOf } from './told'

const give = (text: string) => giveLine(text, wayOf(text, current())!)
const id = (title: string) => current().entries.find((e) => e.title === title)!.id
const allow = (settings: 'auto' | 'ask') => act({ type: 'settings/update', patch: { clerk: { ...current().settings.clerk, allow: { ...current().settings.clerk.allow, settings } } } })

beforeEach(async () => {
  vi.stubGlobal('location', { search: '?fresh' })
  Object.assign(here, { ai: true, up: true, answer: null, steps: null })
  here.toasts.length = here.followed.length = 0
  closeOrder(true)
  closeTalk(true)
  setEngine(await PhoneEngine.boot())
  // What was asked in the test before this one is over.
  await say('never mind')
  closeTalk(true)
  for (const title of ['Water the ferns', 'Water the tomatoes', 'Book the dentist']) act({ type: 'entry/add', title, ledgerId: null, estimateMin: null })
})

describe('a line said to Mayorly on the phone', () => {
  it('goes the way it is meant, and a task goes none', () => {
    const way = (text: string) => wayOf(text, current())?.way ?? null
    expect(['make my blocks 45 minutes', 'no work tomorrow', 'delete the dentist task', '! how many coins do I have'].map(way)).toEqual(['set', 'clerk', 'tell', 'tell'])
    expect(['Water the ferns', 'make 45 name tags', 'turn off the oven', 'set the table', 'call mom friday'].map(way)).toEqual([null, null, null, null, null])
    // A setting this phone has no row for is a computer's: whoever reads the sentence knows of which.
    expect(way('turn on gaming mode')).toBe('tell')
    here.ai = false
    expect([way('make my blocks 45 minutes'), way('turn on gaming mode'), way('no work tomorrow')]).toEqual(['set', null, null])
  })
  it('a setting by its name is done at once, or asked about, as the clerk may', async () => {
    allow('auto')
    expect(await give('make my blocks 45 minutes')).toBe(true)
    expect([current().settings.focusMin, useOrder()?.plan?.steps.map((x) => [x.says, x.status]), useTalk()]).toEqual([45, [['Focus length: 45 min', 'done']], null])
    allow('ask')
    await give('make my blocks 30 minutes')
    expect([current().settings.focusMin, useOrder()?.plan?.steps[0].status]).toEqual([45, 'ask'])
  })
  it('what the clerk has no way to do is said the other way, all of it or the part that is left', async () => {
    here.answer = { kind: 'ops', say: '', ops: [] }
    expect(await give('! switch to book the dentist')).toBe(true)
    expect([onDeskId(current()), useTalk()?.is?.undoes, useOrder()]).toEqual([id('Book the dentist'), true, null])
    allow('auto')
    here.answer = { kind: 'ops', say: '', ops: [{ op: 'sessions', min: 25, max: 50 }, { op: 'other', ask: 'pause' }] }
    expect(await give('set my sessions to 25 to 50 minutes, and pause')).toBe(true)
    expect([current().settings.calendar.sessionMin, current().desk.status, useOrder()?.plan?.steps[0].status, useTalk()?.is?.says]).toEqual([25, 'paused', 'done', 'Paused'])
  })
  it('one the clerk reads as a task is one', async () => {
    here.answer = { kind: 'task', ops: [] }
    expect([await give('no work tomorrow'), useTalk(), useOrder()]).toEqual([false, null, null])
  })
  it('does it, says so, and takes it back', async () => {
    act({ type: 'desk/select', entryId: id('Water the ferns') })
    await say('switch to book the dentist')
    expect([onDeskId(current()), useTalk()?.is?.undoes]).toEqual([id('Book the dentist'), true])
    await undoTalk()
    expect(onDeskId(current())).toBe(id('Water the ferns'))
  })
  it('asks which one, and a question left alone is over', async () => {
    await say('switch to water the')
    const { is } = useTalk()!
    expect(is!.options!.map((o) => o.title).sort()).toEqual(['Water the ferns', 'Water the tomatoes'])
    // It waits for the next time Capture is opened.
    closeTalk()
    expect(useTalk()?.is).toBe(is)
    await say('Water the tomatoes', id('Water the tomatoes'))
    expect(onDeskId(current())).toBe(id('Water the tomatoes'))
    closeTalk()
    expect(useTalk()).toBeNull()
    await say('switch to water the')
    leaveTalk()
    await say('pause')
    expect(useTalk()!.is).toMatchObject({ says: 'Paused' })
    expect(useTalk()!.is!.options).toBeUndefined()
  })
  it('answered once Capture is closed, it is said in a toast, with its Undo or a way back to its question', async () => {
    here.up = false
    act({ type: 'desk/select', entryId: id('Water the ferns') })
    await say('switch to book the dentist')
    expect(here.toasts[0].text).toContain('Book the dentist')
    here.toasts[0].undo!()
    await vi.waitFor(() => expect(onDeskId(current())).toBe(id('Water the ferns')))
    await vi.waitFor(() => expect(here.toasts).toHaveLength(2))
    act({ type: 'desk/select', entryId: id('Book the dentist') })
    await say('switch to water the')
    expect(here.toasts[2]).toMatchObject({ action: 'Answer' })
    here.toasts[2].undo!()
    expect(here.followed).toEqual(['mayorly://capture'])
  })
  it('that closed Capture itself, by a start, is said in a toast too', async () => {
    await say('switch to book the dentist')
    expect(here.toasts).toEqual([])
    talkLeft()
    expect([here.toasts.length, here.toasts[0].text, useTalk()]).toEqual([1, 'On Book the dentist', null])
    await say('switch to water the')
    talkLeft()
    expect([here.toasts.length, !!useTalk()?.is?.options]).toEqual([1, true])
  })
  it('is written down until it was read', async () => {
    here.steps = []
    const done = give('! what is on the calendar')
    expect([...here.left]).toEqual(['what is on the calendar'])
    await done
    expect(here.left.size).toBe(0)
  })
})
