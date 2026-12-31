import { describe, expect, it } from 'vitest'
import { birthdayIndex, firstRunState, reduce, type Action, type CalBlock, type MayorlyState } from '@core/index'
import { replanAction, startOfDayIn, wallClock, zonedEpoch } from '../shared/windows'
import { onId } from '@core/calevents'
import {
  addDays, allDayOn, atMinutes, birthdaysFor, bothAt, DAY, DAY_MIN, dayTimeLabel, eventKind, eventProblem, fromFields, hhmm, hourLabel, instantsAt, itemsOn, layoutDay, lengthLabel, MIN,
  minuteOn, minutesOf, monthTitle, newEventTimes, openingMinute, rangeLabel, runningOn, startEntry, timeLabel, toFields, troubles, wallMinutes, weekdayNames,
  wallTimeLabel, weekDays, weekStart, whenLabel, workedDay, workedOn, zoneAt, zoneName, type Placed,
} from './calendar'

// The phone calendar's arithmetic, in a zone with clock changes (Chicago: 8 March and 1 November 2026),
// whatever zone the machine running the tests is in: every helper takes the calendar's zone.

const TZ = 'America/Chicago'
const at = (y: number, m: number, d: number, h = 0, mi = 0) => zonedEpoch(TZ, y, m, d, h * 60 + mi)

function world(now: number) {
  let n = 0
  const ctx = { now, newId: () => `id-${++n}`, random: () => 0.5, device: 'phone' }
  let s = firstRunState(now, ctx.newId)
  const run = (a: Action, t = now) => (s = reduce(s, a, { ...ctx, now: t }).state)
  run({ type: 'settings/update', patch: { calendar: { ...s.settings.calendar, tz: TZ } } })
  run({ type: 'ledger/create', name: 'Legal', criterion: 'Anything with a lawyer', glyph: 'scales' })
  run({ type: 'entry/add', title: 'Review the lease', ledgerId: s.ledgers[0].id, estimateMin: 60 })
  run({ type: 'entry/add', title: 'Call the notary', ledgerId: s.ledgers[0].id, estimateMin: 30 })
  return { get s() { return s }, run }
}

describe('days in the calendar zone', () => {
  it('steps whole days across both clock changes', () => {
    const sat = at(2026, 3, 7)
    expect(addDays(sat, 1, TZ)).toBe(at(2026, 3, 8))
    // The 8th has 23 hours: the next midnight is still a midnight.
    expect(addDays(sat, 2, TZ)).toBe(at(2026, 3, 9))
    expect(at(2026, 3, 9) - at(2026, 3, 8)).toBe(23 * 60 * MIN)
    expect(addDays(at(2026, 11, 1), 1, TZ) - at(2026, 11, 1)).toBe(25 * 60 * MIN)
    expect(addDays(at(2026, 3, 9), -2, TZ)).toBe(sat)
  })

  it('starts a week on its Sunday and gives its seven midnights', () => {
    for (const day of [at(2026, 3, 11), at(2026, 11, 4), at(2026, 12, 19)]) {
      const sunday = weekStart(day, TZ)
      expect(wallClock(sunday + DAY / 2, TZ).weekday).toBe(0)
      const days = weekDays(sunday, TZ)
      expect(days).toHaveLength(7)
      days.forEach((d, i) => {
        expect(wallMinutes(d, TZ)).toBe(0)
        expect(wallClock(d + DAY / 2, TZ).weekday).toBe(i)
      })
      expect(days).toContain(day)
    }
    expect(weekStart(at(2026, 3, 8), TZ)).toBe(at(2026, 3, 8))
  })

  it('names the hour of the wall clock, the skipped one too', () => {
    expect(hourLabel(2)).not.toBe(hourLabel(3))
    expect(hourLabel(9)).toMatch(/9/)
  })
})

