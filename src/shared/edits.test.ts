import { describe, expect, it } from 'vitest'
import { parseTime } from './edits'

describe('a time an agent writes', () => {
  it('is by the clock of the zone, and by its own offset where it has one', () => {
    const tz = 'America/Chicago'
    expect(parseTime('2026-12-30T17:00', tz)).toBe(Date.UTC(2026, 11, 30, 23, 0))
    expect(parseTime('2026-12-30T17:00Z', tz)).toBe(Date.UTC(2026, 11, 30, 17, 0))
    expect(parseTime('2026-12-30 17:00:30+02:00', tz)).toBe(Date.UTC(2026, 11, 30, 15, 0, 30))
  })
  it('is the start of a day alone, or its end where that is meant', () => {
    expect(parseTime('2026-12-30', 'UTC')).toBe(Date.UTC(2026, 11, 30))
    expect(parseTime('2026-12-30', 'UTC', 'end')).toBe(Date.UTC(2026, 11, 30, 23, 59))
    for (const no of ['2026-02-30', '2026-12-30T25:00', 'friday']) expect(() => parseTime(no, 'UTC')).toThrow()
  })
})
