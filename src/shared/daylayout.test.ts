import { describe, expect, it } from 'vitest'
import { firstRunState, reduce, type Action, type MayorlyState, type Segment } from '@core/index'
import {
  addDays, DAY, DAY_MIN, firstWeekday, layoutDay, MIN, minuteOn, timeOn, troubleWords, troubles, wallMinutes, weekDays, weekStart, workedDay, workedMs,
} from './daylayout'
import { wallClock, zonedEpoch } from './windows'

// What the week on a computer adds to the day the phone lays out (whose own tests are in src/phone/calendar.test.ts, by
// the same functions): the weekday it begins on, a place under the pointer as a moment, and what was worked. In a zone
// whose clocks change (Chicago: 8 March and 1 November 2026), whatever zone runs the tests.

const TZ = 'America/Chicago'
const at = (y: number, m: number, d: number, h = 0, mi = 0) => zonedEpoch(TZ, y, m, d, h * 60 + mi)

function world(now: number) {
  let n = 0
  const ctx = { now, newId: () => `id-${++n}`, random: () => 0.5, device: 'mac' }
  let s = firstRunState(now, ctx.newId)
  const run = (a: Action, t = now) => (s = reduce(s, a, { ...ctx, now: t }).state)
  run({ type: 'settings/update', patch: { calendar: { ...s.settings.calendar, tz: TZ } } })
  run({ type: 'ledger/create', name: 'Home', criterion: 'The house and the plants', glyph: 'house' })
  run({ type: 'entry/add', title: 'Water the ferns', ledgerId: s.ledgers[0].id, estimateMin: 60 })
  run({ type: 'entry/add', title: 'Do the dishes', ledgerId: s.ledgers[0].id, estimateMin: 30 })
  return { get s() { return s }, run }
}

describe('the week', () => {
  it('begins on the weekday it is told to, across both clock changes', () => {
    for (const day of [at(2026, 3, 11), at(2026, 3, 8), at(2026, 11, 4), at(2026, 12, 31)]) {
      for (let first = 0; first < 7; first++) {
        const start = weekStart(day, TZ, first)
        const days = weekDays(start, TZ)
        expect(wallClock(start + DAY / 2, TZ).weekday).toBe(first)
        expect(days).toContain(day)
        days.forEach((d) => expect(wallMinutes(d, TZ)).toBe(0))
      }
    }
    expect(weekStart(at(2026, 3, 11), TZ)).toBe(at(2026, 3, 8))
  })

  it('begins where the language and region say, and on Sunday where nothing does', () => {
    const says = !!(new Intl.Locale('de-DE') as { getWeekInfo?: unknown; weekInfo?: unknown }).getWeekInfo || !!(new Intl.Locale('de-DE') as { weekInfo?: unknown }).weekInfo
    if (says) {
      expect(firstWeekday('de-DE')).toBe(1)
      expect(firstWeekday('en-US')).toBe(0)
      expect(firstWeekday('ar-EG')).toBe(6)
    }
    expect(firstWeekday('not a language')).toBe(0)
    expect(firstWeekday()).toBeGreaterThanOrEqual(0)
    expect(firstWeekday()).toBeLessThan(7)
  })
})

describe('a place under the pointer', () => {
  it('is the moment written on its line, the days the clocks change too', () => {
    for (const day of [at(2026, 3, 8), at(2026, 7, 1), at(2026, 11, 1)]) {
      const next = addDays(day, 1, TZ)
      for (const m of [4 * 60, 9 * 60 + 15, 17 * 60 + 45, 23 * 60 + 45]) {
        const t = timeOn(day, m, TZ)
        expect(wallMinutes(t, TZ)).toBe(m)
        expect(minuteOn(t, day, next, TZ)).toBe(m)
      }
      expect(timeOn(day, 0, TZ)).toBe(day)
      expect(timeOn(day, DAY_MIN, TZ)).toBe(next)
      // Held by its middle over the top of the day, a thing begins the evening before.
      expect(timeOn(day, -30, TZ)).toBe(zonedEpoch(TZ, wallClock(day, TZ).y, wallClock(day, TZ).m, wallClock(day, TZ).d - 1, 23 * 60 + 30))
    }
  })

  it('in the hour the clocks show twice is the one nearest where the thing was', () => {
    const day = at(2026, 11, 1)
    const once = timeOn(day, 90, TZ)
    expect(timeOn(day, 90, TZ, once + 3 * 60 * MIN)).toBe(once + 60 * MIN)
    expect(timeOn(day, 90, TZ, day)).toBe(once)
  })
})