describe('where things sit on a day', () => {
  const item = (id: string, start: number, end: number) => ({ id, start, end })

  it('puts an item on the line its time is written on, the days the clocks change included', () => {
    const spring = at(2026, 3, 8)
    const springNext = addDays(spring, 1, TZ)
    expect(minuteOn(at(2026, 3, 8, 10), spring, springNext, TZ)).toBe(600)
    const fall = at(2026, 11, 1)
    expect(minuteOn(at(2026, 11, 1, 10), fall, addDays(fall, 1, TZ), TZ)).toBe(600)
    // Across the skipped hour: 1:30 to 3:30 on the clock, one hour long.
    const [p] = layoutDay([item('a', at(2026, 3, 8, 1, 30), at(2026, 3, 8, 3, 30))], spring, springNext, TZ)
    expect([p.top, p.bottom]).toEqual([90, 210])
  })

  it('starts a day where its clock starts, where the clocks skip midnight', () => {
    // Havana goes from 23:59 on 7 March 2026 to 1:00 on the 8th: the day's first instant is the 1 AM line.
    const havana = 'America/Havana'
    const day = startOfDayIn(zonedEpoch(havana, 2026, 3, 8, 12 * 60), havana)
    expect(wallMinutes(day, havana)).toBe(60)
    expect(minuteOn(day, day, addDays(day, 1, havana), havana)).toBe(60)
    expect(minuteOn(day - MIN, day, addDays(day, 1, havana), havana)).toBe(0)
  })

  it('draws something inside the hour the clocks go back for as long as it lasts', () => {
    const fall = at(2026, 11, 1)
    // 1:30 the first time to 1:10 the second time: forty minutes, ending above its start on the clock.
    const [p] = layoutDay([item('a', at(2026, 11, 1, 1, 30), at(2026, 11, 1, 1, 10) + 60 * MIN)], fall, addDays(fall, 1, TZ), TZ)
    expect([p.top, p.bottom]).toEqual([90, 130])
    // 1:00 the first time to 1:00 the second: an hour, ending where it starts on the clock.
    const one = at(2026, 11, 1, 1)
    const [q] = layoutDay([item('b', one, one + 60 * MIN)], fall, addDays(fall, 1, TZ), TZ)
    expect([q.top, q.bottom]).toEqual([60, 120])
  })

  it('names the zone where the clocks alone cannot tell two times apart', () => {
    const one = at(2026, 11, 1, 1)
    const range = rangeLabel(one, one + 60 * MIN, TZ)
    expect(range).toMatch(/1:00\sAM\sCDT to 1:00\sAM\sCST/)
    // Across the change the other way, and a time in the hour shown twice.
    expect(rangeLabel(at(2026, 3, 8, 1, 30), at(2026, 3, 8, 3, 30), TZ)).toMatch(/CST to .*CDT/)
    expect(timeLabel(one + 30 * MIN, TZ)).toMatch(/CDT/)
    expect(timeLabel(one + 90 * MIN, TZ)).toMatch(/CST/)
    expect(whenLabel(one, one + 60 * MIN, TZ)).toMatch(/Sun,\sNov\s1, 1:00\sAM\sCDT to 1:00\sAM\sCST/)
    // Any other day, no zone.
    expect(rangeLabel(at(2026, 12, 19, 9), at(2026, 12, 19, 10), TZ)).not.toMatch(/C[DS]T/)
    expect(timeLabel(at(2026, 11, 1, 2, 30), TZ)).not.toMatch(/C[DS]T/)
  })

  it('cuts what runs in from the day before or out past midnight at the day', () => {
    const day = at(2026, 12, 19)
    const next = addDays(day, 1, TZ)
    const rows = layoutDay([item('late', at(2026, 12, 18, 22), at(2026, 12, 19, 1)), item('night', at(2026, 12, 19, 23), at(2026, 12, 20, 2))], day, next, TZ)
    const of = (id: string) => rows.find((r) => r.item.id === id)!
    expect([of('late').top, of('late').bottom]).toEqual([0, 60])
    expect([of('night').top, of('night').bottom]).toEqual([23 * 60, DAY_MIN])
    // What ran in from the day before is the night's, not this day's; what starts at midnight is this day's.
    expect([of('late').carried, of('night').carried]).toEqual([true, false])
    expect(layoutDay([item('m', day, at(2026, 12, 19, 1))], day, next, TZ)[0].carried).toBe(false)
  })

  it('gives a short item room to be tapped, also at the foot of the day', () => {
    const day = at(2026, 12, 19)
    const next = addDays(day, 1, TZ)
    const rows = layoutDay([item('blip', at(2026, 12, 19, 9), at(2026, 12, 19, 9, 5)), item('last', at(2026, 12, 19, 23, 55), at(2026, 12, 20, 0))], day, next, TZ, 15)
    expect(rows.find((r) => r.item.id === 'blip')!.bottom).toBe(9 * 60 + 15)
    const last = rows.find((r) => r.item.id === 'last')!
    expect([last.top, last.bottom]).toEqual([DAY_MIN - 15, DAY_MIN])
  })

  it('sets what overlaps side by side, and what does not at full width', () => {
    const day = at(2026, 12, 19)
    const next = addDays(day, 1, TZ)
    const rows = layoutDay([
      item('a', at(2026, 12, 19, 9), at(2026, 12, 19, 10)),
      item('b', at(2026, 12, 19, 9, 30), at(2026, 12, 19, 10, 30)),
      item('c', at(2026, 12, 19, 10), at(2026, 12, 19, 11)),
      item('d', at(2026, 12, 19, 13), at(2026, 12, 19, 14)),
    ], day, next, TZ)
    const of = (id: string) => rows.find((r) => r.item.id === id)!
    expect([of('a').col, of('b').col, of('c').col]).toEqual([0, 1, 0])
    expect([of('a').cols, of('b').cols, of('c').cols]).toEqual([2, 2, 2])
    expect([of('d').col, of('d').cols]).toEqual([0, 1])
  })

  it('keeps sessions back to back in one column, each as long as it is', () => {
    const day = at(2026, 12, 20)
    const next = addDays(day, 1, TZ)
    // The plan's sessions, one after another: a five-minute one between two others.
    const rows = layoutDay([
      item('a', at(2026, 12, 20, 10), at(2026, 12, 20, 10, 20)),
      item('b', at(2026, 12, 20, 10, 20), at(2026, 12, 20, 10, 25)),
      item('c', at(2026, 12, 20, 10, 25), at(2026, 12, 20, 10, 40)),
    ], day, next, TZ)
    const of = (id: string) => rows.find((r) => r.item.id === id)!
    expect(rows.map((r) => [r.col, r.cols])).toEqual([[0, 1], [0, 1], [0, 1]])
    expect([of('a').top, of('a').bottom, of('b').top, of('b').bottom, of('c').top, of('c').bottom]).toEqual([600, 620, 620, 625, 625, 640])
  })

  it('draws a short one taller only into time nothing else takes', () => {
    const day = at(2026, 12, 20)
    const next = addDays(day, 1, TZ)
    const of = (rows: Placed<{ id: string }>[], id: string) => rows.find((r) => r.item.id === id)!
    // Room for all of it, then only up to the next thing.
    const roomy = layoutDay([item('s', at(2026, 12, 20, 9), at(2026, 12, 20, 9, 5)), item('n', at(2026, 12, 20, 9, 30), at(2026, 12, 20, 10))], day, next, TZ)
    expect([of(roomy, 's').bottom, of(roomy, 's').cols]).toEqual([9 * 60 + 15, 1])
    const tight = layoutDay([item('s', at(2026, 12, 20, 9), at(2026, 12, 20, 9, 5)), item('n', at(2026, 12, 20, 9, 10), at(2026, 12, 20, 9, 40))], day, next, TZ)
    expect([of(tight, 's').bottom, of(tight, 'n').top, of(tight, 'n').cols]).toEqual([9 * 60 + 10, 9 * 60 + 10, 1])
    // Beside a longer one, it grows in its own column, up to what comes next in that column.
    const beside = layoutDay([
      item('x', at(2026, 12, 20, 9), at(2026, 12, 20, 10)),
      item('s', at(2026, 12, 20, 9), at(2026, 12, 20, 9, 5)),
      item('y', at(2026, 12, 20, 9, 7), at(2026, 12, 20, 9, 30)),
    ], day, next, TZ)
    expect([of(beside, 's').col, of(beside, 'y').col, of(beside, 'x').col, of(beside, 's').cols]).toEqual([1, 1, 0, 2])
    expect([of(beside, 's').top, of(beside, 's').bottom]).toEqual([9 * 60, 9 * 60 + 7])
    // Something that takes no time still gets its room beside what it shares a start with.
    const instant = layoutDay([item('z', at(2026, 12, 20, 9), at(2026, 12, 20, 9)), item('a', at(2026, 12, 20, 9), at(2026, 12, 20, 10))], day, next, TZ)
    expect([of(instant, 'z').top, of(instant, 'z').bottom, of(instant, 'z').col]).toEqual([9 * 60, 9 * 60 + 15, 1])
  })

  it('opens an hour before now today, else before the first thing or your hours, else at 8', () => {
    expect(openingMinute([], [], 14 * 60 + 10)).toBe(13 * 60 + 10)
    expect(openingMinute([{ top: 10 * 60 + 30 }], [{ start: 9 * 60, end: 17 * 60 }], null)).toBe(8 * 60)
    expect(openingMinute([], [], null)).toBe(8 * 60)
    expect(openingMinute([{ top: 20 }], [], null)).toBe(0)
    // A pin that ran past midnight does not open the next day at midnight over the day's own things,
    // nor over your hours; on a day with nothing else it is what shows.
    expect(openingMinute([{ top: 0, carried: true }, { top: 9 * 60 }], [], null)).toBe(8 * 60)
    expect(openingMinute([{ top: 0, carried: true }], [{ start: 10 * 60, end: 17 * 60 }], null)).toBe(9 * 60)
    expect(openingMinute([{ top: 0, carried: true }], [], null)).toBe(0)
    // Turning to a day, the view goes where most of its things show at once: a pin at midnight
    // does not take it from the morning's sessions, and of two even places the earlier wins.
    const day = [0, 7 * 60 + 30, 9 * 60, 10 * 60, 10 * 60 + 20, 11 * 60].map((top) => ({ top }))
    expect(openingMinute(day, [], null, 5 * 60)).toBe(6 * 60)
    expect(openingMinute([{ top: 60 }, { top: 14 * 60 }], [], null, 3 * 60)).toBe(0)
    expect(openingMinute([{ top: 0, carried: true }, { top: 13 * 60 }], [], null, 3 * 60)).toBe(12 * 60)
  })
})

