import { describe, expect, it } from 'vitest'
import { emptyState, readersOf, reduce, type MayorlyState } from '../core/index'
import type { DatesAccess } from './dates'
import { datesReader, SHOWN_FRESH_MS, soonFor } from './datesread'

const DAY = 86_400_000
const HOUR = 3_600_000
const NOW = Date.UTC(2026, 11, 28, 15)

/** A device whose calendars are as told, what its reader was asked, and its account. */
function device(opts: { access?: DatesAccess; answer?: DatesAccess; kept?: unknown } = {}) {
  let now = NOW
  let state: MayorlyState = emptyState()
  let made = 0
  const runs: string[] = []
  const d = {
    access: opts.access ?? ('authorized' as DatesAccess), there: true, error: '', kept: opts.kept ?? null as unknown, runs, asking: 0,
    cals: [{ id: 'h', title: 'Home', account: 'iCloud', kind: 'caldav', writable: true }, { id: 'k', title: 'Choir', account: 'iCloud', kind: 'caldav', writable: false }],
    events: [{ cal: 'h', uid: 'e1', title: 'Dentist', start: NOW + DAY, end: NOW + DAY + HOUR }, { cal: 'k', uid: 'e2', title: 'Rehearsal', start: NOW + DAY, end: NOW + DAY + HOUR }],
    wait(ms: number) { now += ms },
    get state() { return state },
    titles: () => state.calendar.external.map((x) => x.title).sort(),
    reader: null as unknown as ReturnType<typeof datesReader>,
  }
  const answer = (more: object) => ({ status: d.access, ...(d.access === 'authorized' ? (d.error ? { error: d.error } : more) : {}) })
  d.reader = datesReader({
    reader: {
      status: async () => (runs.push('status'), { status: d.access }),
      ask: async () => (runs.push('ask'), (d.access = opts.answer ?? 'authorized'), { status: d.access }),
      calendars: async () => (runs.push('calendars'), answer({ calendars: d.cals })),
      read: async (_from, _to, ids) => (runs.push(`read ${ids.join(' ')}`), answer({ events: d.events.filter((e) => ids.includes(e.cal)) })),
    },
    engine: { get state() { return state }, deviceId: 'mac', dispatch: (a) => void (state = reduce(state, a, { now, newId: () => `n${++made}`, random: () => 0.5, device: 'mac' }).state) },
    name: "Dana's Mac", load: async () => d.kept, save: async (k) => void (d.kept = k), there: () => d.there,
    asking: (fn) => (d.asking++, fn()), newId: () => `f${++made}`, log: () => {}, now: () => now,
  })
  return d
}
const yes = Promise.resolve(true)

