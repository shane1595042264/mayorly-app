import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '@core/index'
import { eventsIn } from '../../core/calevents'
import { planOut } from '../../shared/gcalout'
import { makeUndo, type UndoNote } from '../../shared/undo'
import { replanAction } from '../../shared/windows'
import type { Engine } from '../engine'
import type { Seal } from '../seal'
import { standIn, type GEv } from './gcalsync.fixture'

const asks: { scope: string; more: Record<string, string> }[] = []
let signIn = 0
vi.mock('electron', () => ({ powerMonitor: { on: () => {} }, shell: { openExternal: async () => {} } }))
vi.mock('../google', async (real) => ({
  ...(await real<typeof import('../google')>()),
  askGoogle: async (scope: string, more: Record<string, string>) => (asks.push({ scope, more }), { access_token: 'a-first', refresh_token: `r${++signIn}`, expires_in: 3600, scope }),
}))
const { Feeds } = await import('./feeds')
const { PlanOut } = await import('./gcalsync')

const MIN = 60_000
const HOUR = 60 * MIN
/** A Monday, 9 AM. */
const NOW = Date.UTC(2026, 11, 28, 9)
const at = (day: number, h: number, m = 0) => Date.UTC(2026, 11, 28 + day, h, m)
const HOURS = Array.from({ length: 7 }, () => [{ start: 9 * 60, end: 17 * 60 }])

function account(): MayorlyState {
  const s = emptyState()
  s.ledgers = [{ id: 'home', name: 'Home', code: 'HOM', criterion: 'The house.', glyph: 'house', handWritten: true, createdAt: NOW }]
  s.settings.calendar = { ...s.settings.calendar, tz: 'UTC', horizonDays: 3, hours: HOURS }
  let n = 0
  const ctx = { now: NOW, newId: () => `id${++n}`, random: () => 0.5, device: 'mac' }
  const acts: Action[] = [
    { type: 'entry/add', id: 'sink', title: 'Fix the sink', ledgerId: 'home', estimateMin: 180 },
    { type: 'entry/add', id: 'ferns', title: 'Water the ferns', ledgerId: 'home', estimateMin: 30 },
    { type: 'calendar/event-add', title: 'Dentist', start: at(1, 10), end: at(1, 11), note: 'Bring the old card' },
    replanAction(s, NOW),
  ]
  return acts.reduce((x, a) => reduce(x, a.type === 'schedule/replan' ? replanAction(x, NOW) : a, ctx).state, s)
}

/** A computer: its state, its cal.bin and the plan's shell, beside others of the same account. */
/** Each computer's folder, gone with its test: the random days make hundreds. */
const dirs: string[] = []
const folder = () => dirs[dirs.push(mkdtempSync(join(tmpdir(), 'plan-'))) - 1]
function computer(s = account(), device = 'mac', dir = folder()) {
  const heard = new Set<(a: Action, changed: boolean) => void>()
  let n = 0
  const w = {
    s, dir, inStep: true, who: 'dana@example.com', said: [] as string[], log: [] as string[], notes: [] as UndoNote[], away: false,
    get titles() { return eventsIn(w.s, 0, at(40, 0)).map((e) => `${e.title} ${new Date(e.start).toISOString().slice(5, 16)}`) },
    /** A hand's, or the planner's: whatever it is, the plan is made anew after it, as in the app. */
    act(a: Action) {
      engine.dispatch(a)
      engine.dispatch(replanAction(w.s, Date.now()))
    },
  }
  const ctx = () => ({ now: Date.now(), newId: () => `${device}-${++n}`, random: () => 0.5, device })
  const engine = {
    get state() { return w.s },
    deviceId: device,
    dispatch(a: Action) {
      const was = w.s
      w.s = reduce(w.s, a, ctx()).state
      for (const fn of heard) fn(a, w.s !== was)
    },
    onAction: (fn: (a: Action, changed: boolean) => void) => (heard.add(fn), () => heard.delete(fn)),
  }
  const seal = { available: () => true, seal: (t: string) => Buffer.from(t).reverse(), open: (b: Buffer) => ({ text: Buffer.from(b).reverse().toString(), reseal: false }) } as unknown as Seal
  const feeds = new Feeds(engine as unknown as Engine, seal, dir)
  const undo = makeUndo({ state: () => w.s, ctx, act: (a) => w.act(a), note: (x) => w.notes.push(x) })
  const looks = new Set<() => void>()
  const plan = new PlanOut({
    engine: engine as unknown as Engine, feeds, who: () => w.who, inStep: () => w.inStep, replan: () => engine.dispatch(replanAction(w.s, Date.now())),
    did: (acts) => acts.forEach((x) => undo.acted(x.action, x.before)), say: (t) => w.said.push(t), log: (t) => w.log.push(t), changed: () => {},
    pace: {
      away: () => w.away, still: () => false,
      poll: (fn, every) => {
        looks.add(fn)
        fn()
        const id = setInterval(() => every() !== null && fn(), MIN)
        return () => clearInterval(id)
      },
    },
  })
  feeds.planThere = (a) => plan.told(a)
  feeds.planDropped = (a) => plan.dropped(a)
  plan.start()
  return { w, feeds, plan, undo, engine, file: () => JSON.parse(Buffer.from(readFileSync(join(dir, 'cal.bin'))).reverse().toString()) }
}
const minutes = (n: number) => vi.advanceTimersByTimeAsync(n * MIN)