describe('what a day holds', () => {
  it('shows an event that comes back on each of its days, at the same time where the clocks change, and one that was moved where it went', () => {
    const now = at(2027, 3, 12, 8)
    const w = world(now)
    w.run({ type: 'calendar/event-add', title: 'Standup', start: at(2027, 3, 12, 9, 30), end: at(2027, 3, 12, 9, 45), repeat: { every: 'day', n: 1 } })
    const id = w.s.calendar.events[0].id
    const seen = (d: number) => itemsOn(w.s, at(2027, 3, d), addDays(at(2027, 3, d), 1, TZ), now).flatMap((i) => (i.kind === 'event' ? [`${i.id === onId(id, `2027-03-${d}`)} ${timeLabel(i.start, TZ).replace(/\s/g, ' ')}`] : []))
    // The clocks go forward on the 14th.
    expect([12, 13, 14, 15].map(seen)).toEqual([['true 9:30 AM'], ['true 9:30 AM'], ['true 9:30 AM'], ['true 9:30 AM']])
    w.run({ type: 'calendar/event-update', id: onId(id, '2027-03-14'), patch: { start: at(2027, 3, 14, 16), end: at(2027, 3, 14, 16, 15) } })
    w.run({ type: 'calendar/event-delete', id: onId(id, '2027-03-13') })
    expect([12, 13, 14, 15].map(seen)).toEqual([['true 9:30 AM'], [], ['true 4:00 PM'], ['true 9:30 AM']])
  })

  it('shows the plan still ahead, your events and timed outside ones, and all-day ones apart', () => {
    const now = at(2026, 12, 19, 9)
    const w = world(now)
    w.run({ type: 'calendar/event-add', title: 'Dentist', start: at(2026, 12, 19, 15), end: at(2026, 12, 19, 16) })
    const [lease, notary] = w.s.entries
    const blocks: CalBlock[] = [
      { id: `${lease.id}#1`, entryId: lease.id, chunk: 1, of: 1, start: at(2026, 12, 19, 10), end: at(2026, 12, 19, 11), late: false, seq: 0, assumed: false },
      // Over already: the replan has not caught up with it.
      { id: `${notary.id}#1`, entryId: notary.id, chunk: 1, of: 1, start: at(2026, 12, 19, 8), end: at(2026, 12, 19, 8, 30), late: false, seq: 0, assumed: false },
    ]
    const s: MayorlyState = {
      ...w.s,
      calendar: {
        ...w.s.calendar,
        blocks,
        external: [
          { id: 'f:1:1', feedId: 'f', title: 'Standup', allDay: false, free: false, start: at(2026, 12, 19, 9, 30), end: at(2026, 12, 19, 9, 45) },
          { id: 'f:2:1', feedId: 'f', title: 'Holiday party', allDay: true, free: true, start: at(2026, 12, 19), end: at(2026, 12, 20) },
          { id: 'f:3:1', feedId: 'f', title: 'Tomorrow', allDay: false, free: false, start: at(2026, 12, 20, 9), end: at(2026, 12, 20, 10) },
        ],
      },
    }
    const day = at(2026, 12, 19)
    const next = addDays(day, 1, TZ)
    expect(itemsOn(s, day, next, now).map((i) => `${i.kind}:${i.kind === 'block' ? i.entry.title : i.kind === 'event' ? i.event.title : i.outside.title}`))
      .toEqual(['outside:Standup', 'block:Review the lease', 'event:Dentist'])
    expect(allDayOn(s, day, next).map((x) => x.title)).toEqual(['Holiday party'])
    // A cleared entry's block is not drawn either.
    w.run({ type: 'entry/complete', id: lease.id })
    expect(itemsOn({ ...w.s, calendar: { ...w.s.calendar, blocks } }, day, next, now).some((i) => i.kind === 'block')).toBe(false)
  })

  it('draws one entry’s sessions back to back as one, each part kept', () => {
    const now = at(2026, 12, 19, 9)
    const w = world(now)
    const [lease, notary] = w.s.entries
    const b = (entryId: string, chunk: number, h: number, m: number, len: number): CalBlock => ({
      id: `${entryId}#${chunk}`, entryId, chunk, of: 4, start: at(2026, 12, 19, h, m), end: at(2026, 12, 19, h, m) + len * MIN, late: chunk === 2, seq: 0, assumed: false,
    })
    const blocks = [b(lease.id, 1, 10, 0, 15), b(lease.id, 2, 10, 15, 15), b(lease.id, 3, 10, 30, 15), b(notary.id, 1, 10, 45, 15), b(lease.id, 4, 11, 30, 15)]
    const day = at(2026, 12, 19)
    const items = itemsOn({ ...w.s, calendar: { ...w.s.calendar, blocks } }, day, addDays(day, 1, TZ), now)
    const runs = items.flatMap((i) => (i.kind === 'block' ? [{ title: i.entry.title, start: i.start, end: i.end, parts: i.parts.map((p) => p.chunk), late: i.block.late, id: i.id }] : []))
    expect(runs).toEqual([
      // Three parts back to back are one thing, late because one part is; the notary straight after is its own.
      { title: 'Review the lease', start: at(2026, 12, 19, 10), end: at(2026, 12, 19, 10, 45), parts: [1, 2, 3], late: true, id: `${lease.id}#1` },
      { title: 'Call the notary', start: at(2026, 12, 19, 10, 45), end: at(2026, 12, 19, 11), parts: [1], late: false, id: `${notary.id}#1` },
      // A gap starts a new one.
      { title: 'Review the lease', start: at(2026, 12, 19, 11, 30), end: at(2026, 12, 19, 11, 45), parts: [4], late: false, id: `${lease.id}#4` },
    ])
  })

  it('names a pin, the clerk’s event and yours', () => {
    const w = world(at(2026, 12, 19, 9))
    const entryId = w.s.entries[0].id
    w.run({ type: 'calendar/event-add', title: 'Mine', start: at(2026, 12, 19, 15), end: at(2026, 12, 19, 16) })
    w.run({ type: 'calendar/event-add', title: 'Pinned', entryId, start: at(2026, 12, 19, 17), end: at(2026, 12, 19, 18) })
    w.run({ type: 'calendar/event-add', title: 'Clerk', origin: 'clerk', start: at(2026, 12, 19, 19), end: at(2026, 12, 19, 20) })
    // The clerk's placement for an entry is still the clerk's.
    w.run({ type: 'calendar/event-add', title: 'Placed', origin: 'clerk', entryId, start: at(2026, 12, 19, 21), end: at(2026, 12, 19, 22) })
    expect(w.s.calendar.events.map(eventKind)).toEqual(['yours', 'pin', 'clerk', 'clerk'])
  })

  it('finds birthdays by the calendar’s date of the day', () => {
    const ix = birthdayIndex({ mac: { at: 1, people: [{ name: 'Maya', month: 12, day: 19 }] } })
    expect(birthdaysFor(ix, at(2026, 12, 19), TZ)).toEqual(['Maya'])
    expect(birthdaysFor(ix, at(2026, 12, 20), TZ)).toEqual([])
  })

  it('tells what needs a decision from what only waits', () => {
    const now = at(2026, 12, 19, 9)
    const w = world(now)
    const [lease, notary] = w.s.entries
    w.run({ type: 'entry/update', id: notary.id, patch: { due: at(2026, 12, 20, 12) } })
    const s: MayorlyState = {
      ...w.s,
      calendar: {
        ...w.s.calendar,
        horizonEnd: at(2026, 12, 21),
        overflow: [
          { entryId: lease.id, kind: 'no-room', minutes: 60 },
          { entryId: notary.id, kind: 'no-room', minutes: 30 },
          { entryId: 'gone', kind: 'past-due', minutes: 10 },
        ],
      },
    }
    const t = troubles(s, now)
    expect(t.late.map((x) => x.entry.title)).toEqual(['Call the notary'])
    expect(t.waiting.map((x) => x.entry.title)).toEqual(['Review the lease'])
  })

  it('says work waits for work hours when none are left before its due or the plan ends', () => {
    const now = at(2026, 12, 19, 9)
    const w = world(now)
    const [lease, notary] = w.s.entries
    w.run({ type: 'entry/update', id: notary.id, patch: { due: at(2026, 12, 20, 12) } })
    const cal = w.s.settings.calendar
    const job = { ...cal, work: { ...cal.work, hours: cal.hours.map(() => [{ start: 9 * 60, end: 17 * 60 }]), tasks: 'inside' as const, ledgerIds: [lease.ledgerId!, notary.ledgerId!] } }
    const plan = (workTime: { start: number; end: number }[]): MayorlyState => ({
      ...w.s,
      settings: { ...w.s.settings, calendar: job },
      calendar: { ...w.s.calendar, horizonEnd: at(2026, 12, 21), workTime, overflow: [{ entryId: lease.id, kind: 'no-room', minutes: 60 }, { entryId: notary.id, kind: 'no-room', minutes: 30 }] },
    })
    // No work time left at all: both wait for work hours, the late one and the waiting one.
    const none = troubles(plan([{ start: at(2026, 12, 18, 9), end: at(2026, 12, 18, 17) }]), now)
    expect(none.late.map((t) => [t.entry.title, !!t.noWork])).toEqual([['Call the notary', true]])
    expect(none.waiting.map((t) => [t.entry.title, !!t.noWork])).toEqual([['Review the lease', true]])
    // Work time after the notary's due only: the lease has it before the plan ends, the notary none before its due.
    const after = troubles(plan([{ start: at(2026, 12, 20, 13), end: at(2026, 12, 20, 17) }]), now)
    expect(after.late.map((t) => !!t.noWork)).toEqual([true])
    expect(after.waiting.map((t) => !!t.noWork)).toEqual([false])
    // Planned around the blocked hours, as it is by itself, it waits for a longer plan like all else.
    const around = troubles({ ...plan([]), settings: { ...w.s.settings, calendar: { ...job, work: { ...job.work, tasks: 'around' } } } }, now)
    expect([...around.late, ...around.waiting].some((t) => t.noWork)).toBe(false)
    // With nothing blocked, nothing is work.
    const plain = troubles({ ...plan([]), settings: w.s.settings }, now)
    expect([...plain.late, ...plain.waiting].some((t) => t.noWork)).toBe(false)
  })

  it('keeps a block that ends past its due late after the planner stops saying so', () => {
    const now = at(2026, 12, 19, 9)
    const w = world(now)
    const [lease, notary] = w.s.entries
    w.run({ type: 'entry/update', id: lease.id, patch: { due: at(2026, 12, 19, 10) } })
    const block = (e: typeof lease, h: number, late: boolean): CalBlock => ({ id: `${e.id}#1`, entryId: e.id, chunk: 1, of: 1, start: at(2026, 12, 19, h), end: at(2026, 12, 19, h + 1), late, seq: 0, assumed: false })
    // The replan kept the late block where it was and no longer lists it as past its due.
    const s: MayorlyState = { ...w.s, calendar: { ...w.s.calendar, overflow: [], blocks: [block(lease, 11, true), block(notary, 12, false)] } }
    const t = troubles(s, now)
    expect(t.late.map((x) => [x.entry.title, x.kind, x.minutes])).toEqual([['Review the lease', 'past-due', 120]])
    // Once the block is behind us it is the replan's to move, not a warning.
    expect(troubles(s, at(2026, 12, 19, 13)).late).toEqual([])
    // Said once when the planner says it too.
    expect(troubles({ ...s, calendar: { ...s.calendar, overflow: [{ entryId: lease.id, kind: 'past-due', minutes: 120 }] } }, now).late).toHaveLength(1)
  })

  it('says how late in days past a day', () => {
    expect(lengthLabel(45 * MIN)).toBe('45m')
    expect(lengthLabel(23 * 60 * MIN + 59 * MIN)).toBe('23h 59m')
    expect(lengthLabel(DAY)).toBe('1 day')
    expect(lengthLabel((62 * 60 + 20) * MIN)).toBe('2 days 14h')
    expect(lengthLabel(47 * 60 * MIN + 40 * MIN)).toBe('2 days')
  })
})

