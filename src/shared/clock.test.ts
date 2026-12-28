import { afterEach, describe, expect, it } from 'vitest'
import { clockText, dayTime, dueText, fromText, sayLike, titleSaid, whenLine, zonedEpoch } from '../core/index'
import { DEFAULT_SETTINGS } from '../core/seed'
import type { Settings, WeekBegins } from '../core/model'
import { byLocale, dayBefore, macLocale, macSays, waysOf, windowsSays } from './clock'

const set = (clock: Settings['clock'], weekBegins: WeekBegins = 'system') => ({ clock, calendar: { ...DEFAULT_SETTINGS.calendar, weekBegins } })
import { firstWeekday, rangeLabel, timeLabel } from './daylayout'

const TZ = 'Europe/Berlin'
const at = (d: number, h: number, m = 0) => zonedEpoch(TZ, 2026, 3, d, h * 60 + m)
afterEach(() => sayLike({ h24: false, dayFirst: false, firstDay: null }))

describe('what a system says', () => {
  it('goes by the region where nobody asked the system', () => {
    expect(byLocale('en-US')).toEqual({ h24: false, dayFirst: false, firstDay: 0 })
    expect(byLocale('en-GB')).toEqual({ h24: true, dayFirst: true, firstDay: 1 })
    expect(byLocale('en-AU')).toEqual({ h24: false, dayFirst: true, firstDay: 1 })
    expect(byLocale('ja-JP')).toEqual({ h24: true, dayFirst: false, firstDay: 0 })
    expect(byLocale('no such place')).toEqual({ h24: false, dayFirst: false, firstDay: 0 })
  })

  it('takes the setting before the system, and the system before the region', () => {
    expect(waysOf(null, set('system'), 'en-US')).toEqual({ h24: false, dayFirst: false, firstDay: 0 })
    expect(waysOf({ h24: true, firstDay: 1 }, set('system'), 'en-US')).toEqual({ h24: true, dayFirst: false, firstDay: 1 })
    expect(waysOf({ h24: true }, set('12'), 'de-DE')).toEqual({ h24: false, dayFirst: true, firstDay: 1 })
    expect(waysOf(null, set('24'), 'en-US').h24).toBe(true)
    // The day a week begins on, chosen, beats the system and the region.
    expect([set('system', 'sunday'), set('system', 'monday'), set('system', 'saturday')].map((x) => waysOf({ firstDay: 3 }, x, 'de-DE').firstDay)).toEqual([0, 1, 6])
  })

  it('reads a Mac: its region, its 24-Hour Time, its first day and its own order of a date', () => {
    expect(macLocale('en_US')).toBe('en-US')
    expect(macLocale('en_US@rg=dezzzz')).toBe('en-DE')
    expect(macLocale('zh-Hans_CN')).toBe('zh-Hans-CN')
    expect(macLocale('zh_Hans_CN')).toBe('zh-Hans-CN')
    expect(macLocale('en@currency=EUR;rg=gbzzzz')).toBe('en-GB')
    expect(macLocale(null)).toBeNull()
    const mac = (x: Partial<Parameters<typeof macSays>[0]>) => macSays({ locale: 'en-US', force24: false, force12: false, first: null, short: null, ...x })
    expect(mac({})).toEqual({ h24: false, dayFirst: false, firstDay: 0 })
    expect(mac({ force24: true, first: { gregorian: 2 } })).toEqual({ h24: true, dayFirst: false, firstDay: 1 })
    expect(mac({ locale: 'de-DE', force12: true })).toEqual({ h24: false, dayFirst: true, firstDay: 1 })
    expect(mac({ short: { 1: 'dd/MM/y' } })).toEqual({ h24: false, dayFirst: true, firstDay: 0 })
    expect(mac({ locale: null, first: { gregorian: 9 } })).toEqual({})
  })

  it('reads Windows as its registry prints it', () => {
    const out = '\r\nHKEY_CURRENT_USER\\Control Panel\\International\r\n    iFirstDayOfWeek    REG_SZ    0\r\n    sShortDate    REG_SZ    dd.MM.yyyy\r\n    sShortTime    REG_SZ    HH:mm\r\n'
    expect(windowsSays(out)).toEqual({ h24: true, dayFirst: true, firstDay: 1 })
    expect(windowsSays('    iFirstDayOfWeek    REG_SZ    6\n    sShortDate    REG_SZ    M/d/yyyy\n    sShortTime    REG_SZ    h:mm tt\n')).toEqual({ h24: false, dayFirst: false, firstDay: 0 })
    expect(windowsSays('')).toEqual({})
    expect(dayBefore('y-MM-dd')).toBe(false)
  })
})

