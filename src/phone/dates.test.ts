import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '../core/index'
import type { PhoneEngine } from './engine'

// The page's side of the iPhone's calendars, with a stand-in for the plugin: it needs a phone, and its question a person.
const iOS = vi.hoisted(() => ({ access: 'notDetermined', runs: [] as string[], file: null as unknown, birthdays: Promise.resolve(true), started: true }))
vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(async () => ({})) } }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isPluginAvailable: () => iOS.started },
  registerPlugin: () => {
    const said = (more: object = {}) => ({ status: iOS.access, ...(iOS.access === 'authorized' ? more : {}) })
    return {
      status: async () => said(),
      ask: async () => (iOS.runs.push('ask'), (iOS.access = 'authorized'), said()),
      calendars: async () => (iOS.runs.push('calendars'), said({ calendars: [{ id: 'h', title: 'Home', account: 'iCloud', kind: 'caldav', writable: true }] })),
      read: async (o: { from: number; ids: string[] }) => (iOS.runs.push(`read ${o.ids}`), said({ events: [{ cal: 'h', uid: 'e', title: 'Dentist', start: Date.now() + 3_600_000, end: Date.now() + 7_200_000 }] })),
      reminders: async () => (iOS.runs.push('reminders'), said({ reminders: [{ id: 'r', list: 'Home', title: 'Water the ferns' }] })),
      openSettings: async () => ({}),
      addListener: async () => ({ remove: async () => {} }),
    }
  },
}))
vi.mock('./birthdays', () => ({ contactsAnswered: () => iOS.birthdays }))
vi.mock('./platform', () => ({ deviceName: "Dana's iPhone", readJson: async () => iOS.file, writeJson: async (_: string, v: unknown) => void (iOS.file = v) }))

function engine() {
  let state: MayorlyState = emptyState()
  let n = 0
  const did: Action['type'][] = []
  return {
    get state() { return state }, deviceId: 'phone-1', scratch: false, on: () => () => {}, did,
    dispatch(a: Action) {
      did.push(a.type)
      state = reduce(state, a, { now: Date.now(), newId: () => `n${++n}`, random: () => 0.5, device: 'phone-1' }).state
    },
    act() { throw new Error('a reading is nobody at the desk') },
  }
}
const start = async () => {
  const e = engine()
  const dates = await import('./dates')
  await dates.startDates(e as unknown as PhoneEngine)
  return { e, dates }
}
const settled = () => new Promise((done) => setTimeout(done, 10))

describe('the calendars an iPhone has itself', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubGlobal('document', { visibilityState: 'visible' })
    Object.assign(iOS, { access: 'notDetermined', runs: [], file: null, birthdays: Promise.resolve(true), started: true })
  })

  it('are asked for as the Calendar tab opens, after Contacts, and read into the account as an outside calendar', async () => {
    let answered = (_: boolean) => {}
    iOS.birthdays = new Promise((done) => (answered = done))
    const { e, dates } = await start()
    const gone = dates.calendarShown()
    await settled()
    expect(iOS.runs).toEqual([])
    answered(true)
    await settled()
    expect(iOS.runs).toEqual(['ask', 'calendars', 'read h'])
    expect(e.state.calendar.feeds.map((f) => [f.label, f.own, f.by?.['phone-1']?.from])).toEqual([['Home', true, "Dana's iPhone"]])
    expect(e.state.calendar.external.map((x) => x.title)).toEqual(['Dentist'])
    expect(iOS.file).toMatchObject({ on: true, held: ['h'] })
    // The account's name is this phone's business alone.
    expect(JSON.stringify(e.state)).not.toContain('iCloud')
    gone()
  })

  it('are not asked for once the calendar has gone from the screen, nor in a browser or an app without the plugin', async () => {
    let answered = (_: boolean) => {}
    iOS.birthdays = new Promise((done) => (answered = done))
    const { dates } = await start()
    dates.calendarShown()()
    answered(true)
    await settled()
    expect(iOS.runs).toEqual([])
    vi.resetModules()
    iOS.started = false
    const without = await start()
    without.dates.calendarShown()
    await settled()
    expect([iOS.runs, without.dates.hasReminders()]).toEqual([[], false])
  })

  it('Reminders come as a file for the import, and a refusal as no file', async () => {
    const { dates } = await start()
    iOS.access = 'authorized'
    const r = await dates.appleReminders()
    expect([r.file?.name, JSON.parse(r.file!.text).reminders]).toEqual(['Apple Reminders', [{ id: 'r', list: 'Home', title: 'Water the ferns' }]])
    iOS.access = 'denied'
    expect(await dates.appleReminders()).toEqual({ access: 'denied', file: null, error: null })
  })

  it('the plugin does what the page asks of it, and writes nothing to a calendar', () => {
    const swift = readFileSync(join(import.meta.dirname, '../../mobile/ios/App/App/DatesPlugin.swift'), 'utf8')
    for (const name of ['status', 'ask', 'calendars', 'read', 'reminders', 'openSettings']) expect(swift, name).toMatch(new RegExp(`CAPPluginMethod\\((name: )?"${name}"`))
    expect(swift).toContain('"changed"')
    for (const writes of ['.save(', '.remove(', 'commit(', 'saveCalendar', 'removeCalendar', 'WriteOnly()']) expect(swift, writes).not.toContain(writes)
  })
})
