import { baseOf } from './merge'
import { describe, expect, it } from 'vitest'
import { blockedFrom, blockedNow, roomBeside } from './blocked'
import type { Action } from './reducer'
import { reduce } from './reducer'
import { DEFAULT_SETTINGS, migrate, sampleState } from './seed'
import type { CalendarSettings, HoursWindow, MayorlyState, WorkSchedule } from './model'

const h = (from: number, to: number): HoursWindow => ({ start: from * 60, end: to * 60 })
const days = (weekday: HoursWindow[], weekend: HoursWindow[] = []) => [weekend, weekday, weekday, weekday, weekday, weekday, weekend]
const NOW = Date.UTC(2026, 11, 31, 16)
let n = 0
const ctx = { now: NOW, newId: () => `x${++n}`, random: () => 0.5, device: 'mac' }
const base = () => {
  const s = sampleState(NOW, ctx.newId)
  s.settings.calendar = { ...s.settings.calendar, tz: 'America/Chicago' }
  return s
}
const run = (s: MayorlyState, ...actions: Action[]) => actions.reduce((x, a) => reduce(x, a, ctx).state, s)
const set = (s: MayorlyState, patch: Partial<Omit<CalendarSettings, 'work'>> & { work?: Partial<WorkSchedule> }) => {
  const c = s.settings.calendar
  return run(s, { type: 'settings/update', patch: { calendar: { ...c, ...patch, work: { ...c.work, ...patch.work } } } })
}

describe('blocked hours', () => {
  it('leave a day its room: hours that lie wholly in them go on into the evening', () => {
    expect(roomBeside([h(9, 17)], [h(9, 18)])).toEqual([h(9, 22)])
    // An hour is left at the end, and the rest of the day stands as it was set.
    expect(roomBeside([h(9, 17)], [h(8, 16)])).toEqual([h(9, 17)])
    expect(roomBeside([h(8, 12), h(13, 17)], [h(8, 17)])).toEqual([h(8, 12), h(13, 22)])
    expect(roomBeside([h(9, 17)], [h(9, 12), h(12, 21)])).toEqual([h(9, 23)])
    // A day off stays one, hours that reach further already too, and with nothing blocked there is nothing to do.
    expect(roomBeside([], [h(9, 18)])).toEqual([])
    expect(roomBeside([h(9, 23)], [h(0, 24)])).toEqual([h(9, 23)])
    expect(roomBeside([h(9, 17)], [])).toEqual([h(9, 17)])
  })

  it('make that room as they are set, on the days they are new on, and never where hours are set along with them', () => {
    const s = set(base(), { hours: days([h(9, 17)], [h(10, 14)]), work: { hours: days([]) } })
    const job = set(s, { work: { hours: days([h(9, 18)]) } })
    expect(job.settings.calendar.hours).toEqual(days([h(9, 22)], [h(10, 14)]))
    expect(job.settings.calendar.work.tasks).toBe('around')
    // Set shorter by hand after that, they stay so whatever else changes.
    const early = set(job, { hours: days([h(9, 17)], [h(10, 14)]) })
    expect(set(early, { sessionMin: 45 }).settings.calendar.hours).toEqual(days([h(9, 17)], [h(10, 14)]))
    expect(set(early, { work: { tasks: 'off' } }).settings.calendar.hours[1]).toEqual([h(9, 17)])
    // A Friday that ends later: only that day is looked at.
    const friday = days([h(9, 18)]).map((d, i) => (i === 5 ? [h(9, 20)] : d))
    expect(set(early, { work: { hours: friday } }).settings.calendar.hours.map((d) => d[0]?.end)).toEqual([14, 17, 17, 17, 17, 22, 14].map((x) => x * 60))
    expect(set(s, { hours: days([h(18, 21)]), work: { hours: days([h(9, 18)]) } }).settings.calendar.hours).toEqual(days([h(18, 21)]))
    const c = s.settings.calendar
    expect(blockedNow(c, c)).toBe(c)
  })

  it('are what the hours of a job become in an account from before, with room beside them; an answer given stays', () => {
    const old = JSON.parse(JSON.stringify(set(base(), { hours: days([h(9, 17)], [h(9, 17)]) }))) as MayorlyState
    old.settings.calendar.work = { hours: days([h(9, 18)]), ledgerIds: [old.ledgers[0].id], usHolidays: true } as unknown as WorkSchedule
    const now = migrate(old)!.settings.calendar
    expect(now.work).toEqual({ hours: days([h(9, 18)]), tasks: 'around', ledgerIds: [old.ledgers[0].id], usHolidays: true })
    expect(now.hours).toEqual(days([h(9, 22)], [h(9, 17)]))
    // Once is enough: what was set since is not made longer at each start.
    expect(blockedFrom({ ...now, hours: days([h(9, 17)]) }).hours).toEqual(days([h(9, 17)]))
    expect(migrate({ ...old, settings: { ...old.settings, calendar: { ...old.settings.calendar, work: { ...now.work, tasks: 'inside' } } } })!.settings.calendar).toMatchObject({ hours: days([h(9, 17)], [h(9, 17)]), work: { tasks: 'inside' } })
    expect(migrate({ ...old, settings: { ...old.settings, calendar: undefined } })!.settings.calendar.work).toEqual(DEFAULT_SETTINGS.calendar.work)
  })

  it('stay as they are kept here when an app that does not know of the choice sends the account back', () => {
    const here = set(base(), { hours: days([h(9, 17)]), work: { hours: days([h(9, 18)]), tasks: 'inside' } })
    const sent = JSON.parse(JSON.stringify(set(here, { hours: days([h(9, 16)]), sessionMin: 45 }))) as MayorlyState
    delete (sent.settings.calendar.work as Partial<WorkSchedule>).tasks
    for (const type of ['sync/replace', 'sync/merge'] as const) {
      const { calendar } = run(here, { type, state: sent } as Action).settings
      expect(calendar.work.tasks, type).toBe('inside')
      expect(calendar, type).toMatchObject(type === 'sync/replace' ? { sessionMin: 45, hours: days([h(9, 16)]) } : { hours: calendar.hours })
    }
  })

  it('takes a choice it knows and no other', () => {
    expect(set(base(), { work: { tasks: 'off' } }).settings.calendar.work.tasks).toBe('off')
    expect(set(base(), { work: { tasks: 'never' as never } }).settings.calendar.work.tasks).toBe('around')
  })
})