describe('what is said by it', () => {
  it('says a time of day either way, and the usual one until it is told', () => {
    expect([dayTime(0), dayTime(1020), dayTime(1050), dayTime(720), dayTime(540, true)]).toEqual(['12 AM', '5 PM', '5:30 PM', '12 PM', '9:00 AM'])
    sayLike({ h24: true })
    expect([dayTime(0), dayTime(1020), dayTime(1050), dayTime(720), dayTime(540, true)]).toEqual(['00:00', '17:00', '17:30', '12:00', '09:00'])
    expect(clockText(at(4, 17), TZ)).toBe('17:00')
    expect(timeLabel(at(4, 9), TZ)).toBe('09:00')
    expect(rangeLabel(at(4, 9), at(4, 17, 30), TZ)).not.toMatch(/AM|PM/)
  })

  it('says a due and a day it may begin in the same clock, and midnight as the day alone', () => {
    const now = at(2, 9)
    expect(dueText(at(2, 17), now, TZ).text).toBe('today 5 PM')
    expect(fromText(at(4, 0), now, TZ)).toBe('Wed')
    sayLike({ h24: true })
    expect(dueText(at(2, 17), now, TZ).text).toBe('today 17:00')
    expect(fromText(at(4, 0), now, TZ)).toBe('Wed')
    expect(fromText(at(4, 8), now, TZ)).toBe('Wed 08:00')
  })

  it('writes a task down in one way whatever the clock, so that every device reads it back the same', () => {
    sayLike({ h24: true, dayFirst: true })
    const now = at(2, 9)
    const said = titleSaid({ title: 'send the form', due: at(4, 17), notBefore: null, repeat: null }, now, TZ)
    expect(said).toBe('send the form by Wednesday at 5 PM')
    expect(whenLine(said, now, TZ)).toMatchObject({ title: 'send the form', due: at(4, 17) })
  })

  it('reads a day in digits in the order they are written in here, and any time as ever', () => {
    const now = at(2, 9)
    expect(whenLine('dentist on 4/3 at 17:00', now, TZ).due).toBe(zonedEpoch(TZ, 2026, 4, 3, 17 * 60))
    expect(whenLine('dentist 17:00', now, TZ).due).toBeUndefined()
    sayLike({ dayFirst: true, h24: true })
    expect(whenLine('dentist 4/3 17:00', now, TZ).due).toBe(at(4, 17))
    expect(whenLine('dentist 17:00', now, TZ).due).toBe(at(2, 17))
    expect(whenLine('dentist 4/3 5pm', now, TZ).due).toBe(at(4, 17))
    // Where the other way is the only one that can be meant.
    expect(whenLine('dentist 3/14 5 PM', now, TZ).due).toBe(at(14, 17))
    expect(whenLine('dentist 14/3 5 PM', now, TZ).due).toBe(at(14, 17))
  })

  it('begins the week where the system does, and where a language is asked about as that has it', () => {
    sayLike({ firstDay: 6 })
    expect(firstWeekday()).toBe(6)
    expect(firstWeekday('en-US')).toBe(0)
  })
})
