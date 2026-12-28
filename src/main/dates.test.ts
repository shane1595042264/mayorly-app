import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyState, reduce, type Action } from '../core/index'
import { NO_DATES } from '../shared/datesread'

vi.mock('electron', () => ({ powerMonitor: { on: () => {} }, systemPreferences: {} }))
const { FIRST_MS, datesBin, macDates, runDates } = await import('./dates')
const { birthdayReader } = await import('./birthdays')

const DAY = 86_400_000
const made: { stop(): void }[] = []
beforeEach(() => void vi.useRealTimers())
afterEach(() => {
  for (const r of made.splice(0)) r.stop()
})

/** A Mac whose reader answers as told, and all it was asked. */
function mac(access = 'authorized', answer = 'authorized') {
  const dataDir = mkdtempSync(join(tmpdir(), 'mayorly-dates-'))
  let state = emptyState()
  let n = 0
  const m = { runs: [] as string[][], asking: 0, away: false, access, reminders: [{ id: 'a', list: 'Home', title: 'Dishes' }] as object[], get state() { return state }, dataDir }
  const start = Date.now() + DAY
  const dates = macDates({
    bin: '', dataDir, name: "Dana's Mac", newId: () => `n${++n}`, there: () => true, known: () => ({}), show: () => {}, log: () => {},
    engine: { get state() { return state }, deviceId: 'mac', dispatch: (a: Action) => void (state = reduce(state, a, { now: Date.now(), newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state) },
    asking: async (fn) => (m.asking++, fn()),
    pace: { away: () => m.away, poll: (fn, every) => { fn(); const t = setInterval(() => every() !== null && fn(), 15 * 60_000); return () => clearInterval(t) } },
    run: async (args) => {
      m.runs.push(args)
      if ((args[0] === 'ask' || args[0] === 'reminders') && m.access === 'notDetermined') m.access = answer
      const more = args[0] === 'calendars' ? { calendars: [{ id: 'h', title: 'Home', writable: true, kind: 'caldav' }] } : args[0] === 'read' ? { events: [{ cal: 'h', uid: 'e', title: 'Dentist', start, end: start + 3_600_000 }] } : args[0] === 'reminders' ? { reminders: m.reminders } : {}
      return { status: m.access, ...(m.access === 'authorized' ? more : {}) }
    },
  })
  made.push(dates)
  return { m, dates }
}

describe("a Mac's own calendars", () => {
  it('are read a while after the launch and then by the clock, never while nobody can be there, and nothing asks', async () => {
    vi.useFakeTimers()
    const { m } = mac()
    await vi.advanceTimersByTimeAsync(FIRST_MS - 1000)
    expect(m.runs.filter((r) => r[0] !== 'status')).toEqual([])
    await vi.advanceTimersByTimeAsync(2000)
    expect(m.runs.map((r) => r[0])).toEqual(['status', 'calendars', 'read'])
    expect(m.runs[2].slice(3)).toEqual(['h'])
    expect(m.state.calendar.external.map((x) => x.title)).toEqual(['Dentist'])
    m.away = true
    await vi.advanceTimersByTimeAsync(3_600_000)
    expect(m.runs).toHaveLength(3)
    expect(m.asking).toBe(0)
  })

  it('what was ticked is in a file beside the save, and is there after a restart', async () => {
    const { m, dates } = mac()
    await dates.tick('h', false)
    expect(JSON.parse(readFileSync(join(m.dataDir, 'dates.json'), 'utf8'))).toMatchObject({ on: true, ticks: { h: false } })
    expect(m.state.calendar.feeds).toEqual([])
  })

  it("come after birthdays' own question, never beside it", async () => {
    const order: string[] = []
    const { m, dates } = mac('notDetermined')
    let contacts = 'notDetermined'
    const birthdays = birthdayReader({
      bin: '/nonexistent', dataDir: m.dataDir, on: () => true, listed: () => false, keep: () => {}, log: () => {},
      asking: async (fn) => {
        order.push('contacts asked')
        const r = await fn()
        order.push(`contacts answered, calendars asked ${m.asking} times`)
        return r
      },
      run: async (mode) => {
        if (mode === 'ask') {
          await new Promise((done) => setTimeout(done, 10))
          contacts = 'denied'
        }
        return { access: contacts as 'denied' }
      },
    })
    made.push(birthdays)
    await dates.shown(birthdays.shown())
    expect(order).toEqual(['contacts asked', 'contacts answered, calendars asked 0 times'])
    expect(m.asking).toBe(1)
    expect(m.state.calendar.external.map((x) => x.title)).toEqual(['Dentist'])
  })

  it("wait for the next time while birthdays' question has no answer", async () => {
    const { m, dates } = mac('notDetermined')
    const birthdays = birthdayReader({ bin: '/nonexistent', dataDir: m.dataDir, on: () => true, listed: () => false, keep: () => {}, log: () => {}, asking: (fn) => fn(), run: async (mode) => (mode === 'ask' ? null : { access: 'notDetermined' }) })
    made.push(birthdays)
    await dates.shown(birthdays.shown())
    expect(m.asking).toBe(0)
    // Birthdays do not ask a second time by themselves, so nothing is in the way of this one then.
    await dates.shown(birthdays.shown())
    expect(m.asking).toBe(1)
  })

  it('and its reminders are read when they are asked for, and handed on as a file', async () => {
    const { m, dates } = mac('notDetermined')
    const r = await dates.reminders()
    expect([m.asking, r.access, r.error, JSON.parse(r.file!.text).reminders]).toEqual([1, 'authorized', null, m.reminders])
    m.reminders = []
    expect(await dates.reminders()).toEqual({ access: 'authorized', file: null, error: null })
    m.access = 'denied'
    expect(await dates.reminders()).toEqual({ access: 'denied', file: null, error: null })
    // Bringing tasks in reads no calendar.
    expect(m.runs.some((a) => a[0] === 'read')).toBe(false)
  })

  it('there is nothing of it without a reader: Windows, the App Store, npm run dev', async () => {
    const none = macDates({ bin: '', dataDir: '/nowhere' } as unknown as Parameters<typeof macDates>[0])
    expect(await none.status()).toEqual(NO_DATES)
    expect(await none.reminders()).toEqual({ access: 'unknown', file: null, error: null })
    await none.shown(Promise.resolve(true))
    none.stop()
  })
})

describe('the reader', () => {
  it.skipIf(process.platform === 'win32')('is run once and says one line', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mayorly-dates-'))
    const bin = join(dir, 'dates')
    writeFileSync(bin, '#!/bin/sh\necho "a word before"\nprintf \'{"status":"authorized","asked":"%s"}\\n\' "$*"\n')
    chmodSync(bin, 0o755)
    expect(await runDates(bin, ['read', '1', '2', 'x y'], 5000)).toEqual({ status: 'authorized', asked: 'read 1 2 x y' })
    writeFileSync(bin, '#!/bin/sh\nexit 3\n')
    await expect(runDates(bin, ['status'], 5000)).rejects.toThrow('it ended early (3)')
    await expect(runDates(join(dir, 'none'), ['status'], 5000)).rejects.toThrow('it ended early')
  })

  // The one built by scripts/mac-watch.mjs. `status` never asks and reads nothing.
  const bin = join(process.cwd(), 'build', 'mac', 'dates')
  it.skipIf(process.platform !== 'darwin' || !existsSync(bin))("says how macOS stands, and nothing of anybody's", async () => {
    const said = await runDates(bin, ['status'], 20_000)
    expect(Object.keys(said as object)).toEqual(['status'])
  })

  it('writes nothing: there is no call in it that could, nor in the iPhone\'s', () => {
    for (const file of ['src/main/dates.swift', 'mobile/ios/App/App/DatesPlugin.swift']) {
      const code = readFileSync(join(process.cwd(), file), 'utf8').replace(/\/\/.*$/gm, '')
      expect(code).not.toMatch(/\.save\(|\.remove\(|\.commit\(|saveCalendar|removeCalendar|EKEvent\(|EKReminder\(|EKCalendar\(/)
      // Nor does it look at the notes or the place of an event, or at who else comes.
      const events = code.slice(code.indexOf('func events('), code.indexOf('/// A day, and') > 0 ? code.indexOf('/// A day, and') : code.indexOf('func when('))
      expect(events).not.toMatch(/\.notes|\.location|structuredLocation|organizer|emailAddress|\.url\b/)
    }
  })

  it('is in the app, but for the one in the App Store', () => {
    expect(datesBin('/A.app/Contents/Resources')).toBe(join('/A.app/Contents/Resources', 'dates'))
    const pack = readFileSync(join(process.cwd(), 'scripts', 'after-pack.cjs'), 'utf8')
    expect(pack).toMatch(/HELPERS = \[[^\]]*'dates'/)
    expect(readFileSync(join(process.cwd(), 'scripts', 'mac-watch.mjs'), 'utf8')).toContain("'dates.swift'")
    const plist = (name: string) => readFileSync(join(process.cwd(), 'build', name), 'utf8')
    expect(plist('entitlements.mac.plist')).toContain('com.apple.security.personal-information.calendars')
    for (const name of ['entitlements.mas.plist', 'entitlements.mas.inherit.plist']) expect(plist(name)).not.toContain('calendars')
  })
})
