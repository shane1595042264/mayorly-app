import { describe, expect, it } from 'vitest'
import { bothWays, comesAgain, dateOf, dayFirstOf, everyOf, minutesOf, realZone, ruleOf, timeOf } from './dates'

/** A Monday. */
const how = { today: '2026-12-28', tz: 'America/Chicago' }
const said = (text: string, more = {}) => ((w) => w && [w.day, w.min, w.zone])(dateOf(text, { ...how, ...more }))

describe('a day out of a file', () => {
  it('is read however it is written', () => {
    const is: [string, string, number | null, (string | null)?, object?][] = [
      ['2026-12-30', '2026-12-30', null], ['2026/12/30', '2026-12-30', null], ['20261230', '2026-12-30', null], ['2026-12-30 14:05', '2026-12-30', 845], ['2026-12-30T14:05:00', '2026-12-30', 845],
      ['2026-12-30T14:05:00.000Z', '2026-12-30', 845, 'UTC'], ['2026-12-30T14:05:00+0000', '2026-12-30', 845, 'UTC'], ['2026-12-30T14:05:00-06:00', '2026-12-30', 1205, 'UTC'], ['20261230T140500Z', '2026-12-30', 845, 'UTC'], ['20261230T140500', '2026-12-30', 845],
      ['12/30/2026', '2026-12-30', null], ['30/12/2026', '2026-12-30', null], ['30.12.2026', '2026-12-30', null], ['1/2/27', '2027-01-02', null], ['1/2/27', '2027-02-01', null, null, { dayFirst: true }], ['12/30/2026, 2:05 PM', '2026-12-30', 845], ['12/30/2026 2pm', '2026-12-30', 840],
      ['Dec 30 2026', '2026-12-30', null], ['December 30, 2026 2:05 PM', '2026-12-30', 845], ['30 Dec', '2026-12-30', null], ['Wed, 30 Dec 2026 at 14:05', '2026-12-30', 845], ['30. Dezember 2026', '2026-12-30', null], ['30 de diciembre de 2026', '2026-12-30', null], ['30 d\u00e9cembre 2026', '2026-12-30', null],
      ['2026\u5e7412\u670830\u65e5', '2026-12-30', null], ['12\u670830\u65e5 \u4e0b\u53482:05', '2026-12-30', 845], ['tomorrow', '2026-12-29', null], ['tomorrow at 9am', '2026-12-29', 540], ['\u660e\u5929', '2026-12-29', null], ['next friday', '2027-01-01', null],
    ]
    for (const [text, day, min, zone = null, more] of is) expect(said(text, more), text).toEqual([day, min, zone])
  })
  it('without its year is the nearest one', () => {
    expect(said('Jan 3')![0]).toBe('2027-01-03')
    expect(said('Nov 30')![0]).toBe('2026-11-30')
  })
  it('is nothing where there is none', () => {
    for (const x of ['', 'no date', '2026-13-40', '31/31/2026', 'Ferns', '12', 'every Monday']) expect(dateOf(x, how), x).toBeNull()
  })
  it('knows which way round a file has them', () => {
    expect(dayFirstOf(['1/2/2026', '30/12/2026'])).toBe(true)
    expect(dayFirstOf(['1/2/2026 10:00', '12/30/2026'])).toBe(false)
    expect(bothWays(['1/2/2026', '3/4/2026'])).toBe(true)
    expect(bothWays(['2026-12-30', ''])).toBe(false)
  })
  it('reads times and nothing that is none', () => {
    expect(['14:00', '2pm', '2:30 p.m.', '12am', '12 pm', '\u4e0a\u53489:15', 'at 9:00'].map(timeOf)).toEqual([840, 840, 870, 0, 720, 555, 540])
    expect(['9', '25:00', '14:75', 'noon', '13pm'].map(timeOf)).toEqual([null, null, null, null, null])
  })
  it('takes only a zone there is', () => {
    expect(realZone('Europe/Berlin')).toBe('Europe/Berlin')
    expect(realZone('Pacific Time (US & Canada)')).toBeNull()
    expect(realZone('')).toBeNull()
  })
})

