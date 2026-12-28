import { describe, expect, it } from 'vitest'
import { emptyState, reduce, repeatText, type Action, type MayorlyState } from '../core/index'
import { eventAt, eventsIn } from '../core/calevents'
import { dayAt, epochOf } from '../core/when'
import { wallClock, zonedEpoch } from '../core/zone'
import { aloneSays, alsoOthers, boxesOf, eventPatch, eventsBack, eventsUndo, NEVER_ENDS, oftenBoxes, oftenSays, readEvent, type EventForm } from './eventform'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const at = (day: string, min: number) => epochOf({ day, min }, TZ)
const clock = (t: number | null) => (t === null ? null : `${dayAt(t, TZ)} ${((m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`)(wallClock(t, TZ).minutes)}`)
let n = 0
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: NOW, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const form = (more: Partial<EventForm> = {}): EventForm => ({ title: 'Standup', start: at('2026-12-29', 600), end: at('2026-12-29', 630), often: '', ends: NEVER_ENDS, ...more })
const read = (more: Partial<EventForm>, fresh = true) => readEvent(form(more), NOW, TZ, fresh)
const world = () => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  return run(s, { type: 'calendar/event-add', title: 'Standup', start: at('2026-12-28', 570), end: at('2026-12-28', 600), repeat: { every: 'week', n: 1, days: [1, 2, 3, 4, 5] } })
}

describe('an event written in a form', () => {
  it('in its title alone, with its day, its time and how often', () => {
    const r = read({ title: 'standup every weekday at 9:30' })
    expect([r.title, clock(r.start), clock(r.end), repeatText(r.repeat)]).toEqual(['standup', '2026-12-29 9:30', '2026-12-29 10:00', 'Weekdays'])
    expect(boxesOf(r)).toMatchObject({ title: 'standup', often: 'weekdays', ends: NEVER_ENDS })
    const rent = read({ title: 'rent every month on the 1st until June 30' })
    expect([rent.title, clock(rent.start), rent.until]).toEqual(['rent', '2027-01-01 10:00', '2027-06-30'])
    expect(boxesOf(rent).ends).toEqual({ kind: 'day', day: '2027-06-30', times: '' })
    // One that is there already keeps its title as it is typed.
    expect(read({ title: 'standup every weekday' }, false)).toMatchObject({ title: 'standup every weekday', repeat: null })
  })

  it('in the box for how often, with a time and an end if one likes', () => {
    const r = read({ often: 'every friday at 5pm', ends: { kind: 'times', day: '', times: '6' } })
    expect([clock(r.start), r.times, r.until]).toEqual(['2026-12-29 17:00', 6, null])
    expect(oftenSays(r, NOW, TZ)).toBe('Comes back every Friday, 6 times. First Friday at 5 PM')
    expect(oftenSays(read({ often: 'weekdays until march 5' }), NOW, TZ)).toBe('Comes back weekdays, until Mar 5. First tomorrow at 10 AM')
    expect(oftenSays(read({}), NOW, TZ)).toBe('')
  })

  it('what cannot be read is said, and an end before it begins', () => {
    expect(read({ often: 'now and then' }).oftenProblem).toMatch(/^Say it as every friday/)
    expect(read({ often: 'every friday', ends: { kind: 'day', day: '2026-12-30', times: '' } }).oftenProblem).toBe('It would end before its first time')
    expect(read({ often: 'once' })).toMatchObject({ repeat: null, oftenProblem: null })
  })

  it('a change says only what was changed, and one alone nothing of how often', () => {
    const s = world()
    const e = eventAt(s, `${s.calendar.events[0].id}@2026-12-30`)!
    const f = (more: Partial<EventForm> = {}) => readEvent({ title: e.title, start: e.start, end: e.end, ...oftenBoxes(e), ...more }, NOW, TZ, false)
    expect(eventPatch(e, f(), '', undefined, 'all')).toEqual({})
    expect(eventPatch(e, f({ title: 'Sync' }), 'in the big room', 10, 'later')).toEqual({ title: 'Sync', note: 'in the big room', remindMin: 10 })
    expect(eventPatch(e, f({ often: 'every wednesday' }), '', undefined, 'all').repeat).toEqual({ every: 'week', n: 1, days: [3] })
    expect(eventPatch(e, f({ often: 'every wednesday' }), '', undefined, 'one')).toEqual({})
    expect(eventPatch(e, f({ often: 'once' }), '', undefined, 'all')).toEqual({ repeat: null })
    expect(eventPatch(e, f({ ends: { kind: 'day', day: '2027-02-01', times: '' } }), '', undefined, 'all')).toEqual({ until: '2027-02-01' })
  })
})

describe('one moved or deleted alone, then the others too', () => {
  const s = world()
  const id = `${s.calendar.events[0].id}@2026-12-30`
  const days = (x: MayorlyState) => eventsIn(x, at('2026-12-28', 0), at('2027-01-01', 0)).map((e) => clock(e.start))

  it('says so for as long as it is so', () => {
    const moved = run(s, { type: 'calendar/event-update', id, patch: { start: at('2026-12-30', 660), end: at('2026-12-30', 690) } })
    expect(aloneSays(s, { id, did: 'moved' }, NOW)).toBeNull()
    expect(aloneSays(moved, { id, did: 'moved' }, NOW)).toBe('Only this Standup was moved, to Wednesday at 11 AM')
    const all = run(moved, alsoOthers(moved, { id, did: 'moved' }, 'all')!)
    expect(days(all)).toEqual(['2026-12-28 11:00', '2026-12-29 11:00', '2026-12-30 11:00', '2026-12-31 11:00'])
    expect(aloneSays(all, { id, did: 'moved' }, NOW)).toBeNull()
    expect(days(run(moved, alsoOthers(moved, { id, did: 'moved' }, 'later')!))).toEqual(['2026-12-28 9:30', '2026-12-29 9:30', '2026-12-30 11:00', '2026-12-31 11:00'])
  })

  it('and for one deleted', () => {
    const gone = run(s, { type: 'calendar/event-delete', id })
    expect(aloneSays(gone, { id, did: 'deleted' }, NOW)).toBe('Only this Standup was deleted, on Wednesday')
    expect(days(run(gone, alsoOthers(gone, { id, did: 'deleted' }, 'later')!))).toEqual(['2026-12-28 9:30', '2026-12-29 9:30'])
    expect(run(gone, alsoOthers(gone, { id, did: 'deleted' }, 'all')!).calendar.events).toEqual([])
  })

  it('is undone alone, and only while it is as it was left', () => {
    const was = world()
    const [root] = was.calendar.events
    const is = run(was, { type: 'calendar/event-update', id: `${root.id}@2026-12-30`, patch: { title: 'Long standup' } })
    const did = eventsUndo(was.calendar.events, is.calendar.events)
    expect(did.still(is.calendar.events)).toBe(true)
    // Something else came in meanwhile: it stays.
    const later = run(is, { type: 'calendar/event-add', title: 'Dentist', start: at('2026-12-31', 600), end: at('2026-12-31', 660) })
    expect(did.still(later.calendar.events)).toBe(true)
    const back = run(later, ...did.back(later.calendar.events))
    expect(back.calendar.events.map((e) => e.title)).toEqual(['Standup', 'Dentist'])
    expect(eventAt(back, `${root.id}@2026-12-30`)?.title).toBe('Standup')
    // Changed again, by whoever, there is nothing of this left to take back.
    const again = run(is, { type: 'calendar/event-update', id: `${root.id}@2026-12-30`, patch: { title: 'Planning' } })
    expect([did.still(again.calendar.events), did.still(back.calendar.events), eventsUndo(is.calendar.events, is.calendar.events).still(is.calendar.events)]).toEqual([false, false, false])
  })

  it('and all of it is put back as it was', () => {
    const bare = (x: MayorlyState) => x.calendar.events.map(({ seq: _s, createdAt: _c, ...e }) => e)
    const one = run(s, { type: 'calendar/event-update', id, patch: { title: 'Planning' } })
    for (const a of [
      { type: 'calendar/event-update', id, scope: 'later', patch: { title: 'Sync' } }, { type: 'calendar/event-update', id, scope: 'all', patch: { repeat: null } },
      { type: 'calendar/event-delete', id, scope: 'all' }, { type: 'calendar/event-delete', id }, { type: 'calendar/event-update', id, patch: { start: at('2026-12-31', 660), end: at('2026-12-31', 690) } },
      { type: 'calendar/event-update', id, scope: 'all', patch: { start: at('2026-12-31', 660), end: at('2026-12-31', 690) } },
    ] as Action[]) {
      const is = run(one, a)
      const back = run(is, ...eventsBack(one.calendar.events, is.calendar.events))
      expect(bare(back).sort((x, y) => x.id.localeCompare(y.id))).toEqual(bare(one))
    }
  })
})
