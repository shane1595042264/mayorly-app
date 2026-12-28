import { describe, expect, it } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '../../core/index'
import { planOf, read, takenBack, whatItWas } from './index'
import { readReminders, remindersWord } from './reminders'

const TZ = 'America/Chicago'
const HERE = { today: '2026-12-28', tz: TZ }
/** Monday the 28th, nine in the morning in Chicago. */
const NOW = Date.UTC(2026, 11, 28, 15)
const at = (day: number, h: number, m = 0) => Date.UTC(2026, 11, day, h + 6, m)

const said = (...reminders: object[]) => JSON.stringify({ status: 'authorized', reminders })
const rows = (...reminders: object[]) => readReminders(said(...reminders), HERE)!.rows
const row = (r: object) => rows({ id: 'a', list: 'Home', title: 'Water the ferns', priority: 0, ...r })[0]

let n = 0
const run = (s: MayorlyState, as: Action[], now = NOW) => as.reduce((x, a) => reduce(x, a, { now, newId: () => `n${++n}`, random: () => 0.5, device: 'here' }).state, s)
const fresh = () => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  return s
}

describe("Apple Reminders, as the Mac's and the iPhone's reader say them", () => {
  it('knows its own line and no other', () => {
    expect(read(said({ id: 'a', list: 'Home', title: 'Dishes' }), 'Apple Reminders', HERE)).toMatchObject({ kind: 'reminders', rows: [{ title: 'Dishes', group: 'Home', key: 'a' }] })
    expect(read(`{"reminders":[],"status":"authorized"}`, 'Apple Reminders', HERE).problem).toBe('There is nothing open in Reminders.')
    expect(readReminders('{"reminders":[{"title":"x"}]}', HERE)).toBeNull()
    expect(readReminders('[{"title":"x"}]', HERE)).toBeNull()
    expect(readReminders('{"status":"authorized","reminders":[', HERE)).toBeNull()
    expect(whatItWas(read(said({ id: 'a', list: 'Home', title: 'Dishes' }, { id: 'b', list: 'Garden', title: 'Ferns' }), '', HERE))).toBe('Apple Reminders, 2 tasks in 2 lists')
  })

  it('takes the title, the notes, the link and the list, and says what has no name', () => {
    expect(row({ notes: ' two cups ', url: 'https://example.com/ferns' })).toMatchObject({ title: 'Water the ferns', notes: 'two cups', link: 'https://example.com/ferns', group: 'Home', section: null, done: false })
    const got = readReminders(said({ id: 'a', list: 'Home', title: '  ', notes: 'only notes' }), HERE)!
    expect([got.rows, got.unread]).toEqual([[], [{ line: 0, text: 'only notes', why: 'It has no name' }]])
  })

  it('reads the day it is due, its time, and the zone where it has one', () => {
    expect(row({ due: { day: '2026-12-30' } }).due).toEqual({ day: '2026-12-30', min: null, zone: null })
    expect(row({ due: { day: '2026-12-30', min: 540 } }).due).toEqual({ day: '2026-12-30', min: 540, zone: null })
    expect(row({ due: { day: '2026-12-30', min: 540, zone: 'Europe/Berlin' } }).due).toEqual({ day: '2026-12-30', min: 540, zone: 'Europe/Berlin' })
    expect(row({ due: { day: '2026-12-30', min: 540, zone: 'Nowhere/None' } }).due!.zone).toBeNull()
    expect(row({ due: { day: '2026-13-41' } }).due).toBeNull()
    // Reminders gives most of them a start on the very day they are due.
    expect(row({ due: { day: '2026-12-30' }, start: { day: '2026-12-30' } }).notBefore).toBeNull()
    expect(row({ due: { day: '2026-12-30' }, start: { day: '2026-12-29' } }).notBefore?.day).toBe('2026-12-29')
  })

  it('only the highest priority is up next; the others are told in the notes', () => {
    expect([0, 1, 4, 5, 6, 9].map((priority) => row({ priority }).priority)).toEqual([null, 'high', 'high', 'medium', 'low', 'low'])
  })

  it('rings when it rang there: the first alarm still to come, by the clock or so long before it is due', () => {
    expect(row({ alarms: [{ at: at(30, 17) }] }).remindAt).toEqual({ day: '2026-12-30', min: 1020, zone: TZ })
    expect(row({ alarms: [{ at: at(27, 8) }, { at: at(31, 8) }, { at: at(29, 8) }] }).remindAt?.day).toBe('2026-12-29')
    expect(row({ due: { day: '2026-12-30', min: 30, zone: 'Europe/Berlin' }, alarms: [{ offset: -3600 }] }).remindAt).toEqual({ day: '2026-12-29', min: 1410, zone: 'Europe/Berlin' })
    expect(row({ due: { day: '2026-12-30' }, alarms: [{ offset: -3600 }] }).remindAt).toBeUndefined()
  })

  it('rings at a place where it did there', () => {
    expect(row({ alarms: [{ place: { name: 'Home', lat: 41.900001, lng: -87.6, radius: 0, on: 'leave' } }] }).place).toEqual({ name: 'Home', lat: 41.9, lng: -87.6, radius: 100, on: 'leave' })
    expect(row({ alarms: [{ place: { name: '', lat: 41.9, lng: -87.6, radius: 150, on: 'arrive' } }] }).place?.name).toBe('a place on the map')
    expect(row({ alarms: [{ place: { name: 'Nowhere', lat: 900, lng: 0 } }] }).place).toBeNull()
  })

  it('comes back as often as it did, and says in words what no task here can', () => {
    const due = { day: '2026-12-30' }
    const of = (...rules: string[]) => row({ due, rules }).repeat
    expect(of('FREQ=DAILY;INTERVAL=1')).toMatchObject({ as: { every: 'day', n: 1 } })
    expect(of('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH')?.as).toMatchObject({ every: 'week', n: 2, days: [1, 4] })
    expect(of('FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=-1')?.as).toMatchObject({ every: 'month', n: 1, day: 31 })
    expect(of('FREQ=YEARLY;INTERVAL=1')?.as).toMatchObject({ every: 'month', n: 12, day: 30 })
    expect(of('FREQ=MONTHLY;INTERVAL=1;BYDAY=2TU')).toEqual({ words: 'every month on the second Tuesday', as: null })
    expect(of('FREQ=DAILY;INTERVAL=1;UNTIL=20270105')).toEqual({ words: 'every day until 2027-01-05', as: null })
    expect(of('FREQ=YEARLY;INTERVAL=1;BYMONTH=3,9')?.as).toBeNull()
    expect(of('FREQ=YEARLY;INTERVAL=1;BYYEARDAY=100')?.as).toBeNull()
    expect(of('FREQ=DAILY;INTERVAL=1', 'FREQ=WEEKLY;INTERVAL=1')).toEqual({ words: 'on days of its own', as: null })
    expect(row({ due }).repeat).toBeNull()
  })
})

