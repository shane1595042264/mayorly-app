import { describe, expect, it } from 'vitest'
import { emptyState, lastDays, startOfDay, todayFrom, zonedEpoch } from './index'

// Today is the account's: a computer in another zone means the same day as the calendar and the phone.

const s = (tz: string) => {
  const x = emptyState()
  x.settings.calendar.tz = tz
  return x
}

describe('today', () => {
  it('begins by the account\'s zone, wherever the computer is', () => {
    // Ten in the evening in New York is noon of the next day in Tokyo.
    const now = zonedEpoch('America/New_York', 2026, 12, 28, 22 * 60)
    expect(todayFrom(s('America/New_York'), now)).toBe(zonedEpoch('America/New_York', 2026, 12, 28, 0))
    expect(todayFrom(s('Asia/Tokyo'), now)).toBe(zonedEpoch('Asia/Tokyo', 2026, 12, 29, 0))
    expect(todayFrom(s(''), now)).toBe(startOfDay(now))
  })
  it('has the days before it whole, over a change of the clocks too', () => {
    const tz = 'America/New_York'
    // The clocks went back on Sunday, November 1, a day of 25 hours.
    const days = lastDays(s(tz), zonedEpoch(tz, 2026, 11, 3, 12 * 60), 4).map((x) => x.day)
    expect(days).toEqual([[10, 31], [11, 1], [11, 2], [11, 3]].map(([m, d]) => zonedEpoch(tz, 2026, m, d, 0)))
  })
})