describe('what was worked', () => {
  it('is called by its task, wherever that is by now, or by the ledger its time went to', () => {
    const t0 = at(2026, 12, 14, 9)
    const w = world(t0)
    const [lease, notary] = w.s.entries
    w.run({ type: 'desk/deploy', mode: 'pomodoro', entryId: lease.id })
    w.run({ type: 'desk/select', entryId: notary.id }, t0 + 20 * MIN)
    w.run({ type: 'desk/standDown' }, t0 + 40 * MIN)
    w.run({ type: 'ledger/create', id: 'garden', name: 'Garden', criterion: '', glyph: 'plant' })
    w.run({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: 'garden' }, t0 + 60 * MIN)
    w.run({ type: 'desk/standDown' }, t0 + 75 * MIN)
    w.run({ type: 'entry/complete', id: lease.id }, t0 + 80 * MIN)
    w.run({ type: 'entry/delete', id: notary.id }, t0 + 81 * MIN)
    const day = startOfDayIn(t0, TZ)
    const worked = workedDay(w.s, day, addDays(day, 1, TZ), t0 + 90 * MIN)
    expect(worked.map((x) => [x.start - t0, x.end - t0, workedOn(w.s, x)])).toEqual([
      [0, 20 * MIN, { title: 'Review the lease', opens: 'task' }],
      [20 * MIN, 40 * MIN, { title: 'Call the notary', opens: 'task' }],
      [60 * MIN, 75 * MIN, { title: 'Garden', opens: 'ledger' }],
    ])
    w.run({ type: 'trash/empty' }, t0 + 85 * MIN)
    w.run({ type: 'ledger/delete', id: 'garden' }, t0 + 86 * MIN)
    // Out of the trash for good, its time is its ledger's.
    expect(worked.map((x) => workedOn(w.s, x).opens)).toEqual(['task', 'ledger', null])
  })
})

