import { describe, expect, it } from 'vitest'
import { calendarsOf, eventsOf, refusal, sameCalendar } from './gcal'

describe('a Google account read with a sign-in', () => {
  it('lists its calendars, theirs first, and reads by itself those shown in Google Calendar that are theirs', () => {
    const list = calendarsOf([
      { id: 'holidays#holiday@group.v.calendar.google.com', summary: 'Holidays', selected: true, accessRole: 'reader' },
      { id: 'club@group.calendar.google.com', summary: 'Climbing club', selected: true, accessRole: 'reader' },
      { id: 'fam@group.calendar.google.com', summary: 'Family', summaryOverride: 'Home', selected: true, accessRole: 'writer' },
      { id: 'old@group.calendar.google.com', summary: 'Old', accessRole: 'owner' },
      { id: 'dana@example.com', summary: 'dana@example.com', primary: true, accessRole: 'owner' },
      { id: 'gone@x', deleted: true },
      null,
    ])
    expect(list.map((c) => [c.name, c.picked])).toEqual([['dana@example.com', true], ['Home', true], ['Climbing club', false], ['Old', false]])
    expect(calendarsOf(undefined)).toEqual([])
  })

  it('takes the times of what is on, and leaves out what takes none', () => {
    const at = (h: number) => `2026-12-28T${String(h).padStart(2, '0')}:00:00-05:00`
    const items = [
      { id: 'b_2', status: 'confirmed', summary: 'Review', start: { dateTime: at(15) }, end: { dateTime: at(16) }, attendees: [{ self: true, responseStatus: 'accepted' }] },
      { id: 'a_1', summary: ' Dentist ', start: { dateTime: at(9) }, end: { dateTime: at(10) } },
      { id: 'c', summary: 'Not going', start: { dateTime: at(11) }, end: { dateTime: at(12) }, attendees: [{ self: true, responseStatus: 'declined' }] },
      { id: 'd', summary: 'Nobody else comes', start: { dateTime: at(12) }, end: { dateTime: at(13) }, attendees: [{ responseStatus: 'declined' }], transparency: 'transparent' },
      { id: 'e', status: 'cancelled' },
      { id: 'f', eventType: 'workingLocation', summary: 'Home', start: { date: '2026-12-28' }, end: { date: '2026-12-29' } },
      { id: 'g', summary: 'Trip', start: { date: '2026-12-29' }, end: { date: '2026-12-31' } },
      { id: 'h', start: { dateTime: at(17) }, end: { dateTime: at(18) } },
    ]
    const seen = eventsOf(items, 'f1', true)
    expect(seen.map((e) => [e.title, e.free, e.allDay])).toEqual([['Dentist', false, false], ['Nobody else comes', true, false], ['Review', false, false], ['Busy', false, false], ['Trip', false, true]])
    expect(seen[0].id).toBe(`f1:a_1:${Date.parse(at(9))}`)
    // A day is a day here, whatever the clocks do.
    expect([seen[4].start, seen[4].end]).toEqual([new Date(2026, 11, 29).getTime(), new Date(2026, 11, 31).getTime()])
    expect(eventsOf(items, 'f1', false).every((e) => e.title === 'Busy')).toBe(true)
  })

  it('knows a secret address of the same calendar', () => {
    const url = 'https://calendar.google.com/calendar/ical/dana%40example.com/private-abc/basic.ics'
    expect([sameCalendar(url, 'Dana@example.com'), sameCalendar(url, 'fam@group.calendar.google.com'), sameCalendar('https://outlook.office365.com/x.ics', 'dana@example.com')]).toEqual([true, false, false])
  })

  it('says what is wrong, and what mends it', () => {
    expect(refusal(400, { error: 'invalid_grant' })).toMatchObject({ again: true, fix: null })
    const off = refusal(403, { error: { code: 403, message: 'Google Calendar API has not been used in project 12 before or it is disabled.', errors: [{ reason: 'accessNotConfigured' }], details: [{ reason: 'SERVICE_DISABLED', metadata: { activationUrl: 'https://console.developers.google.com/apis/api/calendar-json.googleapis.com/overview?project=12' } }] } })
    expect(off).toMatchObject({ again: false, fix: 'https://console.developers.google.com/apis/api/calendar-json.googleapis.com/overview?project=12' })
    // Only a page of Google's own is ever opened.
    expect(refusal(403, { error: { message: 'Visit https://evil.example/x', errors: [{ reason: 'accessNotConfigured' }] } }).fix).toBeNull()
    expect(refusal(503, null)).toMatchObject({ says: 'Google answered 503; keeping the last read.', again: false })
  })
})
