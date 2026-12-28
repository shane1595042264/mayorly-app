import { describe, expect, it } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from './connector/core.js'
import { buildFeed } from './feed.js'

// The feed as a calendar reads it: an account made by the app's own rules in, the events a subscriber finds out.

const TZ = 'America/Chicago'
/** Monday 28 December 2026, 9 AM in Chicago. */
const NOW = Date.UTC(2026, 11, 28, 15, 0)
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
/** The last minute of a day there, as every box writes a due with no time. */
const endOf = (day: number) => Date.UTC(2026, 11, 28 + day + 1, 5, 59)

let made = 0
const run = (actions: Action[], from: MayorlyState = emptyState()) =>
  actions.reduce((s, a) => reduce(s, a, { now: NOW, newId: () => `id${++made}`, random: () => 0.5, device: 'mac-1' }).state, from)
const account = (...actions: Action[]) => run([{ type: 'settings/update', patch: { calendar: { ...emptyState().settings.calendar, tz: TZ } } }, { type: 'ledger/create', id: 'home', name: 'Errands', code: 'ERR', criterion: 'Around the house', glyph: 'house' }, ...actions])
const task = (id: string, title: string, more: object = {}): Action => ({ type: 'entry/import', items: [{ id, title, ledgerId: 'home', notes: '', due: null, notBefore: null, checklist: [], estimateMin: 30, rush: false, ...more }] })

interface Read { [name: string]: string }
/** The events in it: lines folded back, the words without what iCalendar puts before a comma; an alarm's own lines as ALARM. */
function eventsOf(text: string): Read[] {
  const lines = text.replace(/\r\n[ \t]/g, '').split('\r\n')
  const out: Read[] = []
  let alarm = false
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') out.push({})
    else if (line === 'BEGIN:VALARM' || line === 'END:VALARM') alarm = line.startsWith('BEGIN')
    else if (out.length) {
      const at = line.indexOf(':')
      const [name, value] = [line.slice(0, at), line.slice(at + 1).replace(/\\n/g, '\n').replace(/\\([,;\\])/g, '$1')]
      if (!alarm) out.at(-1)![name] ??= value
      else if (name.startsWith('TRIGGER')) out.at(-1)!.ALARM = value
    }
  }
  return out
}
const feed = (s: unknown, now = NOW) => eventsOf(buildFeed(s, new Date(now)))
const utc = (t: number) => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '')

describe('the plan as a calendar', () => {
  it('tells an event that comes back each time it comes, one that was moved in its place and one that was taken out not at all', () => {
    let s = account({ type: 'calendar/event-add', title: 'Standup', start: NOW, end: NOW + 15 * MIN, repeat: { every: 'week', n: 1, days: [1, 2, 3, 4, 5] } } as Action)
    const id = s.calendar.events[0].id
    s = run([
      { type: 'calendar/event-update', id: `${id}@2026-12-30`, patch: { start: NOW + 2 * DAY + HOUR, end: NOW + 2 * DAY + HOUR + 15 * MIN } },
      { type: 'calendar/event-delete', id: `${id}@2026-12-31` },
    ], s)
    const said = feed(s).filter((e) => e.SUMMARY === 'Standup')
    expect(said.slice(0, 4).map((e) => [e.UID, e.DTSTART])).toEqual([['28', 0], ['29', 0], ['30', HOUR], ['01', 0]].map(([d, late], i) => [`${id}@${d === '01' ? '2027-01-01' : `2026-12-${d}`}@mayorly`, utc(NOW + [0, 1, 2, 4][i] * DAY + (late as number))]))
    expect(new Set(said.map((e) => e.UID)).size).toBe(said.length)
    // Over a year of them, and one that makes no sense costs itself alone.
    expect(said.length).toBeGreaterThan(250)
    const broken = { ...s, calendar: { ...s.calendar, events: [...s.calendar.events, { ...s.calendar.events[0], id: 'x', repeat: { every: 'week', n: 0, days: null } }, { ...s.calendar.events[0], id: 'y', title: 'Dentist', repeat: undefined }] } }
    expect(feed(broken).some((e) => e.SUMMARY === 'Dentist')).toBe(true)
  })

  it('names the ledger a planned block is in, and when its task is due', () => {
    const due = NOW + DAY + 8 * HOUR
    const s = run([{ type: 'schedule/replan', windows: [{ start: NOW, end: NOW + 8 * HOUR }], horizonEnd: NOW + 7 * DAY }], account(task('t1', 'Fix the tap', { due })))
    const block = feed(s).find((e) => e.STATUS === 'TENTATIVE')!
    expect([block.SUMMARY, block.DESCRIPTION]).toEqual(['Fix the tap', 'Planned by Mayorly.\nLedger: Errands\nDue Tue, Dec 29, 5:00 PM.'])
    expect(block.SEQUENCE).toBe(String(s.calendar.blocks[0].seq))
  })
  it('says nothing of a ledger that is gone, or has no name', () => {
    const s = structuredClone(account(task('t1', 'Fix the tap', { due: endOf(1) }))) as unknown as { ledgers: { name?: string; code?: string }[] }
    delete s.ledgers[0].name
    expect(feed(s)[0].DESCRIPTION).toBe('Open in Mayorly.\nLedger: ERR')
    s.ledgers = []
    expect(feed(s)[0].DESCRIPTION).toBe('Open in Mayorly.')
  })
})