describe('a new event', () => {
  it('starts at the next half hour today, at your hours another day, or where the day was tapped', () => {
    const w = world(at(2026, 12, 21, 9, 10))
    const monday = at(2026, 12, 21)
    expect(newEventTimes(monday, at(2026, 12, 21, 9, 10), TZ, w.s)).toEqual({ start: at(2026, 12, 21, 9, 30), end: at(2026, 12, 21, 10, 30) })
    expect(newEventTimes(monday, at(2026, 12, 21, 9, 30), TZ, w.s).start).toBe(at(2026, 12, 21, 10))
    // Late at night the next half hour is tomorrow's midnight.
    expect(newEventTimes(monday, at(2026, 12, 21, 23, 50), TZ, w.s).start).toBe(at(2026, 12, 22))
    // Tuesday has your hours from 9 (the default schedule); Sunday has none.
    expect(newEventTimes(at(2026, 12, 22), at(2026, 12, 21, 9, 10), TZ, w.s).start).toBe(at(2026, 12, 22, 9))
    expect(newEventTimes(at(2026, 12, 27), at(2026, 12, 21, 9, 10), TZ, w.s).start).toBe(at(2026, 12, 27, 9))
    expect(newEventTimes(monday, 0, TZ, w.s, 10 * 60 + 23).start).toBe(at(2026, 12, 21, 10, 15))
    expect(newEventTimes(monday, 0, TZ, w.s, DAY_MIN - 1).start).toBe(at(2026, 12, 21, 23, 45))
  })

  it('knows both times of the hour the clocks go back', () => {
    const first = at(2026, 11, 1, 1, 15)
    expect(instantsAt(TZ, 2026, 11, 1, 75)).toEqual([first, first + 60 * MIN])
    expect(instantsAt(TZ, 2026, 11, 1, 10 * 60)).toEqual([at(2026, 11, 1, 10)])
    // A time the clocks skip is the moment after the gap, once.
    expect(instantsAt(TZ, 2026, 3, 8, 150)).toEqual([at(2026, 3, 8, 3, 30)])
  })

  it('starts a tapped event in the repeated hour at the time still to come', () => {
    const w = world(at(2026, 10, 31, 9))
    const fall = at(2026, 11, 1)
    const first = at(2026, 11, 1, 1, 15)
    expect(newEventTimes(fall, at(2026, 10, 31, 9), TZ, w.s, 75)).toEqual({ start: first, end: first + 60 * MIN })
    // Ten minutes after the first 1:15, a tap at 1:15 means the second one.
    expect(newEventTimes(fall, first + 10 * MIN, TZ, w.s, 75).start).toBe(first + 60 * MIN)
  })

  it('reads the repeated hour back as it was filled, its end after its start', () => {
    const first = at(2026, 11, 1, 1, 15)
    const second = first + 60 * MIN
    // A tap at 1:15 the first time: an hour long, so it ends at 1:15 the second time.
    expect(toFields(second, TZ)).toEqual(toFields(first, TZ))
    expect(fromFields('2026-11-01', '01:15', TZ, first)).toBe(first)
    expect(fromFields('2026-11-01', '01:15', TZ, second, first)).toBe(second)
    // An event from 1:30 to 1:50 the second time keeps both where they were.
    const a = at(2026, 11, 1, 1, 30) + 60 * MIN
    const b = at(2026, 11, 1, 1, 50) + 60 * MIN
    expect(fromFields('2026-11-01', '01:30', TZ, a)).toBe(a)
    expect(fromFields('2026-11-01', '01:50', TZ, b, a)).toBe(b)
    // With nothing to go by, the first.
    expect(fromFields('2026-11-01', '01:30', TZ)).toBe(at(2026, 11, 1, 1, 30))
  })

  it('reads the form in the calendar zone, the day the clocks go back too', () => {
    const t = at(2026, 11, 1, 10, 45)
    expect(toFields(t, TZ)).toEqual({ date: '2026-11-01', time: '10:45' })
    expect(fromFields('2026-11-01', '10:45', TZ)).toBe(t)
    expect(fromFields('2026-03-08', '02:30', TZ)).toBe(at(2026, 3, 8, 3, 30))
    expect(fromFields('', '10:45', TZ)).toBeNull()
    expect(fromFields('2026-13-01', '10:45', TZ)).toBeNull()
    expect(fromFields('2026-11-01', '25:00', TZ)).toBeNull()
  })

  it('says what the reducer would refuse', () => {
    const t = at(2026, 12, 21, 9)
    expect(eventProblem('  ', t, t + 60 * MIN)).toBe('Give it a title')
    expect(eventProblem('Dentist', t, t)).toBe('It has to end after it starts')
    expect(eventProblem('Dentist', t, null)).toBe('Pick a start and an end')
    expect(eventProblem('Trip', t, t + DAY + MIN)).toBe('An event can be a day long at most')
    expect(eventProblem('Dentist', t, t + 60 * MIN)).toBeNull()
  })

  it('lands on the day it was asked for', () => {
    const day = at(2026, 3, 8)
    expect(atMinutes(day, 9 * 60, TZ)).toBe(at(2026, 3, 8, 9))
    expect(startOfDayIn(atMinutes(day, 23 * 60, TZ), TZ)).toBe(day)
  })
})