let google: ReturnType<typeof standIn>
beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  google = standIn()
  vi.stubGlobal('fetch', google.fetch)
  asks.length = 0
})
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** Signed in to Google, and the plan turned on. */
async function on(s?: MayorlyState, device?: string) {
  const c = computer(s, device)
  await c.feeds.connect()
  const id = c.feeds.accounts()[0].id
  expect(await c.plan.turnOn(id)).toEqual({ ok: true, message: 'Your plan is in Google Calendar, in the calendar Mayorly.' })
  return { ...c, id, there: () => c.feeds.accounts()[0].plan! }
}
const named = (title: string): GEv => {
  const e = google.live().find((x) => x.summary?.startsWith(title))
  if (!e) throw new Error(`no ${title} in ${google.seen().join(', ')}`)
  return e
}

describe('the plan in Google Calendar', () => {
  it('asks for one permission of its own, makes one calendar and writes what the calendar here shows', async () => {
    const c = await on()
    expect(asks.map((a) => a.scope)).toEqual(['https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/calendar.app.created'])
    expect(asks[1].more).toMatchObject({ login_hint: 'dana@example.com', access_type: 'offline' })
    expect(google.only().summary).toBe('Mayorly')
    expect(google.seen()).toEqual(['Fix the sink (1 of 2) 12-28T09:00 11:00', 'Fix the sink (2 of 2) 12-28T11:00 12:00', 'Water the ferns 12-28T12:00 12:30', 'Dentist 12-29T10:00 11:00'])
    expect(named('Dentist').description).toBe('Bring the old card')
    expect(c.there()).toEqual({ on: true, at: NOW, owner: null, error: null, waits: null })
    // Sealed with the sign-ins, and nothing of it in the account.
    expect(c.file().plan).toMatchObject({ refresh: 'r2', cal: google.only().id })
    expect(JSON.stringify(c.w.s)).not.toContain('group.calendar')
    // Never itself read as an outside calendar.
    expect(c.feeds.accounts()[0].cals.map((x) => x.name)).toEqual(['dana@example.com'])
    await c.feeds.refresh()
    expect([c.w.s.calendar.external, c.w.s.calendar.feeds.length]).toEqual([[], 1])
    const address = `https://calendar.google.com/calendar/ical/${encodeURIComponent(google.only().id)}/private-1/basic.ics`
    expect(await c.feeds.add(address, 'Plan', true)).toEqual({ ok: false, message: 'That is the calendar Mayorly writes your plan into. It is here already.' })
  })

  it('writes only what is another, a little after it changed, and asks for nothing while nothing did', async () => {
    const c = await on()
    google.calls.length = 0
    await minutes(10.1)
    expect(new Set(google.calls)).toEqual(new Set(['GET events']))
    google.calls.length = 0
    c.w.act({ type: 'calendar/event-update', id: c.w.s.calendar.events[0].id, patch: { title: 'Dentist, upstairs' } })
    await minutes(0.1)
    c.w.act({ type: 'calendar/event-update', id: c.w.s.calendar.events[0].id, patch: { start: at(1, 14), end: at(1, 15) } })
    await minutes(1)
    expect(google.calls.filter((x) => x !== 'GET events')).toEqual(['PATCH event'])
    expect(google.seen().at(-1)).toBe('Dentist, upstairs 12-29T14:00 15:00')
    google.calls.length = 0
    c.w.act({ type: 'calendar/event-delete', id: c.w.s.calendar.events[0].id })
    await minutes(1)
    expect(google.calls.filter((x) => x !== 'GET events')).toEqual(['DELETE event'])
    expect(c.w.s.calendar.events).toEqual([])
  })

  it('an event moved, renamed or written on there is that here, within a minute, and it can be undone', async () => {
    const c = await on()
    const e = named('Dentist')
    google.hand.move(e, at(1, 15), at(1, 16, 30))
    google.hand.change(e, { summary: 'Dentist, second floor', description: '<p>Bring the old card &amp; the new one</p>' })
    google.calls.length = 0
    await minutes(1.5)
    expect(c.w.s.calendar.events[0]).toMatchObject({ title: 'Dentist, second floor', start: at(1, 15), end: at(1, 16, 30), note: 'Bring the old card & the new one' })
    // Written down as known, once, and then it is quiet.
    expect(google.calls.filter((x) => x !== 'GET events')).toEqual(['PATCH event'])
    google.calls.length = 0
    await minutes(5)
    expect(google.calls.filter((x) => x !== 'GET events')).toEqual([])
    expect(c.w.notes.at(-1)).toMatchObject({ says: 'Changed: Dentist' })
    c.undo.undo()
    await minutes(1.5)
    expect(google.seen().at(-1)).toBe('Dentist 12-29T10:00 11:00')
    expect(c.w.s.calendar.events[0].title).toBe('Dentist')
  })

  it('a session moved there is a pin at that time, and the rest of the plan goes round it', async () => {
    const c = await on()
    google.hand.move(named('Water the ferns'), at(0, 15), at(0, 15, 30))
    await minutes(1.5)
    expect(c.w.s.calendar.events.filter((e) => e.entryId).map((e) => [e.title, e.start, e.end])).toEqual([['Water the ferns', at(0, 15), at(0, 15, 30)]])
    expect(google.seen().filter((x) => x.startsWith('Water'))).toEqual(['Water the ferns 12-28T15:00 15:30'])
    // Held longer there, it is held longer here, and it is one pin still.
    google.hand.move(named('Water the ferns'), at(0, 15), at(0, 16))
    await minutes(3)
    expect(c.w.s.calendar.events.filter((e) => e.entryId).map((e) => [e.start, e.end])).toEqual([[at(0, 15), at(0, 16)]])
    expect(google.seen().filter((x) => x.startsWith('Water'))).toHaveLength(1)
  })

  it('an event made there is an event here, and goes on there as the same one', async () => {
    const c = await on()
    const e = google.hand.add({ summary: 'Lunch with Ada', start: { dateTime: '2026-12-30T12:00:00Z' }, end: { dateTime: '2026-12-30T13:00:00Z' }, colorId: '7' })
    await minutes(1.5)
    expect(c.w.titles).toContain('Lunch with Ada 12-30T12:00')
    expect(c.w.notes.at(-1)).toMatchObject({ says: 'Added: Lunch with Ada' })
    expect(google.seen().filter((x) => x.startsWith('Lunch'))).toHaveLength(1)
    expect([named('Lunch').id, named('Lunch').colorId]).toEqual([e.id, '7'])
    // Moved here, that very one moves there. A copy made of it there is another event.
    const id = c.w.s.calendar.events.find((x) => x.title === 'Lunch with Ada')!.id
    c.w.act({ type: 'calendar/event-update', id, patch: { start: at(2, 13), end: at(2, 14) } })
    await minutes(1.5)
    expect(google.live().find((x) => x.id === e.id)!.start!.dateTime).toBe('2026-12-30T13:00:00.000Z')
    google.hand.add({ ...named('Lunch'), id: 'copyofthelunch', start: { dateTime: '2026-12-31T12:00:00Z' }, end: { dateTime: '2026-12-31T13:00:00Z' } })
    await minutes(2.5)
    expect(c.w.titles.filter((x) => x.startsWith('Lunch'))).toEqual(['Lunch with Ada 12-30T13:00', 'Lunch with Ada 12-31T12:00'])
    // Deleted here, it goes there.
    c.w.act({ type: 'calendar/event-delete', id })
    await minutes(1.5)
    expect(google.seen().filter((x) => x.startsWith('Lunch'))).toEqual(['Lunch with Ada 12-31T12:00 13:00'])
  })

  it('an event deleted there is deleted here, undo has it, and a session deleted there is written again', async () => {
    const c = await on()
    google.hand.remove(named('Dentist'))
    google.hand.remove(named('Water the ferns'))
    await minutes(1.5)
    expect(c.w.s.calendar.events).toEqual([])
    expect(c.w.notes.at(-1)).toMatchObject({ says: 'Deleted: Dentist', loud: true })
    expect(google.seen()).toContain('Water the ferns 12-28T12:00 12:30')
    expect(google.seen().join()).not.toContain('Dentist')
    c.undo.undo()
    await minutes(1.5)
    expect(google.seen()).toContain('Dentist 12-29T10:00 11:00')
    await minutes(5)
    expect(c.w.titles).toEqual(['Dentist 12-29T10:00'])
  })

  it('of what was changed on both sides the later change stands, of what only one changed that one', async () => {
    const c = await on()
    const id = c.w.s.calendar.events[0].id
    // Here first, there half a minute later, before any of it was written.
    google.down = true
    c.w.act({ type: 'calendar/event-update', id, patch: { start: at(1, 12), end: at(1, 13), note: 'Bring nothing' } })
    await minutes(0.5)
    google.hand.move(named('Dentist'), at(1, 16), at(1, 17))
    google.down = false
    await minutes(3)
    expect(c.w.s.calendar.events[0]).toMatchObject({ start: at(1, 16), note: 'Bring nothing' })
    expect([google.seen().at(-1), named('Dentist').description]).toEqual(['Dentist 12-29T16:00 17:00', 'Bring nothing'])
    // There first, here later.
    google.down = true
    google.hand.move(named('Dentist'), at(1, 9), at(1, 10))
    await minutes(0.5)
    c.w.act({ type: 'calendar/event-update', id, patch: { start: at(1, 14), end: at(1, 15) } })
    await minutes(0.5)
    google.down = false
    await minutes(6)
    expect([c.w.s.calendar.events[0].start, google.seen().at(-1)]).toEqual([at(1, 14), 'Dentist 12-29T14:00 15:00'])
  })

  it('one of an event that comes back is moved and deleted by itself, and beyond the range nothing is written', async () => {
    const s = reduce(account(), { type: 'calendar/event-add', title: 'Standup', start: at(0, 9, 30), end: at(0, 9, 45), repeat: { every: 'day', n: 1 } }, { now: NOW, newId: () => 'daily', random: () => 0.5, device: 'mac' }).state
    const c = await on(reduce(s, replanAction(s, NOW), { now: NOW, newId: () => 'x', random: () => 0.5, device: 'mac' }).state)
    const stand = () => google.seen().filter((x) => x.startsWith('Standup'))
    expect(stand()).toEqual(['Standup 12-28T09:30 09:45', 'Standup 12-29T09:30 09:45', 'Standup 12-30T09:30 09:45'])
    const [, tue, wed] = google.live().filter((e) => e.summary === 'Standup')
    google.hand.move(tue, at(1, 13), at(1, 13, 15))
    google.hand.remove(wed)
    await minutes(1.5)
    expect(c.w.titles.filter((x) => x.startsWith('Standup')).slice(0, 4)).toEqual(['Standup 12-28T09:30', 'Standup 12-29T13:00', 'Standup 12-31T09:30', 'Standup 01-01T09:30'])
    expect(stand()).toEqual(['Standup 12-28T09:30 09:45', 'Standup 12-29T13:00 13:15'])
  })

  it('one that comes back made there is one here, and stands there once for each time; what no event here can be stays theirs', async () => {
    const c = await on()
    const m = google.hand.add({ summary: 'Bins out', start: { dateTime: '2026-12-28T19:00:00Z', timeZone: 'UTC' }, end: { dateTime: '2026-12-28T19:15:00Z' }, recurrence: ['RRULE:FREQ=DAILY;COUNT=4'] })
    google.hand.add({ id: `${m.id}_20261229T190000Z`, recurringEventId: m.id, originalStartTime: { dateTime: '2026-12-29T19:00:00Z' }, summary: 'Bins out', start: { dateTime: '2026-12-29T20:00:00Z' }, end: { dateTime: '2026-12-29T20:15:00Z' } })
    google.hand.add({ summary: 'Book club', start: { dateTime: '2026-12-29T19:00:00Z' }, end: { dateTime: '2026-12-29T20:00:00Z' }, recurrence: ['RRULE:FREQ=MONTHLY;BYDAY=-1TU'] })
    google.hand.add({ summary: 'Away', start: { date: '2026-12-30' }, end: { date: '2027-01-02' } })
    await minutes(3)
    expect(c.w.titles.filter((x) => !x.startsWith('Dentist'))).toEqual(['Bins out 12-28T19:00', 'Bins out 12-29T20:00', 'Bins out 12-30T19:00', 'Bins out 12-31T19:00'])
    expect(google.live().find((e) => e.id === m.id)).toBeUndefined()
    expect(google.seen().filter((x) => /Bins|Book|Away/.test(x)).sort()).toEqual(['Away 2026-12-30 2027-01-02', 'Bins out 12-28T19:00 19:15', 'Bins out 12-29T20:00 20:15', 'Bins out 12-30T19:00 19:15', 'Book club 12-29T19:00 20:00'])
    // One made to come back there does so here as well.
    google.hand.change(named('Dentist'), { recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20270106T000000Z'] })
    await minutes(3)
    expect(c.w.titles.filter((x) => x.startsWith('Dentist'))).toEqual(['Dentist 12-29T10:00', 'Dentist 01-05T10:00'])
    expect(google.seen().filter((x) => x.startsWith('Dentist'))).toEqual(['Dentist 12-29T10:00 11:00'])
  })

  it('made a whole day there, an event of yours is written again; what is over stays, and a session on now is not written each minute', async () => {
    const c = await on()
    google.hand.change(named('Dentist'), { start: { date: '2026-12-29' }, end: { date: '2026-12-30' } })
    await minutes(1.5)
    expect(google.seen()).toContain('Dentist 12-29T10:00 11:00')
    google.calls.length = 0
    c.engine.dispatch(replanAction(c.w.s, Date.now()))
    for (let i = 0; i < 25; i++) {
      await minutes(1)
      c.engine.dispatch(replanAction(c.w.s, Date.now()))
    }
    expect(google.calls.filter((x) => x !== 'GET events')).toEqual([])
    c.w.act({ type: 'calendar/event-add', title: 'Tea', start: NOW + 30 * MIN, end: NOW + 40 * MIN })
    await minutes(2)
    expect(google.seen().join()).toContain('Tea')
    await vi.advanceTimersByTimeAsync(2 * HOUR)
    expect([google.seen().join().includes('Tea'), c.w.titles.join().includes('Tea')]).toEqual([true, true])
  })

  it('too much at once goes there later, each time twice as late, and all of it comes there', async () => {
    const s = account()
    const many = Array.from({ length: 120 }, (_, i) => i).reduce((x, i) => reduce(x, { type: 'calendar/event-add', title: `Shift ${i}`, start: at(1, 12) + i * 5 * MIN, end: at(1, 12) + (i + 1) * 5 * MIN }, { now: NOW, newId: () => `shift${i}`, random: () => 0.5, device: 'mac' }).state, s)
    google.room = 60
    const c = computer(many)
    await c.feeds.connect()
    const id = c.feeds.accounts()[0].id
    expect(await c.plan.turnOn(id)).toEqual({ ok: false, message: 'Google wants fewer changes at once. The rest goes there in a while.' })
    expect(google.live()).toHaveLength(59)
    expect(google.asked.filter((x) => x.includes('/batch/'))).toHaveLength(2)
    expect(c.feeds.accounts()[0].plan).toMatchObject({ on: true, error: { again: false } })
    google.asked.length = 0
    await minutes(10)
    // At about half a minute, one more, two more and four more.
    expect(google.asked.filter((x) => x.includes('/batch/')).length).toBeLessThan(6)
    google.room = null
    await minutes(20)
    expect([google.live().length, c.feeds.accounts()[0].plan!.error]).toEqual([c.w.s.calendar.blocks.length + 121, null])
    // Each only once.
    expect(new Set(google.live().map((e) => e.summary)).size).toBe(google.live().length)
  })

  it('goes on after Google could not be reached, after a word it no longer knows, and where it takes no batches', async () => {
    const c = await on()
    google.down = true
    c.w.act({ type: 'calendar/event-add', title: 'Tea', start: at(1, 16), end: at(1, 17) })
    await minutes(1.5)
    expect(c.there().error?.says).toBe('Google cannot be reached. Your plan goes there as soon as it can.')
    google.down = false
    google.noBatch = true
    google.oldest = 1e9
    google.hand.remove(named('Dentist'))
    await minutes(3)
    google.oldest = 0
    await minutes(3)
    expect(c.there().error).toBe(null)
    expect(google.seen().at(-1)).toBe('Tea 12-29T16:00 17:00')
    expect(c.w.titles).toEqual(['Tea 12-29T16:00'])
  })

  it('changed there while it was being written, theirs is not written over', async () => {
    const c = await on()
    google.before = () => {
      google.before = null
      google.hand.move(named('Dentist'), at(1, 15), at(1, 16))
    }
    c.w.act({ type: 'calendar/event-update', id: c.w.s.calendar.events[0].id, patch: { title: 'Dentist, upstairs' } })
    await minutes(3)
    expect(google.seen().at(-1)).toBe('Dentist, upstairs 12-29T15:00 16:00')
    expect(c.w.titles).toEqual(['Dentist, upstairs 12-29T15:00'])
  })

  it('never writes for ever what Google keeps in words of its own, nor takes them for a change of yours', async () => {
    google.keeps = (t) => t.replace('old', 'OLD')
    const c = await on()
    google.calls.length = 0
    await minutes(10)
    expect(new Set(google.calls)).toEqual(new Set(['GET events']))
    expect(c.w.s.calendar.events[0].note).toBe('Bring the old card')
  })

  it('goes on after a restart: what was done there meanwhile is done here, and nothing is written twice', async () => {
    const c = await on()
    google.hand.move(named('Water the ferns'), at(0, 15), at(0, 15, 30))
    google.hand.remove(named('Dentist'))
    // So long ago that Google says no more of it.
    google.only().events.forEach((e, id) => e.status === 'cancelled' && google.only().events.delete(id))
    const next = computer(c.w.s, 'mac', c.w.dir)
    c.plan.dropped('nobody')
    await c.plan.turnOff(false)
    vi.clearAllTimers()
    // The file as it was before the other one was turned off.
    expect(next.feeds.plan?.alive).toHaveLength(1)
    next.plan.start()
    await minutes(1)
    expect(next.w.s.calendar.events.map((e) => [e.title, e.start])).toEqual([['Water the ferns', at(0, 15)]])
    expect(google.seen().filter((x) => x.startsWith('Water'))).toEqual(['Water the ferns 12-28T15:00 15:30'])
    expect(google.seen()).toHaveLength(3)
  })

  it('two computers write into one calendar, the one used last alone, and neither before it has heard the account', async () => {
    const mac = await on()
    const held = { ...mac.w.s, desk: { ...mac.w.s.desk, device: { id: 'pc', name: 'The PC', at: Date.now() } } }
    mac.w.s = held
    expect(mac.there().waits).toBe('The PC')
    const pc = await on(held, 'pc')
    expect(google.cals.size).toBe(1)
    expect(google.live()).toHaveLength(4)
    google.calls.length = 0
    pc.w.inStep = false
    pc.w.act({ type: 'calendar/event-add', title: 'Tea', start: at(1, 16), end: at(1, 17) })
    await minutes(3)
    expect(google.calls).toEqual([])
    pc.w.inStep = true
    await minutes(1)
    expect(google.seen()).toContain('Tea 12-29T16:00 17:00')
    // The Mac hears of it and is used again: the same names, so nothing is there twice.
    mac.w.s = { ...pc.w.s, desk: { ...pc.w.s.desk, device: { id: 'mac', name: 'The Mac', at: Date.now() } } }
    pc.w.s = mac.w.s
    google.calls.length = 0
    await minutes(2)
    expect(google.seen()).toHaveLength(5)
    expect(google.calls.filter((x) => x !== 'GET events')).toEqual([])
    // With the desk on a phone, the computer used last writes.
    mac.w.s = { ...mac.w.s, words: [{ at: 1, by: 'pc' }, { at: 2, by: 'mac' }, { at: 3, by: 'phone-1' }], desk: { ...mac.w.s.desk, device: { id: 'phone-1', name: 'A phone', at: 3 } } }
    pc.w.s = mac.w.s
    expect([mac.there().waits, pc.there().waits]).toEqual([null, 'another computer'])
  })

  it('a permission taken back turns it off, says so, and another yes goes on in the same calendar', async () => {
    const c = await on()
    const cal = google.only().id
    google.ended.add(c.file().plan.refresh)
    await vi.advanceTimersByTimeAsync(2 * HOUR)
    expect(c.there()).toMatchObject({ on: false, error: { says: 'Google took the permission back, so your plan no longer goes there. Turn it on again to go on.', again: true } })
    google.calls.length = 0
    await minutes(30)
    expect(google.calls).toEqual([])
    expect((await c.plan.turnOn(c.id)).ok).toBe(true)
    expect([google.only().id, c.there().on, c.there().error]).toEqual([cal, true, null])
  })

  it('the calendar removed there is made again with the next change, once, and then said', async () => {
    const c = await on()
    google.cals.clear()
    await minutes(1.5)
    expect(c.there().error?.says).toMatch(/made again with the next change/)
    await minutes(5)
    expect(google.cals.size).toBe(0)
    // Nothing of what was in it is deleted here.
    expect(c.w.titles).toEqual(['Dentist 12-29T10:00'])
    c.w.act({ type: 'calendar/event-add', title: 'Tea', start: at(1, 16), end: at(1, 17) })
    await minutes(1.5)
    expect([google.live().length, c.there().error]).toEqual([5, null])
    google.cals.clear()
    await minutes(1.5)
    c.w.act({ type: 'calendar/event-add', title: 'Soup', start: at(1, 18), end: at(1, 19) })
    await minutes(10)
    expect([google.cals.size, c.there().error?.says]).toEqual([0, 'The calendar Mayorly was removed in Google a second time, so your plan no longer goes there. Turn it off and on to begin again.'])
    expect((await c.plan.turnOff(false)).ok).toBe(true)
    expect((await c.plan.turnOn(c.id)).ok).toBe(true)
    expect(google.live()).toHaveLength(6)
  })

  it("Google's side not turned on yet: it says so with the page, stays on and goes on by itself", async () => {
    const c = computer()
    await c.feeds.connect()
    const id = c.feeds.accounts()[0].id
    google.fails = { status: 403, body: { error: { errors: [{ reason: 'accessNotConfigured' }], details: [{ metadata: { activationUrl: 'https://console.cloud.google.com/apis/library/calendar-json.googleapis.com' } }] } } }
    expect((await c.plan.turnOn(id)).ok).toBe(false)
    google.fails = null
    await c.plan.retry()
    expect(c.feeds.accounts()[0].plan).toMatchObject({ on: true, error: null })
    expect(google.live()).toHaveLength(4)
  })

  it('off keeps the calendar or deletes it, and it is one again when it comes back on', async () => {
    const c = await on()
    expect(await c.plan.turnOff(false)).toEqual({ ok: true, message: 'Off. The calendar Mayorly stays there as it is.' })
    expect([google.live().length, c.there(), c.file().plan]).toEqual([4, undefined, undefined])
    c.w.act({ type: 'calendar/event-delete', id: c.w.s.calendar.events[0].id })
    google.calls.length = 0
    await minutes(10)
    expect(google.calls).toEqual([])
    await c.plan.turnOn(c.id)
    expect(google.live()).toHaveLength(3)
    google.down = true
    expect((await c.plan.turnOff(true)).message).toMatch(/^The calendar is still there\./)
    expect(c.there().on).toBe(true)
    google.down = false
    expect((await c.plan.turnOff(true)).ok).toBe(true)
    expect([google.cals.size, c.there()]).toEqual([0, undefined])
    // The account goes with both of its yeses.
    await c.plan.turnOn(c.id)
    await c.feeds.drop(c.id)
    expect(google.revoked).toHaveLength(2)
    expect(google.cals.size).toBe(1)
  })

  it('a calendar emptied at once empties nothing here', async () => {
    const s = Array.from({ length: 15 }, (_, i) => i).reduce((x, i) => reduce(x, { type: 'calendar/event-add', title: `Shift ${i}`, start: at(1, 12) + i * 5 * MIN, end: at(1, 12) + (i + 1) * 5 * MIN }, { now: NOW, newId: () => `shift${i}`, random: () => 0.5, device: 'mac' }).state, account())
    const c = await on(s)
    const n = google.live().length
    for (const e of google.live()) google.hand.remove(e)
    await minutes(2)
    expect([c.w.titles.length, google.live().length]).toEqual([16, n])
    expect(c.w.said).toEqual(['16 events vanished from Google Calendar at once. They stay here and are written there again'])
  })
  // Days nobody planned: both sides at once, with no network now and then and a limit. FROM=1 DAYS=500 for more of them.
  it('is the same on both sides once it is quiet, whatever was done on either', async () => {
    const [from, days] = [Number(process.env.FROM ?? 1), Number(process.env.DAYS ?? 25)]
    for (let seed = from; seed < from + days; seed++) {
      vi.setSystemTime(NOW)
      google = standIn()
      vi.stubGlobal('fetch', google.fetch)
      let x = seed * 7919
      const dice = (n: number) => ((x = (Math.imul(x, 1103515245) + 12345) >>> 0), Math.floor((x / 2 ** 32) * n))
      const c = await on()
      const did: string[] = []
      for (let i = 0; i < 40; i++) {
        const live = google.live()
        const e = live[dice(live.length)]
        const mine = eventsIn(c.w.s, Date.now(), Date.now() + 4 * 24 * HOUR)
        const own = mine[dice(mine.length)]
        const t = Math.ceil(Date.now() / (5 * MIN)) * 5 * MIN + dice(60) * 30 * MIN
        const long = (1 + dice(6)) * 15 * MIN
        const what = dice(14)
        did.push(`${what} ${own?.title} ${e?.summary}`)
        if (what === 0) c.w.act({ type: 'calendar/event-add', title: `Here ${i}`, start: t, end: t + long, ...(dice(3) ? {} : { repeat: { every: 'day', n: 1 + dice(2) } }) })
        else if (what === 1 && own) c.w.act({ type: 'calendar/event-update', id: own.id, patch: { start: t, end: t + long }, ...(own.series && dice(2) ? { scope: 'later' } : {}) })
        else if (what === 2 && own) c.w.act({ type: 'calendar/event-delete', id: own.id })
        else if (what === 3 && own) c.w.act({ type: 'calendar/event-update', id: own.id, patch: { title: `Named here ${i}`, note: `Written here ${i}` } })
        else if (what === 4) c.w.act({ type: 'entry/add', id: `task${i}`, title: `Task ${i}`, ledgerId: 'home', estimateMin: 30 + dice(6) * 30 })
        else if (what === 5) c.w.act({ type: 'entry/complete', id: c.w.s.entries[dice(c.w.s.entries.length)].id } as Action)
        else if (what === 6 && e) google.hand.move(e, t, t + long)
        else if (what === 7 && e) google.hand.remove(e)
        else if (what === 8 && e) google.hand.change(e, { summary: `Named there ${i}` })
        else if (what === 9) google.hand.add({ summary: `There ${i}`, start: { dateTime: new Date(t).toISOString() }, end: { dateTime: new Date(t + long).toISOString() }, ...(dice(3) ? {} : { recurrence: ['RRULE:FREQ=DAILY;COUNT=3'] }) })
        else if (what === 10) c.undo.undo()
        else if (what === 11) google.down = !google.down
        else if (what === 12) google.room = google.room === null ? dice(4) : null
        else if (what === 13) google.oldest = 1e9
        await minutes(dice(3) + dice(10) / 10)
        google.oldest = 0
      }
      google.down = false
      google.room = null
      await minutes(90)
      const now = Date.now()
      const says = (s: string, e: number, t: string) => `${s} ${new Date(e).toISOString()} ${t}`
      const here = planOut(c.w.s, now).map((i) => says(i.gid, i.end, i.title)).sort()
      const there = google.live().filter((e) => Date.parse(e.end!.dateTime!) > now && Date.parse(e.start!.dateTime!) < c.w.s.calendar.horizonEnd!).map((e) => says(e.id, Date.parse(e.end!.dateTime!), e.summary!)).sort()
      expect(there, `seed ${seed}: ${did.join(', ')}`).toEqual(here)
      google.calls.length = 0
      await minutes(4)
      expect(google.calls.filter((k) => k !== 'GET events'), `seed ${seed}`).toEqual([])
      await c.plan.turnOff(false)
    }
  })
})
