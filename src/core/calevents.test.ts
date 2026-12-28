import { describe, expect, it } from 'vitest'
import { emptyState, mergeStates, migrate, reduce, repeatText, ringsOf, ringStands, type Action, type CalEvent, type MayorlyState } from './index'
import { comesBack, comesText, daysOf, eventAt, eventLine, eventOften, eventsIn, linkOf, nextOn, oftenPicks, seriesOf } from './calevents'
import { dayAt, epochOf } from './when'
import { wallClock, zonedEpoch } from './zone'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const DAY = 86_400_000
const HOUR = 3_600_000
const at = (day: string, min = 0, tz = TZ) => epochOf({ day, min }, tz)
const clock = (t: number, tz = TZ) => `${dayAt(t, tz)} ${((m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`)(wallClock(t, tz).minutes)}`

let n = 0
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: NOW, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const world = (tz = TZ) => { const s = emptyState(); s.settings.calendar.tz = tz; return s }
const often = (text: string, start: number) => { const o = eventOften(text, start, TZ)!; return { repeat: o.repeat, until: o.until, times: o.times } }
/** A state with one event that comes back, half an hour long. */
const series = (words = 'every weekday', day = '2026-12-28', min = 9 * 60 + 30, more: Partial<Extract<Action, { type: 'calendar/event-add' }>> = {}) =>
  run(world(), { type: 'calendar/event-add', title: 'Standup', start: at(day, min), end: at(day, min + 30), ...often(words, at(day, min)), ...more })
const id = (s: MayorlyState, i = 0) => s.calendar.events[i].id
const span = (s: MayorlyState, from: string, to: string) => eventsIn(s, at(from), at(to))
const when = (s: MayorlyState, from: string, to: string) => span(s, from, to).map((e) => clock(e.start))
const titles = (s: MayorlyState, from: string, to: string) => span(s, from, to).map((e) => `${dayAt(e.start, TZ).slice(5)} ${e.title}`)

describe('when a series comes', () => {
  it('is kept once and stands on every one of its days, under an id that names the day', () => {
    const s = series()
    expect(s.calendar.events).toHaveLength(1)
    const week = span(s, '2026-12-28', '2027-01-04')
    expect(week.map((e) => clock(e.start))).toEqual(['2026-12-28 9:30', '2026-12-29 9:30', '2026-12-30 9:30', '2026-12-31 9:30', '2027-01-01 9:30'])
    expect(week[1]).toMatchObject({ id: `${id(s)}@2026-12-29`, series: id(s), day: '2026-12-29', title: 'Standup', end: week[1].start + HOUR / 2 })
    expect(eventAt(s, week[1].id)).toEqual(week[1])
    expect(eventAt(s, `${id(s)}@2027-01-02`)).toBeNull()
  })

  it('stands at the same time by the clock on both sides of a clock change', () => {
    const s = series('every day', '2027-03-12')
    expect(when(s, '2027-03-12', '2027-03-16')).toEqual(['2027-03-12 9:30', '2027-03-13 9:30', '2027-03-14 9:30', '2027-03-15 9:30'])
    const [, , a, b] = span(s, '2027-03-11', '2027-03-16')
    expect(a.start - span(s, '2027-03-13', '2027-03-14')[0].start).toBe(23 * HOUR)
    expect(b.start - a.start).toBe(24 * HOUR)
  })

  it('at a time the clocks leave out or show twice it is there once, and as long as it is', () => {
    const s = run(world(), { type: 'calendar/event-add', title: 'Backup', start: at('2027-03-13', 150), end: at('2027-03-13', 180), repeat: { every: 'day', n: 1 } })
    for (const [from, to] of [['2027-03-14', '2027-03-15'], ['2027-11-07', '2027-11-08']]) {
      const xs = span(s, from, to)
      expect(xs).toHaveLength(1)
      expect(xs[0].end - xs[0].start).toBeGreaterThan(0)
    }
    const night = run(world(), { type: 'calendar/event-add', title: 'Night', start: at('2027-11-05', 90), end: at('2027-11-05', 100), repeat: { every: 'day', n: 1 } })
    for (const e of span(night, '2027-11-05', '2027-11-10')) expect(e.end - e.start).toBe(10 * 60_000)
  })

  it('goes over midnight, and shows on the day after as well', () => {
    const s = run(world(), { type: 'calendar/event-add', title: 'Night shift', start: at('2026-12-28', 22 * 60), end: at('2026-12-29', 6 * 60), repeat: { every: 'week', n: 1, days: [1, 3] } })
    expect(span(s, '2026-12-31', '2027-01-01').map((e) => e.day)).toEqual(['2026-12-30'])
    expect(clock(span(s, '2027-01-04', '2027-01-05')[0].end)).toBe('2027-01-05 6:00')
  })

  it.each([
    ['every 3 days', '2026-12-28', ['2026-12-28', '2026-12-31', '2027-01-03', '2027-01-06']],
    ['every other monday', '2026-12-28', ['2026-12-28', '2027-01-11', '2027-01-25', '2027-02-08']],
    ['every month on the 31st', '2026-12-31', ['2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']],
    ['every month on the 1st', '2027-01-01', ['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01']],
    ['every other month on the 15th', '2027-01-15', ['2027-01-15', '2027-03-15', '2027-05-15', '2027-07-15']],
    ['every year', '2026-12-30', ['2026-12-30', '2027-12-30', '2028-12-30', '2029-12-30']],
  ])('%s from %s', (words, day, days) => {
    const s = series(words, day)
    expect(eventsIn(s, at(day), at(day) + 5 * 366 * DAY).slice(0, 4).map((e) => e.day)).toEqual(days)
    // Asked about from the middle, the same days.
    expect(eventsIn(s, at(days[2]), at(days[3], 1439)).map((e) => e.day)).toEqual(days.slice(2))
  })

  it('begins on the first of its days where its own day is none', () => {
    const s = series('every friday')
    expect(clock(s.calendar.events[0].start)).toBe('2027-01-01 9:30')
    expect(when(s, '2026-12-20', '2027-01-10')).toEqual(['2027-01-01 9:30', '2027-01-08 9:30'])
  })

  it('ends on a day, or after so many times', () => {
    expect(when(series('every day until 2026-12-30'), '2026-12-01', '2027-02-01')).toHaveLength(3)
    const s = series('weekdays, 10 times')
    expect(s.calendar.events[0].until).toBe('2027-01-08')
    expect(when(s, '2026-12-01', '2027-06-01')).toHaveLength(10)
  })

  it('keeps its time of the day in another zone, as a chore keeps its day', () => {
    const s = series('every day')
    const there = { ...s, settings: { ...s.settings, calendar: { ...s.settings.calendar, tz: 'Europe/Berlin' } } }
    const day = (d: string) => epochOf({ day: d, min: 0 }, 'Europe/Berlin')
    const xs = eventsIn(there, day('2027-01-05'), day('2027-01-06'))
    expect(xs.map((e) => [e.id, clock(e.start, 'Europe/Berlin')])).toEqual([[`${id(s)}@2027-01-05`, '2027-01-05 9:30']])
  })

  it('is found years on without counting every day in between', () => {
    const s = series('every 3 days', '2001-01-01')
    const t = performance.now()
    expect(eventsIn(s, at('2026-12-28'), at('2027-01-28')).length).toBeGreaterThan(9)
    expect(performance.now() - t).toBeLessThan(200)
    expect(daysOf({ every: 'day', n: 1 }, '2001-01-01', '2001-01-01', '2099-01-01')).toHaveLength(800)
  })

  it('a rule that makes no sense is an event that comes once', () => {
    const s = world()
    const odd = (repeat: unknown): CalEvent => ({ id: 'x', title: 'Odd', origin: 'user', entryId: null, start: at('2026-12-28', 600), end: at('2026-12-28', 660), createdAt: NOW, seq: 0, repeat: repeat as CalEvent['repeat'] })
    for (const repeat of [{ every: 'day', n: 0 }, { every: 'week', n: 1, days: [] }, { every: 'moon' }, 'daily', 7]) {
      s.calendar.events = [odd(repeat)]
      expect(eventsIn(s, at('2026-12-28'), at('2027-12-28')).length).toBeLessThan(400)
    }
    s.calendar.events = [{ ...odd({ every: 'moon' }) }]
    expect(eventsIn(s, at('2026-12-28'), at('2027-12-28')).map((e) => e.id)).toEqual(['x'])
  })

  it('says its next time, a changed one among them', () => {
    const s = series()
    const e = s.calendar.events[0]
    expect(clock(nextOn(s, e, NOW)!.start)).toBe('2026-12-29 9:30')
    const moved = run(s, { type: 'calendar/event-update', id: `${e.id}@2026-12-31`, patch: { start: at('2026-12-29', 480), end: at('2026-12-29', 510) } })
    expect(clock(nextOn(moved, moved.calendar.events[0], NOW)!.start)).toBe('2026-12-29 8:00')
    expect(nextOn(run(s, { type: 'calendar/event-update', id: e.id, patch: { until: '2026-12-28' } }), run(s, { type: 'calendar/event-update', id: e.id, patch: { until: '2026-12-28' } }).calendar.events[0], NOW)).toBeNull()
  })

  it('holds no time for a task: a pin comes once', () => {
    let s = run(world(), { type: 'entry/capture', text: 'Write the report' })
    s = run(s, { type: 'calendar/event-add', title: '', entryId: s.entries[0].id, start: at('2026-12-29', 600), end: at('2026-12-29', 660), repeat: { every: 'day', n: 1 } })
    expect(s.calendar.events[0].repeat).toBeUndefined()
    s = run(s, { type: 'calendar/event-update', id: id(s), patch: { repeat: { every: 'day', n: 1 } } })
    expect(comesBack(s.calendar.events[0])).toBe(false)
  })
})

describe('one of them, it and the later ones, or all', () => {
  it('one changed by itself keeps its place, and the rest stay', () => {
    const s = series()
    const wed = `${id(s)}@2026-12-30`
    const t = run(s, { type: 'calendar/event-update', id: wed, patch: { start: at('2026-12-30', 660), end: at('2026-12-30', 690) } })
    expect(when(t, '2026-12-28', '2027-01-02')).toEqual(['2026-12-28 9:30', '2026-12-29 9:30', '2026-12-30 11:00', '2026-12-31 9:30', '2027-01-01 9:30'])
    expect(t.calendar.events.map((e) => e.id)).toEqual([id(s), wed])
    expect(t.calendar.events[0]).toEqual(s.calendar.events[0])
    expect(eventAt(t, wed)).toMatchObject({ series: id(s), day: '2026-12-30', title: 'Standup' })
    // Moved to another day it is still Wednesday's.
    const u = run(t, { type: 'calendar/event-update', id: wed, patch: { start: at('2026-12-31', 660), end: at('2026-12-31', 690) } })
    expect(when(u, '2026-12-30', '2027-01-01')).toEqual(['2026-12-31 9:30', '2026-12-31 11:00'])
    // Back where it was, there is nothing to keep of it.
    expect(run(u, { type: 'calendar/event-update', id: wed, patch: { start: at('2026-12-30', 570), end: at('2026-12-30', 600) } }).calendar.events).toEqual(s.calendar.events)
  })

  it('one taken out is out, and the last one takes the series along', () => {
    const s = series('weekdays, 3 times')
    let t = run(s, { type: 'calendar/event-delete', id: `${id(s)}@2026-12-29` })
    expect(when(t, '2026-12-28', '2027-02-01')).toEqual(['2026-12-28 9:30', '2026-12-30 9:30'])
    t = run(t, { type: 'calendar/event-delete', id: `${id(s)}@2026-12-28` }, { type: 'calendar/event-delete', id: `${id(s)}@2026-12-30` })
    expect(t.calendar.events).toEqual([])
  })

  it('from one on: what has been stays as it was', () => {
    const s = series()
    const t = run(s, { type: 'calendar/event-update', id: `${id(s)}@2026-12-30`, scope: 'later', patch: { title: 'Sync', start: at('2026-12-30', 600), end: at('2026-12-30', 645) } })
    expect(t.calendar.events).toHaveLength(2)
    expect(titles(t, '2026-12-28', '2027-01-05')).toEqual(['12-28 Standup', '12-29 Standup', '12-30 Sync', '12-31 Sync', '01-01 Sync', '01-04 Sync'])
    expect(when(t, '2026-12-29', '2026-12-31')).toEqual(['2026-12-29 9:30', '2026-12-30 10:00'])
    // The first one on is all of them.
    const all = run(s, { type: 'calendar/event-update', id: `${id(s)}@2026-12-28`, scope: 'later', patch: { title: 'Sync' } })
    expect(all.calendar.events.map((e) => [e.id, e.title])).toEqual([[id(s), 'Sync']])
  })

  it('two devices that cut a series on the same day make one new one', () => {
    const s = series()
    const cut: Action = { type: 'calendar/event-update', id: `${id(s)}@2026-12-30`, scope: 'later', patch: { title: 'Sync' } }
    expect(run(s, cut).calendar.events.map((e) => e.id)).toEqual(run(s, cut).calendar.events.map((e) => e.id))
  })

  it('all of them: the others go along to the same time, as many days on', () => {
    const s = series('every monday')
    const t = run(s, { type: 'calendar/event-update', id: `${id(s)}@2027-01-04`, scope: 'all', patch: { start: at('2027-01-05', 600), end: at('2027-01-05', 660) } })
    expect(when(t, '2026-12-20', '2027-01-20')).toEqual(['2026-12-29 10:00', '2027-01-05 10:00', '2027-01-12 10:00', '2027-01-19 10:00'])
    expect(repeatText(t.calendar.events[0].repeat)).toBe('Every Tuesday')
    const m = series('every month on the 1st', '2027-01-01')
    const u = run(m, { type: 'calendar/event-update', id: `${id(m)}@2027-02-01`, scope: 'all', patch: { start: at('2027-02-03', 570), end: at('2027-02-03', 600) } })
    expect(when(u, '2027-01-01', '2027-04-30')).toEqual(['2027-01-03 9:30', '2027-02-03 9:30', '2027-03-03 9:30', '2027-04-03 9:30'])
  })

  it('one changed by itself follows a change to all in what it had from the series, and keeps what is its own', () => {
    let s = series()
    s = run(s, { type: 'calendar/event-update', id: `${id(s)}@2026-12-30`, patch: { title: 'Planning' } }, { type: 'calendar/event-update', id: `${id(s)}@2026-12-31`, patch: { start: at('2026-12-31', 900), end: at('2026-12-31', 930) } })
    const t = run(s, { type: 'calendar/event-update', id: id(s), patch: { title: 'Daily', start: at('2026-12-28', 600), end: at('2026-12-28', 630) } })
    expect(titles(t, '2026-12-28', '2027-01-01')).toEqual(['12-28 Daily', '12-29 Daily', '12-30 Planning', '12-31 Daily'])
    expect(when(t, '2026-12-28', '2027-01-01')).toEqual(['2026-12-28 10:00', '2026-12-29 10:00', '2026-12-30 10:00', '2026-12-31 15:00'])
  })

  it('days it is off, and changed ones, go along with it', () => {
    let s = series('every week on mon and wed')
    s = run(s, { type: 'calendar/event-delete', id: `${id(s)}@2026-12-30` }, { type: 'calendar/event-update', id: `${id(s)}@2027-01-04`, patch: { title: 'Kickoff' } })
    const t = run(s, { type: 'calendar/event-update', id: `${id(s)}@2027-01-06`, scope: 'all', patch: { start: at('2027-01-07', 570), end: at('2027-01-07', 600) } })
    expect(titles(t, '2026-12-28', '2027-01-08')).toEqual(['12-29 Standup', '01-05 Kickoff', '01-07 Standup'])
    expect(t.calendar.events[0].skip).toEqual(['2026-12-31'])
  })

  it('how often it comes can be changed, from one on or for all', () => {
    const s = series()
    const weekly = { every: 'week' as const, n: 1, days: [3] }
    const t = run(s, { type: 'calendar/event-update', id: `${id(s)}@2026-12-29`, scope: 'later', patch: { repeat: weekly } })
    expect(when(t, '2026-12-28', '2027-01-12')).toEqual(['2026-12-28 9:30', '2026-12-30 9:30', '2027-01-06 9:30'])
    const u = run(s, { type: 'calendar/event-update', id: id(s), patch: { repeat: weekly } })
    expect(when(u, '2026-12-28', '2027-01-12')).toEqual(['2026-12-30 9:30', '2027-01-06 9:30'])
  })

  it('no more after this one, or only this one', () => {
    const s = series()
    const t = run(s, { type: 'calendar/event-update', id: `${id(s)}@2026-12-30`, scope: 'later', patch: { repeat: null } })
    expect(when(t, '2026-12-28', '2027-02-01')).toEqual(['2026-12-28 9:30', '2026-12-29 9:30', '2026-12-30 9:30'])
    const u = run(s, { type: 'calendar/event-update', id: `${id(s)}@2026-12-30`, scope: 'all', patch: { repeat: null } })
    expect(when(u, '2026-12-28', '2027-02-01')).toEqual(['2026-12-30 9:30'])
    expect(u.calendar.events[0]).toMatchObject({ id: id(s), repeat: null })
    expect(comesBack(u.calendar.events[0])).toBe(false)
  })

  it('told only until when, it is not cut in two', () => {
    const s = series()
    const t = run(s, { type: 'calendar/event-update', id: `${id(s)}@2026-12-30`, scope: 'later', patch: { until: '2027-01-04' } })
    expect(t.calendar.events).toHaveLength(1)
    expect(when(t, '2026-12-28', '2027-03-01')).toHaveLength(6)
    expect(run(t, { type: 'calendar/event-update', id: id(s), patch: { until: null } }).calendar.events[0].until).toBeUndefined()
  })

  it('deleted from one on, or all, with the ones changed by themselves', () => {
    let s = series()
    s = run(s, { type: 'calendar/event-update', id: `${id(s)}@2027-01-04`, patch: { title: 'Kickoff' } })
    const t = run(s, { type: 'calendar/event-delete', id: `${id(s)}@2026-12-30`, scope: 'later' })
    expect(titles(t, '2026-12-28', '2027-02-01')).toEqual(['12-28 Standup', '12-29 Standup'])
    expect(run(s, { type: 'calendar/event-delete', id: `${id(s)}@2026-12-30`, scope: 'all' }).calendar.events).toEqual([])
    expect(run(s, { type: 'calendar/event-delete', id: id(s) }).calendar.events).toEqual([])
  })

  it('an event made to come back, and one of a series that holds time for a task', () => {
    let s = run(world(), { type: 'calendar/event-add', title: 'Piano', start: at('2026-12-29', 960), end: at('2026-12-29', 1020) }, { type: 'entry/capture', text: 'Practice' })
    s = run(s, { type: 'calendar/event-update', id: id(s), patch: { repeat: { every: 'week', n: 1, days: [2] } } })
    expect(when(s, '2026-12-28', '2027-01-13')).toEqual(['2026-12-29 16:00', '2027-01-05 16:00', '2027-01-12 16:00'])
    const t = run(s, { type: 'calendar/event-update', id: `${id(s)}@2027-01-05`, patch: { entryId: s.entries[0].id } })
    expect(span(t, '2027-01-05', '2027-01-06')[0].entryId).toBe(s.entries[0].id)
    expect(seriesOf(t, `${id(s)}@2027-01-05`)?.id).toBe(id(s))
  })

  it('what cannot be is refused, and changes nothing', () => {
    const s = series()
    for (const a of [
      { type: 'calendar/event-update', id: `${id(s)}@2027-01-02`, patch: { title: 'x' } },
      { type: 'calendar/event-update', id: `${id(s)}@2026-12-29`, patch: { start: at('2026-12-29', 700) } },
      { type: 'calendar/event-update', id: 'nobody@2026-12-29', patch: { title: 'x' } },
      { type: 'calendar/event-delete', id: 'nobody' },
    ] as Action[]) expect(run(s, a).calendar.events).toEqual(s.calendar.events)
  })
})

describe('what goes by events', () => {
  it('the planner is busy each time it comes', () => {
    let s = series('every day', '2026-12-28', 11 * 60)
    s = run(s, { type: 'entry/capture', text: 'Write the report 90m' })
    const windows = ['2026-12-28', '2026-12-29', '2026-12-30'].map((d) => ({ start: at(d, 11 * 60), end: at(d, 12 * 60) }))
    s = run(s, { type: 'schedule/replan', windows, horizonEnd: at('2026-12-31') })
    expect(s.calendar.blocks.length).toBeGreaterThan(0)
    for (const b of s.calendar.blocks) for (const e of eventsIn(s, b.start, b.end)) expect([e.start >= b.end || e.end <= b.start, b]).toEqual([true, b])
  })

  it('the clerk places nothing on one of them', () => {
    let s = series('every day', '2026-12-28', 11 * 60)
    s = run(s, { type: 'entry/capture', text: 'Write the report 30m' })
    const place = (min: number) => run(s, { type: 'schedule/apply', log: 'x', commands: [{ op: 'place', entryId: s.entries[0].id, start: at('2027-01-05', min), minutes: 30 }] }).calendar.events.length
    expect([place(11 * 60), place(11 * 60 - 15), place(12 * 60)]).toEqual([1, 1, 2])
  })

  it('it rings each time, as far ahead as a phone asks, and only while it stands', () => {
    const s = series('every weekday', '2026-12-28', 9 * 60 + 30, { remindMin: 10 })
    const rings = ringsOf(s, NOW, NOW + 7 * DAY).filter((r) => r.kind === 'event')
    expect(rings.map((r) => clock(r.at))).toEqual(['2026-12-29 9:20', '2026-12-30 9:20', '2026-12-31 9:20', '2027-01-01 9:20', '2027-01-04 9:20'])
    expect(new Set(rings.map((r) => r.id)).size).toBe(5)
    const t = run(s, { type: 'calendar/event-delete', id: `${id(s)}@2026-12-29` }, { type: 'calendar/event-update', id: `${id(s)}@2026-12-30`, patch: { remindMin: null } })
    expect(ringsOf(t, NOW, NOW + 7 * DAY).filter((r) => r.kind === 'event').map((r) => clock(r.at))).toEqual(['2026-12-31 9:20', '2027-01-01 9:20', '2027-01-04 9:20'])
    expect([ringStands(s, rings[0]), ringStands(t, rings[0]), ringStands(t, rings[2])]).toEqual([true, false, true])
    // A day ahead of one that begins after what was asked about.
    const early = series('every monday', '2026-12-28', 9 * 60, { remindMin: 1440 })
    expect(ringsOf(early, at('2027-01-03'), at('2027-01-04')).filter((r) => r.kind === 'event').map((r) => clock(r.at))).toEqual(['2027-01-03 9:00'])
  })
})

describe('two copies of it', () => {
  const ctx = (device: string, now = NOW + 60_000) => ({ now, newId: () => `${device}${++n}`, random: () => 0.5, device })
  const on = (s: MayorlyState, device: string, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, ctx(device)).state, s)
  const merged = (mine: MayorlyState, theirs: MayorlyState, base: MayorlyState) => mergeStates(mine, theirs, NOW - DAY, 'mac', base)

  it('two days changed on two devices are two changed days, and two taken out are both out', () => {
    const s = series()
    const a = on(s, 'a', { type: 'calendar/event-update', id: `${id(s)}@2026-12-29`, patch: { title: 'Mine' } }, { type: 'calendar/event-delete', id: `${id(s)}@2027-01-01` })
    const b = on(s, 'b', { type: 'calendar/event-update', id: `${id(s)}@2026-12-30`, patch: { title: 'Yours' } }, { type: 'calendar/event-delete', id: `${id(s)}@2026-12-31` })
    for (const m of [merged(a, b, s), merged(b, a, s)]) expect(titles(m, '2026-12-28', '2027-01-05')).toEqual(['12-28 Standup', '12-29 Mine', '12-30 Yours', '01-04 Standup'])
  })

  it('a new title here and another time there are both kept, and when it is comes from one of them whole', () => {
    const s = series()
    const a = on(s, 'a', { type: 'calendar/event-update', id: id(s), patch: { title: 'Daily' } })
    const b = on(s, 'b', { type: 'calendar/event-update', id: id(s), patch: { repeat: { every: 'week', n: 1, days: [1] }, start: at('2026-12-28', 600), end: at('2026-12-28', 630) } })
    for (const m of [merged(a, b, s), merged(b, a, s)]) {
      expect(m.calendar.events).toHaveLength(1)
      expect(titles(m, '2026-12-28', '2027-01-12')).toEqual(['12-28 Daily', '01-04 Daily', '01-11 Daily'])
      expect(when(m, '2026-12-28', '2026-12-29')).toEqual(['2026-12-28 10:00'])
      expect(m.calendar.events[0].seq).toBeGreaterThan(Math.max(a.calendar.events[0].seq, b.calendar.events[0].seq))
    }
    const c = on(s, 'c', { type: 'calendar/event-update', id: id(s), patch: { repeat: null } })
    const m = merged(b, c, s)
    expect([b, c].map((x) => x.calendar.events[0].start)).toContain(m.calendar.events[0].start)
  })

  it('an app that knows nothing of series, and drops what it does not know, loses none', () => {
    const s = series('weekdays until 2027-02-01', '2026-12-28', 570)
    const old = structuredClone(on(s, 'old', { type: 'calendar/event-update', id: id(s), patch: { title: 'Daily' } }))
    const stripped = JSON.parse(JSON.stringify(old)) as MayorlyState
    for (const e of stripped.calendar.events) { delete e.repeat; delete e.tz; delete e.until; delete e.skip }
    const here = on(s, 'a', { type: 'calendar/event-delete', id: `${id(s)}@2026-12-29` })
    for (const act of [{ type: 'sync/merge', state: stripped, since: NOW - DAY, base: s }, { type: 'sync/replace', state: stripped }] as unknown as Action[]) {
      const m = reduce(here, act, ctx('mac', NOW + 120_000)).state
      expect(m.calendar.events).toHaveLength(1)
      expect(m.calendar.events[0]).toMatchObject({ title: 'Daily', until: '2027-02-01' })
      expect(titles(m, '2026-12-28', '2027-01-01')).toEqual(['12-28 Daily', '12-30 Daily', '12-31 Daily'])
    }
    // Said to come back no more is another thing.
    const ended = on(s, 'b', { type: 'calendar/event-update', id: id(s), patch: { repeat: null } })
    expect(comesBack(reduce(s, { type: 'sync/replace', state: ended } as never, ctx('mac')).state.calendar.events[0])).toBe(false)
  })

  it('an old app that moves it, not knowing that it comes back, moves its first day and time', () => {
    const s = series()
    const old = structuredClone(s)
    Object.assign(old.calendar.events[0], { start: at('2026-12-29', 600), end: at('2026-12-29', 630), seq: 5 })
    const m = reduce(s, { type: 'sync/replace', state: old } as never, ctx('mac')).state
    expect(when(m, '2026-12-28', '2027-01-01')).toEqual(['2026-12-29 10:00', '2026-12-30 10:00', '2026-12-31 10:00'])
  })

  it('stays through a load', () => {
    const s = series('every other monday until 2027-06-01')
    expect(migrate(JSON.parse(JSON.stringify(s)))!.calendar.events).toEqual(s.calendar.events)
  })
})

describe('in words', () => {
  const said = (t: string, start = at('2026-12-30', 600)) => { const o = eventOften(t, start, TZ); return o && [o.repeat ? repeatText(o.repeat) : null, o.until ?? o.times ?? null, o.min ?? null] }
  it.each([
    ['every friday', ['Every Friday', null, null]],
    ['weekdays', ['Weekdays', null, null]],
    ['weekdays at 9:30', ['Weekdays', null, 570]],
    ['daily', ['Every day', null, null]],
    ['every day until jan 10', ['Every day', '2027-01-10', null]],
    ['every 2 weeks on mon and thu until 2027-03-05', ['Every other week on Mon and Thu', '2027-03-05', null]],
    ['monthly', ['Every month on the 30th', null, null]],
    ['monthly on the 1st, 6 times', ['Every month on the 1st', 6, null]],
    ['every year', ['Every year', null, null]],
    ['every monday for 10 times', ['Every Monday', 10, null]],
    ['once', [null, null, null]],
    ['', [null, null, null]],
  ])('%s', (t, is) => expect(said(t)).toEqual(is))
  it.each(['sometimes', 'until friday', 'at 5pm', 'every blue moon'])('%s is not read', (t) => expect(said(t)).toBeUndefined())

  it('reads its own words back', () => {
    for (const words of [...oftenPicks(at('2026-12-30'), TZ), ...oftenPicks(at('2027-01-31'), TZ), 'every 3 days', 'every 2 weeks on tuesday and friday']) {
      const o = eventOften(words, at('2026-12-30', 600), TZ)!
      const e = { repeat: o.repeat, until: '2027-02-10' }
      const back = eventOften(comesText(e, '2026-12-28'), at('2026-12-30', 600), TZ)!
      expect([words, back.repeat && repeatText(back.repeat), back.until]).toEqual([words, repeatText(o.repeat), '2027-02-10'])
    }
  })

  it('offers the day of the month it is on, and the last day where that is it', () => {
    expect(['2026-12-14', '2026-12-29', '2026-12-31', '2027-02-28'].map((d) => oftenPicks(at(d), TZ)[4])).toEqual(['every month on the 14th', 'every month on the 29th', 'every month on the last day', 'every month on the last day'])
  })

  it('a line with its day, its time and how often', () => {
    expect(eventLine('standup every weekday at 9:30', NOW, TZ)).toMatchObject({ title: 'standup', min: 570, day: '2026-12-29', repeat: { every: 'week', n: 1, days: [1, 2, 3, 4, 5] } })
    expect(eventLine('rent every month on the 1st until June 30', NOW, TZ)).toMatchObject({ title: 'rent', day: '2027-01-01', until: '2027-06-30', repeat: { every: 'month', n: 1, day: 1 } })
    expect(eventLine('dentist tomorrow at 3pm', NOW, TZ)).toBeNull()
    expect(eventLine('read until dinner', NOW, TZ)).toBeNull()
  })

  it('an id says its series and its day', () => {
    expect([linkOf('a@2027-01-04'), linkOf('a/2027-01-04@2027-02-01'), linkOf('a'), linkOf('me@home')]).toEqual([{ series: 'a', day: '2027-01-04' }, { series: 'a/2027-01-04', day: '2027-02-01' }, null, null])
  })
})
