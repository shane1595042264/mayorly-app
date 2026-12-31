import { beforeEach, describe, expect, it, vi } from 'vitest'

const here = vi.hoisted(() => ({ ai: true, up: true, toasts: [] as { text: string; undo?: () => void; action?: string }[], left: new Set<string>() }))
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove() {} }) } }))
vi.mock('./platform', () => ({ deviceName: 'Phone', API_URL: '', native: false, web: false, readJson: async () => null, writeJson: async () => {} }))
vi.mock('./feel', () => ({ afterAct: () => {}, afterEvents: () => {}, beginAct: () => {} }))
vi.mock('./ai', () => ({ clerkEnabled: () => here.ai, captureUp: () => here.up, instruct: async () => null, waitsFor: () => null }))
vi.mock('./toast', () => ({ showToast: (text: string, o: { undo?: () => void; action?: string } = {}) => void here.toasts.push({ text, ...o }) }))
vi.mock('./typed', () => ({ reading: (t: string) => { here.left.add(t); return () => void here.left.delete(t) } }))
vi.mock('react', async (real) => ({ ...(await real<object>()), useSyncExternalStore: (_: unknown, get: () => unknown) => get() }))
import { PhoneEngine } from './engine'
import { applyOrder, closeOrder, giveOrder, isOrder, isOrderUnread, skipOrder, supersetIn, undoOrder, useOrder } from './orders'
import { act, current, setEngine } from './store'

const says = (raw: unknown) => async () => ({ text: JSON.stringify(raw), model: 'made-up' })
const WORK = { op: 'work', days: [1, 2, 3, 4, 5], start: '07:00', end: '16:00', ledgers: null }
const FERNS = { op: 'recipe', name: 'Ferns', when: { kind: 'daily', days: 'workdays', at: '06:00', holidays: false }, line: 'Water the ferns {date}', estimateMin: null }
const allow = (settings: 'auto' | 'ask' | 'never', recipes: 'auto' | 'ask' | 'never') => act({ type: 'settings/update', patch: { clerk: { ...current().settings.clerk, allow: { settings, recipes } } } })
const monday = () => current().settings.calendar.work.hours[1]
const steps = () => useOrder()?.plan?.steps.map((x) => x.status)

beforeEach(async () => {
  vi.stubGlobal('location', { search: '?fresh' })
  Object.assign(here, { ai: true, up: true })
  here.toasts.length = 0
  closeOrder(true)
  setEngine(await PhoneEngine.boot())
})

describe('an instruction typed on the phone', () => {
  it('is known by its words, and a plain line never is', () => {
    for (const line of ['set work to weekdays 7am to 4pm', 'every workday add Water the ferns', '! no meetings on friday']) expect(isOrder(line), line).toBe(true)
    for (const line of ['Water the ferns', 'make an app for the stream', '!', 'home: book the dentist ~15']) expect(isOrder(line), line).toBe(false)
    here.ai = false
    expect([isOrder('no work tomorrow'), isOrderUnread('no work tomorrow')]).toEqual([false, true])
  })
  it('does what it may at once, asks about the rest, and takes all of it back', async () => {
    allow('auto', 'ask')
    const was = monday()
    expect(await giveOrder('set work hours, and every workday add Water the ferns', says({ kind: 'ops', say: 'done', ops: [WORK, FERNS] }))).toBe(true)
    expect([steps(), monday(), current().recipes.length]).toEqual([['done', 'ask'], [{ start: 420, end: 960 }], 0])
    // One that still asks is kept, however Capture is closed.
    closeOrder()
    expect(steps()).toEqual(['done', 'ask'])
    applyOrder()
    expect([steps(), current().recipes.map((r) => r.line)]).toEqual([['done', 'done'], ['Water the ferns {date}']])
    undoOrder()
    expect([monday(), current().recipes.length, useOrder()?.undone]).toEqual([was, 0, true])
    undoOrder()
    closeOrder()
    expect(useOrder()).toBeNull()
  })
  it('does nothing it may not, and a no is a no', async () => {
    allow('never', 'ask')
    const was = monday()
    await giveOrder('set work hours, and every workday add Water the ferns', says({ kind: 'ops', say: '', ops: [WORK, FERNS] }))
    expect(steps()).toEqual(['never', 'ask'])
    skipOrder()
    expect([steps(), monday(), current().recipes.length]).toEqual([['never'], was, 0])
  })
  it('one that is a task comes back as one, and is written down until it was read', async () => {
    let answered = (_: { text: string; model: string }) => {}
    const line = giveOrder('! set the table', () => new Promise((yes) => { answered = yes }))
    expect([[...here.left], useOrder()?.plan]).toEqual([['set the table'], null])
    answered({ text: '{"kind":"task","ops":[]}', model: 'made-up' })
    expect([await line, useOrder(), here.left.size]).toEqual([false, null, 0])
  })
  it('says why nothing came of one', async () => {
    const saying = async (ask: Parameters<typeof giveOrder>[1]) => (await giveOrder('no work tomorrow', ask), useOrder()?.plan?.say)
    expect(await saying(async () => { throw new Error('busy') })).toBe('The clerk could not be reached. Try again in a moment.')
    expect(await saying(async () => null)).toContain('needs an AI')
    expect(await saying(async () => ({ text: 'hm', model: 'made-up' }))).toBe('The clerk could not read that. Say it another way?')
  })
  it('read once Capture is closed, it is said in a toast, with its Undo or its Apply', async () => {
    here.up = false
    allow('auto', 'ask')
    const was = monday()
    await giveOrder('set work hours', says({ kind: 'ops', say: '', ops: [WORK] }))
    expect(here.toasts[0].text).toContain('Blocked Monday to Friday')
    here.toasts[0].undo!()
    expect(monday()).toEqual(was)
    await giveOrder('every workday add Water the ferns', says({ kind: 'ops', say: '', ops: [FERNS] }))
    expect(here.toasts[1]).toMatchObject({ action: 'Apply', text: expect.stringContaining('The clerk asks') })
    here.toasts[1].undo!()
    expect([current().recipes.length, steps()]).toEqual([1, ['done']])
  })
})

describe('a superset in a line of Capture', () => {
  it('is read as on a computer, and any other line is none', () => {
    act({ type: 'ledger/create', name: 'Study', criterion: '', glyph: 'book' })
    expect(supersetIn('/ss study 25 x2', current(), () => 'n')).toMatchObject({ ok: true, superset: { rounds: 2 } })
    expect(supersetIn('/ss garden 25', current(), () => 'n')).toMatchObject({ ok: false })
    expect(supersetIn('study 25 x2', current(), () => 'n')).toBeNull()
  })
})