describe('when a task is due', () => {
  it('is that moment, which takes no time and leaves nobody busy', () => {
    const due = NOW + 8 * HOUR
    const [e, ...more] = feed(account(task('t1', 'Send the form', { due })))
    expect(more).toEqual([])
    expect([e.SUMMARY, e.DTSTART, e.DTEND, e.TRANSP, e.STATUS]).toEqual(['Due: Send the form', utc(due), undefined, 'TRANSPARENT', 'CONFIRMED'])
  })
  it('is a line over the day where it has no time, in the account\'s zone and not the server\'s', () => {
    const [e] = feed(account(task('t1', 'Water the ferns', { due: endOf(0) })))
    expect(e['DTSTART;VALUE=DATE']).toBe('20261228')
    expect(e.DTSTART).toBeUndefined()
  })
  it('is another event once it moved, and gone once the task is done, deleted or off the calendar', () => {
    const s = account(task('t1', 'Send the form', { due: NOW + 8 * HOUR }))
    const uid = (x: MayorlyState) => feed(x).map((e) => e.UID)
    const [was] = uid(s)
    expect(uid(s)).toEqual([was])
    const [is] = uid(run([{ type: 'entry/update', id: 't1', patch: { due: NOW + 5 * HOUR } }], s))
    expect(is).not.toBe(was)
    expect(uid(run([{ type: 'entry/update', id: 't1', patch: { title: 'Send the green form' } }], s))).toEqual([was])
    for (const a of [{ type: 'entry/complete', id: 't1' }, { type: 'entry/delete', id: 't1' }, { type: 'entry/update', id: 't1', patch: { offCalendar: true } }] as Action[]) expect(uid(run([a], s))).toEqual([])
  })
  it('stays on its day while it is late, for a month', () => {
    const s = account(task('t1', 'Send the form', { due: NOW + HOUR }))
    expect(feed(s, NOW + 20 * DAY)).toHaveLength(1)
    expect(feed(s, NOW + 32 * DAY)).toHaveLength(0)
  })
})

describe('what rings', () => {
  const at = NOW + 3 * HOUR
  it('is an alarm half an hour before a due with a time, as the app rings it, and none for a whole day', () => {
    const due = NOW + 8 * HOUR
    expect(feed(account(task('t1', 'Send the form', { due })))[0].ALARM).toBe(utc(due - 30 * MIN))
    expect(feed(account(task('t1', 'Water the ferns', { due: endOf(0) })))[0].ALARM).toBeUndefined()
  })
  it('is the reminder where one was asked for, which the due says as well', () => {
    const s = account(task('t1', 'Send the form', { due: NOW + 8 * HOUR }), { type: 'entry/update', id: 't1', patch: { remindAt: at } })
    const [e, ...more] = feed(s)
    expect(more).toEqual([])
    expect([e.ALARM, e.DESCRIPTION]).toEqual([utc(at), 'Open in Mayorly.\nLedger: Errands\nReminder: Mon, Dec 28, 12:00 PM.'])
  })
  it('is an event of its own for a task that is due at no time', () => {
    const [e] = feed(account(task('t1', 'Call the dentist'), { type: 'entry/update', id: 't1', patch: { remindAt: at } }))
    expect([e.SUMMARY, e.DTSTART, e.ALARM, e.TRANSP]).toEqual(['Reminder: Call the dentist', utc(at), utc(at), 'TRANSPARENT'])
  })
  it('is an event\'s own word before it, or none', () => {
    const one = (remindMin?: number | null) => feed(account({ type: 'calendar/event-add', title: 'Dentist', start: at, end: at + HOUR, ...(remindMin === undefined ? {} : { remindMin }) }))[0]
    expect([one().ALARM, one(60).ALARM, one(null).ALARM, one().TRANSP]).toEqual([utc(at - 10 * MIN), utc(at - 60 * MIN), undefined, undefined])
  })
  it('is nothing with reminders off', () => {
    const s = account(task('t1', 'Send the form', { due: NOW + 8 * HOUR }), { type: 'settings/update', patch: { reminders: { ...emptyState().settings.reminders, on: false } } })
    expect(feed(s)[0].ALARM).toBeUndefined()
  })
})

describe('a document that is not what it should be', () => {
  it('is a calendar all the same, without what makes no sense', () => {
    for (const doc of [null, 'x', {}, { entries: 'x', ledgers: 3, calendar: { blocks: {}, events: null } }]) expect(buildFeed(doc, new Date(NOW))).toContain('BEGIN:VCALENDAR')
    const odd = { entries: [null, { id: 't1', title: 5, due: 1e20 }, { id: 't2', due: NOW + HOUR }], settings: { calendar: { tz: 'Nowhere/None' } } }
    expect(feed(odd).map((e) => [e.SUMMARY, e.DTSTART])).toEqual([['Due: A task', utc(NOW + HOUR)]])
  })
})