describe('taking blocked hours off again', () => {
  const original = () => set(base(), { hours: days([h(8, 12), h(13, 17)], [h(10, 14)]), work: { hours: days([]) } })
  const block = (s: MayorlyState) => set(s, { work: { hours: days([h(8, 18)]) } })
  const clear = (s: MayorlyState) => set(s, { work: { hours: days([]) } })

  it('restores each original day after a save and after changing the blocked hours twice', () => {
    const s = original()
    const job = block(s)
    expect(job.settings.calendar.hours[1]).toEqual([h(8, 12), h(13, 22)])
    const late = set(job, { work: { hours: days([h(8, 21)]) } })
    expect(clear(migrate(JSON.parse(JSON.stringify(late)))!).settings.calendar.hours).toEqual(s.settings.calendar.hours)
  })

  it('restores only days nobody edited, including hours changed and then changed back', () => {
    const s = original()
    const job = block(s)
    const hours = job.settings.calendar.hours.map((d, i) => i === 2 ? [h(12, 23)] : d)
    const edited = set(job, { hours })
    expect(clear(edited).settings.calendar.hours).toEqual(s.settings.calendar.hours.map((d, i) => i === 2 ? hours[i] : d))
    const back = set(edited, { hours: job.settings.calendar.hours })
    expect(clear(back).settings.calendar.hours[2]).toEqual(job.settings.calendar.hours[2])
    const friday = set(job, { work: { hours: job.settings.calendar.work.hours.map((d, i) => i === 5 ? [] : d) } })
    expect(friday.settings.calendar.hours[5]).toEqual(s.settings.calendar.hours[5])
    expect(friday.settings.calendar.hours[1]).toEqual(job.settings.calendar.hours[1])
  })

  it('keeps the originals when an older app omits the new field, on replacement and three-way sync', () => {
    const s = original()
    const job = block(s)
    const sent = JSON.parse(JSON.stringify(job)) as MayorlyState
    delete (sent.settings.calendar as unknown as Record<string, unknown>).hoursBeforeBlocked
    sent.settings.calendar.sessionMin = 45
    for (const type of ['sync/replace', 'sync/merge'] as const) {
      const heard = run(job, { type, state: sent, syncedAt: NOW, base: baseOf(job) } as Action)
      expect(clear(heard).settings.calendar.hours, type).toEqual(s.settings.calendar.hours)
      const newer = run(s, { type, state: job, syncedAt: NOW, base: baseOf(s) } as Action)
      expect(clear(newer).settings.calendar.hours, type).toEqual(s.settings.calendar.hours)
    }
  })

  it('records hours lengthened during migration as well', () => {
    const s = original()
    s.settings.calendar.work.hours = days([h(8, 18)])
    delete (s.settings.calendar.work as Partial<WorkSchedule>).tasks
    expect(clear(migrate(JSON.parse(JSON.stringify(s)))!).settings.calendar.hours).toEqual(s.settings.calendar.hours)
  })

  it('hears blocks removed on an older device, but keeps a day that device edited', () => {
    const s = original()
    const job = block(s)
    for (const type of ['sync/replace', 'sync/merge'] as const) {
      const sent = JSON.parse(JSON.stringify(job)) as MayorlyState
      delete sent.settings.calendar.hoursBeforeBlocked
      sent.settings.calendar.work.hours = days([])
      sent.settings.calendar.hours[3] = [h(11, 19)]
      const heard = run(job, { type, state: sent, syncedAt: NOW, base: baseOf(job) } as Action)
      expect(heard.settings.calendar.hours).toEqual(s.settings.calendar.hours.map((d, i) => i === 3 ? [h(11, 19)] : d))
      expect(heard.settings.calendar.hoursBeforeBlocked).toEqual({})
    }
  })

  it('takes a known empty history from another device after a manual edit', () => {
    const s = original()
    const job = block(s)
    const edited = set(job, { hours: days([h(11, 23)], [h(10, 14)]) })
    const back = set(edited, { hours: job.settings.calendar.hours })
    for (const type of ['sync/replace', 'sync/merge'] as const) {
      const heard = run(job, { type, state: back, syncedAt: NOW, base: baseOf(job) } as Action)
      expect(clear(heard).settings.calendar.hours).toEqual(job.settings.calendar.hours)
    }
  })

  it('keeps the original when taking blocks off is undone with the saved settings', () => {
    const s = original()
    const job = block(s)
    const undone = set(clear(job), job.settings.calendar)
    expect(clear(undone).settings.calendar.hours).toEqual(s.settings.calendar.hours)
  })

  it('discards malformed saved history and cannot restore hours outside a day', () => {
    const s = block(original())
    const raw = JSON.parse(JSON.stringify(s))
    raw.settings.calendar.hoursBeforeBlocked = {
      '1': { before: [{ start: -60, end: 2000 }], after: s.settings.calendar.hours[1] },
      '2': { before: 'morning', after: [] },
      '7': { before: [h(8, 17)], after: [h(8, 22)] },
    }
    const loaded = migrate(raw)!
    expect(loaded.settings.calendar.hoursBeforeBlocked).toEqual({})
    expect(clear(loaded).settings.calendar.hours).toEqual(s.settings.calendar.hours)
  })


  it('recognizes unchanged hours when a save writes object keys in another order', () => {
    const s = original()
    const job = JSON.parse(JSON.stringify(block(s))) as MayorlyState
    job.settings.calendar.hours = job.settings.calendar.hours.map((d) => d.map(({ start, end }) => ({ end, start })))
    expect(clear(job).settings.calendar.hours).toEqual(s.settings.calendar.hours)
  })

})