describe('when the calendars of a device are read', () => {
  it('asks the first time the Calendar tab opens, reads what they write in themselves, and never asks again', async () => {
    const d = device({ access: 'notDetermined' })
    await d.reader.refresh('at launch')
    expect([d.runs.includes('ask'), d.titles()]).toEqual([false, []])
    await d.reader.shown(yes)
    expect([d.asking, d.titles()]).toEqual([1, ['Dentist']])
    expect(d.kept).toMatchObject({ on: true, askedAt: NOW, held: ['h'] })
    await d.reader.shown(yes)
    expect(d.asking).toBe(1)
    const view = await d.reader.status()
    expect(view).toMatchObject({ reads: true, on: true, access: 'authorized', asked: true, asking: false, full: false })
    expect(view.cals.map((c) => [c.name, c.on, c.events, c.feedId !== null, c.twice, c.also])).toEqual([['Home', true, 1, true, false, []], ['Choir', false, 0, false, false, []]])
  })

  it("waits for birthdays' question, and leaves its own for the next time when that was not answered or the calendar was closed", async () => {
    const d = device({ access: 'notDetermined' })
    let over = (_: boolean) => {}
    const opened = d.reader.shown(new Promise((done) => (over = done)))
    await new Promise((done) => setTimeout(done, 5))
    expect(d.asking).toBe(0)
    over(false)
    await opened
    d.there = false
    await d.reader.shown(yes)
    expect(d.asking).toBe(0)
    d.there = true
    await d.reader.shown(yes)
    expect(d.asking).toBe(1)
  })

  it('refused, it takes nothing in and does not ask by itself; Allow asks only where the system has no answer', async () => {
    const d = device({ access: 'notDetermined', answer: 'denied' })
    await d.reader.shown(yes)
    await d.reader.shown(yes)
    expect([d.asking, d.titles(), (await d.reader.ask('Allow')).access]).toEqual([1, [], 'denied'])
    expect(d.asking).toBe(1)
    // Turned on in the system's settings since.
    d.access = 'authorized'
    await d.reader.status()
    expect(d.titles()).toEqual(['Dentist'])
  })

  it('takes back what it gave once it may read no more, and has it again as it was', async () => {
    const d = device()
    await d.reader.refresh('at launch')
    await d.reader.tick('k', true)
    expect(d.titles()).toEqual(['Dentist', 'Rehearsal'])
    for (const access of ['denied', 'writeOnly'] as const) {
      d.access = access
      await d.reader.refresh('later')
      expect(d.state.calendar.feeds).toEqual([])
    }
    d.access = 'authorized'
    await d.reader.refresh('later')
    expect(d.titles()).toEqual(['Dentist', 'Rehearsal'])
  })

  it('a reading that fails changes nothing', async () => {
    const d = device()
    await d.reader.refresh('at launch')
    d.error = 'no database'
    await d.reader.refresh('later')
    expect([d.titles(), (await d.reader.status()).error]).toEqual([['Dentist'], 'no database'])
  })

  it('is turned off and on, and ticks are kept', async () => {
    const d = device()
    await d.reader.tick('h', false)
    expect(d.titles()).toEqual([])
    await d.reader.tick('h', true)
    expect(d.titles()).toEqual(['Dentist'])
    expect(await d.reader.turn(false)).toMatchObject({ on: false, cals: [] })
    expect(d.state.calendar).toMatchObject({ feeds: [], external: [] })
    d.runs.length = 0
    await d.reader.shown(yes)
    await d.reader.refresh('later')
    expect(d.runs).toEqual([])
    expect(await d.reader.turn(true)).toMatchObject({ on: true })
    expect(readersOf(d.state.calendar.feeds[0])).toMatchObject([['mac', { from: "Dana's Mac", cals: ['h'] }]])
  })

  it('reads again as the tab opens only once the last look is a while ago', async () => {
    const d = device()
    await d.reader.shown(yes)
    d.runs.length = 0
    await d.reader.shown(yes)
    expect(d.runs).toEqual([])
    d.wait(SHOWN_FRESH_MS + 1)
    await d.reader.shown(yes)
    expect(d.runs).toEqual(['calendars', 'read h'])
  })

  it('is read again soon when a calendar came or went by another way, and at once for titles to show again', async () => {
    const d = device()
    await d.reader.refresh('at launch')
    const was = d.state.calendar.feeds
    const off = was.map((f) => ({ ...f, titles: false }))
    expect([soonFor(was, was), soonFor(was, off), soonFor(was, was.map((f) => ({ ...f, lastFetchedAt: 1 })))]).toEqual([null, null, null])
    expect([soonFor([], was), soonFor(was, []), soonFor(off, was)]).toEqual([20_000, 20_000, 1_000])
  })

  it('what a person did goes before what was to be read in a while', async () => {
    const d = device()
    d.reader.soon('the outside calendars changed', 60_000)
    d.reader.soon('titles are on again', 5)
    d.reader.soon('later still', 60_000)
    await new Promise((done) => setTimeout(done, 30))
    expect(d.titles()).toEqual(['Dentist'])
    d.reader.stop()
  })
})