describe('Start now', () => {
  it('picks the entry from an idle desk', () => {
    const w = world(at(2026, 12, 19, 9))
    const id = w.s.entries[0].id
    expect(startEntry(w.s, id)).toEqual({ type: 'desk/select', entryId: id, ledgerId: w.s.ledgers[0].id })
    expect(startEntry(w.s, 'nobody')).toBeNull()
    w.run({ type: 'entry/complete', id })
    expect(startEntry(w.s, id)).toBeNull()
  })

  it('does nothing on a desk already running it, starts it when paused, and ends a rest before it', () => {
    const now = at(2026, 12, 19, 9)
    const w = world(now)
    const id = w.s.entries[0].id
    w.run({ type: 'desk/select', entryId: id, ledgerId: w.s.ledgers[0].id })
    expect(runningOn(w.s, id)).toBe(true)
    expect(startEntry(w.s, id)).toBeNull()
    w.run({ type: 'desk/pause' })
    expect(startEntry(w.s, id)).toEqual({ type: 'desk/resume' })
    w.run({ type: 'desk/resume' })
    // Past the end of focus: a rest, with the entry behind it.
    w.run({ type: 'desk/tick' }, now + 26 * MIN)
    expect(w.s.desk.block?.kind).toBe('rest')
    expect(runningOn(w.s, id)).toBe(false)
    expect(startEntry(w.s, id)).toEqual({ type: 'desk/skipRest' })
    // Its next block waiting for somebody.
    w.run({ type: 'settings/update', patch: { autoStartFocus: false } })
    w.run({ type: 'desk/tick' }, now + 31 * MIN)
    expect(w.s.desk).toMatchObject({ status: 'ready', block: { kind: 'focus' } })
    expect(startEntry(w.s, id)).toEqual({ type: 'desk/resume' })
  })

  it('switches back to a parked session rather than starting the entry afresh', () => {
    const w = world(at(2026, 12, 19, 9))
    const [a, b] = w.s.entries
    w.run({ type: 'desk/select', entryId: a.id, ledgerId: a.ledgerId })
    w.run({ type: 'desk/select', entryId: b.id, ledgerId: b.ledgerId })
    expect(startEntry(w.s, a.id)).toEqual({ type: 'desk/switch' })
  })
})

