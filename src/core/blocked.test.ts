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
