import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { expandIcs, parseIcs } from './ics'

// A day the clocks change is 23 or 25 hours long. node-ical gives an all-day event's days as local
// midnights, so this file runs in a zone with a clock change, whatever zone runs the tests.
const zone = process.env.TZ
beforeAll(() => {
  process.env.TZ = 'America/Chicago'
})
afterAll(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

const series = (start: string, end: string) => `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:gym-day
SUMMARY:Gym day
DTSTART;VALUE=DATE:${start}
DTEND;VALUE=DATE:${end}
RRULE:FREQ=WEEKLY;BYDAY=SU;COUNT=6
END:VEVENT
END:VCALENDAR`

const local = (t: number) => {
  const d = new Date(t)
  return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

describe('an all-day series across a clock change', () => {
  it('ends each day at midnight, so the day after a short day does not show it too', () => {
    expect(new Date(2026, 2, 9).getTime() - new Date(2026, 2, 8).getTime()).toBe(23 * 3_600_000)
    const evs = expandIcs(parseIcs(series('20260301', '20260302')), 'f', Date.UTC(2026, 1, 20), Date.UTC(2026, 3, 30), true)
    expect(evs.map((e) => `${local(e.start)} to ${local(e.end)}`)).toEqual([
      '3/1 0:00 to 3/2 0:00',
      '3/8 0:00 to 3/9 0:00',
      '3/15 0:00 to 3/16 0:00',
      '3/22 0:00 to 3/23 0:00',
      '3/29 0:00 to 3/30 0:00',
      '4/5 0:00 to 4/6 0:00',
    ])
    expect(evs.every((e) => e.allDay)).toBe(true)
  })
  it('keeps a series of days whole across the long day in November', () => {
    const evs = expandIcs(parseIcs(series('20261025', '20261027')), 'f', Date.UTC(2026, 9, 20), Date.UTC(2026, 11, 10), true)
    expect(evs.map((e) => `${local(e.start)} to ${local(e.end)}`).slice(0, 3)).toEqual(['10/25 0:00 to 10/27 0:00', '11/1 0:00 to 11/3 0:00', '11/8 0:00 to 11/10 0:00'])
  })
})