describe('the plan the phone makes', () => {
  it('places blocks the phone can show on the day', () => {
    const now = at(2026, 12, 21, 9)
    const w = world(now)
    w.run(replanAction(w.s, now) as Action)
    const day = at(2026, 12, 21)
    const items = itemsOn(w.s, day, addDays(day, 1, TZ), now)
    expect(items.filter((i) => i.kind === 'block').length).toBeGreaterThan(0)
    for (const p of layoutDay(items, day, addDays(day, 1, TZ), TZ)) {
      expect(p.top).toBeGreaterThanOrEqual(9 * 60)
      expect(p.bottom).toBeLessThanOrEqual(17 * 60)
    }
  })
})

describe('words and fields', () => {
  // In the language of the machine running the tests, as the phone writes them in the person's.
  // A time's AM or PM is held to it with a no-break space, as the calendar writes it.
  // As the labels write it: no line ends inside the date or inside the time, only between them.
  const DATE = ['weekday', 'era', 'year', 'month', 'day']
  const TIME = ['hour', 'minute', 'second', 'dayPeriod', 'timeZoneName']
  const inZone = (t: number, opts: Intl.DateTimeFormatOptions) => {
    const parts = new Intl.DateTimeFormat(undefined, { ...opts, timeZone: TZ }).formatToParts(t)
    const within = (a?: string, b?: string) => !!a && !!b && ((DATE.includes(a) && DATE.includes(b)) || (TIME.includes(a) && TIME.includes(b)))
    return parts.map((p, i) => (p.type === 'literal' && within(parts[i - 1]?.type, parts[i + 1]?.type) ? p.value.replace(/\s/g, '\u00a0') : p.value)).join('')
  }

  it('titles the month, with its year only outside this one', () => {
    const today = at(2026, 12, 19)
    // A title, set on a line of its own, so as the format writes it.
    const title = (t: number, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, { ...opts, timeZone: TZ }).format(t)
    expect(monthTitle(at(2026, 12, 28), today, TZ)).toBe(title(at(2026, 12, 28, 12), { month: 'long' }))
    expect(monthTitle(at(2027, 1, 2), today, TZ)).toBe(title(at(2027, 1, 2, 12), { month: 'long', year: 'numeric' }))
  })

  it('says when a thing is, with both days when it runs into another', () => {
    const range = (a: number, b: number) => `${inZone(a, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} to ${inZone(b, { hour: 'numeric', minute: '2-digit' })}`
    expect(whenLabel(at(2026, 12, 21, 9, 30), at(2026, 12, 21, 10, 15), TZ)).toBe(range(at(2026, 12, 21, 9, 30), at(2026, 12, 21, 10, 15)))
    // Ending at midnight is still the one day.
    expect(whenLabel(at(2026, 12, 21, 23), at(2026, 12, 22), TZ)).toBe(range(at(2026, 12, 21, 23), at(2026, 12, 22)))
    const across = whenLabel(at(2026, 12, 21, 23), at(2026, 12, 22, 1), TZ)
    expect(across).toContain(inZone(at(2026, 12, 22, 1), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))
  })

  it('never ends a line between a time and its AM or PM', () => {
    for (const label of [timeLabel(at(2026, 12, 21, 9, 30), TZ), whenLabel(at(2026, 12, 21, 9, 30), at(2026, 12, 21, 22), TZ)]) {
      expect(label).not.toMatch(/\d[ \u2009](AM|PM|am|pm)/)
    }
  })

  it('never ends a line inside a date: a toast breaks between the date and the time', () => {
    // Only a plain space may end a line; Mon, Dec 21 and 9:30 AM hold together.
    expect(dayTimeLabel(at(2026, 12, 21, 9, 30), TZ).split(' ')).toEqual([expect.stringMatching(/^Mon,\u00a0Dec\u00a021,$/), expect.stringMatching(/^9:30\u00a0AM$/)])
    const across = rangeLabel(at(2026, 12, 21, 23), at(2026, 12, 22, 1), TZ)
    expect(across.split(' ')).toEqual(['Mon,\u00a0Dec\u00a021,', '11:00\u00a0PM', 'to', 'Tue,\u00a0Dec\u00a022,', '1:00\u00a0AM'])
  })

  it('knows the two moments a time the clocks show twice stands for', () => {
    const first = at(2026, 11, 1, 1, 30) // the first 1:30 AM, CDT
    const both = bothAt(first, TZ)
    expect(both).not.toBeNull()
    expect(both![1] - both![0]).toBe(60 * MIN)
    expect(both).toContain(first)
    expect(bothAt(both![1], TZ)).toEqual(both)
    expect([zoneAt(both![0], TZ), zoneAt(both![1], TZ)]).toEqual(['CDT', 'CST'])
    // Said as the clocks show it, the same for both, while the time label tells them apart.
    expect(wallTimeLabel(both![0], TZ)).toBe(wallTimeLabel(both![1], TZ))
    expect(wallTimeLabel(both![0], TZ)).not.toMatch(/C[DS]T/)
    expect(timeLabel(both![0], TZ)).not.toBe(timeLabel(both![1], TZ))
    // Any other time is one moment.
    expect(bothAt(at(2026, 11, 1, 3), TZ)).toBeNull()
    expect(bothAt(at(2026, 3, 8, 3, 30), TZ)).toBeNull()
  })

  it('names a zone as people say it', () => {
    expect(zoneName('America/New_York')).toBe('New York')
    expect(zoneName('America/Argentina/Buenos_Aires')).toBe('Buenos Aires')
    expect(zoneName('UTC')).toBe('UTC')
  })

  it('names the weekdays Sunday first, as the hours are kept', () => {
    // 20 December 2026 is a Sunday.
    expect(weekdayNames()).toEqual(Array.from({ length: 7 }, (_, i) => inZone(at(2026, 12, 20 + i, 12), { weekday: 'short' })))
  })

  it('reads and writes a time field', () => {
    expect(hhmm(0)).toBe('00:00')
    expect(hhmm(9 * 60 + 5)).toBe('09:05')
    expect(hhmm(DAY_MIN)).toBe('23:59')
    expect(minutesOf('16:30')).toBe(990)
    expect(minutesOf('7:05')).toBe(425)
    expect(minutesOf('24:00')).toBeNaN()
    expect(minutesOf('')).toBeNaN()
  })
})