describe('side by side', () => {
  it('stands a session, an event and outside busy time beside each other where they overlap, and lets a neighbour keep the whole day', () => {
    const day = at(2026, 6, 3)
    const put = (id: string, from: number, to: number) => ({ id, start: day + from * MIN, end: day + to * MIN })
    const rows = layoutDay([put('session', 540, 600), put('event', 570, 630), put('outside', 540, 660), put('after', 660, 700)], day, addDays(day, 1, TZ), TZ)
    const by = Object.fromEntries(rows.map((r) => [r.item.id, r]))
    expect([by.session, by.event, by.outside].map((r) => r.cols)).toEqual([3, 3, 3])
    expect(new Set([by.session, by.event, by.outside].map((r) => r.col)).size).toBe(3)
    expect(by.after).toMatchObject({ col: 0, cols: 1 })
  })

  it('puts the earlier of two that share the hour the clocks go back over on the left, whatever they are called', () => {
    const day = at(2026, 11, 1)
    const half = (id: string, from: number) => ({ id, start: day + from * MIN, end: day + (from + 30) * MIN })
    const rows = layoutDay([half('a', 150), half('b', 90)], day, addDays(day, 1, TZ), TZ)
    expect(rows.map((r) => [r.item.id, r.top, r.col])).toEqual([['b', 90, 0], ['a', 90, 1]])
  })
})

describe('what was worked', () => {
  const day = at(2026, 6, 3)
  const next = addDays(day, 1, TZ)
  const seg = (id: string, from: number, to: number | null, on: Partial<Segment>): Segment => ({ id, sittingId: 's', kind: 'focus', entryId: null, leisureId: null, ledgerId: null, start: day + from * MIN, end: to === null ? null : day + to * MIN, ...on } as Segment)
  const withLog = (s: MayorlyState, segments: Segment[]): MayorlyState => ({ ...structuredClone(s), segments })

  it('is the desk day by day: rests and the couch left out, a moment between two runs of one thing closed', () => {
    const w = world(day)
    const [a, b] = w.s.entries.map((e) => e.id)
    const s = withLog(w.s, [
      seg('1', 540, 565, { entryId: a }),
      seg('r', 565, 570, { kind: 'rest' }),
      seg('2', 570, 580, { entryId: a }),
      seg('3', 580.5, 595, { entryId: a }),
      seg('4', 595, 595.5, { entryId: b }),
      seg('5', 600, 630, { entryId: b }),
      seg('c', 640, 700, { kind: 'leisure', leisureId: 'x' }),
      seg('6', 23 * 60, 25 * 60, { ledgerId: w.s.ledgers[0].id }),
    ])
    const list = workedDay(s, day, next, next + DAY)
    expect(list.map((x) => [x.id, x.entryId, (x.start - day) / MIN, (x.end - day) / MIN])).toEqual([
      ['1', a, 540, 565], ['2', a, 570, 595], ['5', b, 600, 630], ['6', null, 23 * 60, 25 * 60],
    ])
    // Past midnight only what fell on the day counts for it, and the rest for the next.
    expect(workedMs(list, day, next)).toBe((25 + 25 + 30 + 60) * MIN)
    expect(workedMs(workedDay(s, next, addDays(next, 1, TZ), next + DAY), next, addDays(next, 1, TZ))).toBe(60 * MIN)
    expect(workedDay(s, addDays(day, -1, TZ), day, next)).toEqual([])
  })

  it('runs up to now where the desk still does', () => {
    const w = world(at(2026, 6, 3, 9))
    const id = w.s.entries[0].id
    w.run({ type: 'desk/deploy', mode: 'pomodoro', entryId: id }, at(2026, 6, 3, 9))
    const now = at(2026, 6, 3, 9, 12)
    expect(workedDay(w.s, day, next, now)).toMatchObject([{ entryId: id, start: at(2026, 6, 3, 9), end: now }])
  })
})

describe('what the plan could not do, in words', () => {
  it('says what is wrong and by how much, with the day it was due', () => {
    const w = world(at(2026, 6, 3, 9))
    const e = w.s.entries[0]
    const t = { entryId: e.id, minutes: 90, entry: e }
    expect(troubleWords({ ...t, kind: 'past-due' }, true, 'Fri 5 PM')).toBe('Finishes 1h 30m past its due, Fri 5 PM')
    expect(troubleWords({ ...t, kind: 'no-room' }, true, null)).toBe('No room before its due: 1h 30m still to place')
    expect(troubleWords({ ...t, kind: 'no-room' }, false, null)).toBe('1h 30m still to place')
    expect(troubleWords({ ...t, kind: 'no-room', noWork: true }, false, null)).toBe('No blocked hours before the plan ends: 1h 30m still to place')
    expect(troubles(w.s, at(2026, 6, 3, 9))).toEqual({ late: [], waiting: [] })
  })
})