describe('what comes again', () => {
  it('is read out of a rule, in words and as a chore repeats', () => {
    const rule = (text: string) => ((r) => r && [r.words, r.as])(ruleOf(text, '2026-12-30', how.today))
    expect(rule('FREQ=DAILY')).toEqual(['every day', { every: 'day', n: 1 }])
    expect(rule('RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH')).toEqual(['every other week on Mon and Thu', { every: 'week', n: 2, days: [1, 4] }])
    expect(rule('RRULE:FREQ=WEEKLY;INTERVAL=1')).toEqual(['every Wednesday', { every: 'week', n: 1, days: [3] }])
    expect(rule('FREQ=MONTHLY;BYMONTHDAY=-1')).toEqual(['every month on the last day', { every: 'month', n: 1, day: 31 }])
    expect(rule('FREQ=YEARLY')).toEqual(['every year', { every: 'month', n: 12, day: 30 }])
  })
  it('stays words where no chore can do it', () => {
    const rule = (text: string) => ruleOf(text, '2026-12-30', how.today)
    expect(rule('FREQ=MONTHLY;BYDAY=1MO')).toEqual({ words: 'every month on the first Monday', as: null })
    expect(rule('FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1')).toEqual({ words: 'every month on the last Friday', as: null })
    expect(rule('FREQ=DAILY;COUNT=10')).toEqual({ words: 'every day, 10 times', as: null })
    expect(rule('FREQ=WEEKLY;BYDAY=TU;UNTIL=20270301T000000Z')).toEqual({ words: 'every Tuesday until 2027-03-01', as: null })
    expect(rule('ERULE:NAME=CUSTOM;BYDATE=20261230,20270104')).toEqual({ words: 'on days of its own', as: null })
    expect(rule('FREQ=YEARLY;INTERVAL=4')?.as).toBeNull()
  })
  it('is read out of the words Todoist keeps', () => {
    const every = (text: string) => ((r) => [r.repeat.as, r.due?.day ?? null])(everyOf(text, how))
    expect(every('every day')).toEqual([{ every: 'day', n: 1 }, null])
    expect(every('every! 3 days')).toEqual([{ every: 'day', n: 3 }, null])
    expect(every('ev monday at 9am')).toEqual([{ every: 'week', n: 1, days: [1] }, null])
    expect(every('every workday at 9')).toEqual([{ every: 'week', n: 1, days: [1, 2, 3, 4, 5] }, null])
    expect(every('every 2 weeks on Friday starting Jan 8')).toEqual([{ every: 'week', n: 2, days: [5] }, '2027-01-08'])
    expect(every('every Jan 31')).toEqual([{ every: 'month', n: 12, day: 31 }, '2027-01-31'])
    expect(every('every month until March 3')).toEqual([null, null])
    expect(everyOf('jeden Montag', how).repeat).toEqual({ words: 'jeden Montag', as: null })
    expect(['every day', 'Every! week', '\u6bcf\u5929', 'cada lunes', '2026-12-30', 'coffee', 'tomorrow'].map(comesAgain)).toEqual([true, true, true, true, false, false, false])
  })
  it('reads how long a thing takes', () => {
    expect(['45', '45m', '45 min', '1h 30m', '1:30', '0.5 hours', '1,5h', 'PT1H30M', '2 Stunden', '30\u5206\u949f', '1 day'].map((x) => minutesOf(x))).toEqual([45, 45, 45, 90, 90, 30, 90, 90, 120, 30, 480])
    expect(minutesOf('2', 'h')).toBe(120)
    expect(['', '0', 'soon', '3 apples'].map((x) => minutesOf(x))).toEqual([null, null, null, null])
  })
})