describe('brought in', () => {
  const text = said(
    { id: 'a', list: 'Garden', title: 'Water the ferns', priority: 1, due: { day: '2026-12-28', min: 480 }, alarms: [{ at: at(28, 8) }], rules: ['FREQ=DAILY;INTERVAL=1'] },
    { id: 'b', list: 'Garden', title: 'Buy soil', priority: 9, due: { day: '2026-12-30', min: 1020 }, alarms: [{ at: at(30, 17) }], notes: 'the dark one', url: 'https://example.com/soil', created: NOW - 9e8 },
    { id: 'c', list: 'Reminders', title: 'Bring the keys', priority: 0, alarms: [{ place: { name: 'Home', lat: 41.9, lng: -87.6, radius: 200, on: 'leave' } }] },
    { id: 'd', list: 'Reminders', title: 'Call the dentist', priority: 0, alarms: [{ at: at(27, 9) }] },
  )
  const got = read(text, 'Apple Reminders', HERE)

  it('lists are ledgers, the first list is the tray, and each rings as it did', () => {
    const p = planOf(fresh(), got, {}, NOW)
    const s = run(fresh(), p.actions as Action[])
    expect(s.ledgers.map((l) => l.name)).toEqual(['Garden'])
    const by = Object.fromEntries(s.entries.map((e) => [e.title, e]))
    expect(by['Buy soil']).toMatchObject({ ledgerId: s.ledgers[0].id, due: at(30, 17), remindAt: at(30, 17), createdAt: NOW - 9e8, notes: 'the dark one\n\nhttps://example.com/soil\nPriority: low' })
    expect(by['Water the ferns']).toMatchObject({ rush: true, repeat: { every: 'day', n: 1 }, remindAt: at(28, 8) })
    expect(by['Bring the keys']).toMatchObject({ ledgerId: null, place: { name: 'Home', on: 'leave', radius: 200 } })
    // It rang yesterday; that is over.
    expect(by['Call the dentist'].remindAt).toBeUndefined()
    // The daily one rings at eight tomorrow too, and not half an hour before it is due as others do.
    const next = run(s, [{ type: 'entry/complete', id: by['Water the ferns'].id }]).entries.find((e) => e.title === 'Water the ferns' && e.doneAt === null)
    expect(next?.remindAt).toBe(at(29, 8))
  })

  it('a second time, or from the other device, it adds nothing, and Undo takes all of it back', () => {
    const p = planOf(fresh(), got, {}, NOW)
    const s = run(fresh(), p.actions as Action[])
    const again = planOf(s, read(text, 'Apple Reminders', HERE), {}, NOW + 1000)
    expect([again.actions, again.out.before]).toEqual([[], 4])
    const back = run(s, takenBack(p, s))
    expect([back.entries.length, back.ledgers.length]).toEqual([0, 0])
  })

  it('one that rings or has a place stays a task when what repeats is to be a chore', () => {
    const p = planOf(fresh(), read(said({ id: 'a', list: 'Home', title: 'Bins', due: { day: '2026-12-29' }, rules: ['FREQ=WEEKLY;INTERVAL=1;BYDAY=TU'] }, { id: 'b', list: 'Home', title: 'Pills', due: { day: '2026-12-29', min: 480 }, alarms: [{ at: at(29, 8) }], rules: ['FREQ=DAILY;INTERVAL=1'] }), '', HERE), { repeats: 'back' }, NOW)
    expect(p.rows.map((x) => x.as)).toEqual(['chore', 'task'])
  })
})

it('says why there is nothing to look at', () => {
  const file = { name: 'Apple Reminders', text: '{}' }
  expect(remindersWord({ access: 'authorized', file, error: null }, 'Mac')).toBeNull()
  expect(remindersWord({ access: 'authorized', file: null, error: null }, 'iPhone')).toBe('There is nothing open in Reminders.')
  expect(remindersWord({ access: 'denied', file: null, error: null }, 'Mac')).toContain('System Settings')
  expect(remindersWord({ access: 'denied', file: null, error: null }, 'iPhone')).toContain('iOS does not let')
  expect(remindersWord({ access: 'notDetermined', file: null, error: null }, 'Mac')).toContain('no answer')
})
