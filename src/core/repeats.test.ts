import { describe, expect, it } from 'vitest'
import { emptyState, mergeStates, oftenOf, reduce, repeatText, ringsOf, whenSaid, type Action, type Entry, type MayorlyState } from './index'
import { dayAt, epochOf, readLine } from './when'
import { wallClock, zonedEpoch } from './zone'

const TZ = 'America/New_York'
/** Monday, December 28, 2026, 10:30 AM. */
const NOW = zonedEpoch(TZ, 2026, 12, 28, 10 * 60 + 30)
const DAY = 86_400_000
const at = (day: string, min: number | null = null) => epochOf({ day, min }, TZ)
const start = (day: string) => epochOf({ day, min: null }, TZ, 'start')
const clock = (t: number | null | undefined) => (t ? `${dayAt(t, TZ)} ${((m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`)(wallClock(t, TZ).minutes)}` : null)

let n = 0
const run = (s: MayorlyState, now: number, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }).state, s)
const world = () => { const s = emptyState(); s.settings.calendar.tz = TZ; return s }
const typed = (text: string, now = NOW) => run(world(), now, { type: 'entry/capture', text })
const open = (s: MayorlyState): Entry[] => s.entries.filter((e) => e.doneAt === null)
const replan: Action = { type: 'schedule/replan', windows: [], horizonEnd: NOW + 60 * DAY }

describe('a line that says how often', () => {
  const line = (t: string) => { const f = readLine(t, [], NOW, TZ); return [f.title, f.repeat ? repeatText(f.repeat) : null, clock(f.due), clock(f.remindAt)] }
  it.each([
    ['Send the weekly report every Friday', 'Send the weekly report', 'Every Friday', '2027-01-01 23:59'],
    ['Send the hours every friday at 5pm', 'Send the hours', 'Every Friday', '2027-01-01 17:00'],
    ['stand up every weekday at 9:30', 'stand up', 'Weekdays', '2026-12-29 9:30'],
    ['Pay the rent monthly on the 1st', 'Pay the rent', 'Every month on the 1st', '2027-01-01 23:59'],
    ['every monday send the plan', 'send the plan', 'Every Monday', '2026-12-28 23:59'],
    ['water the ferns every 3 days', 'water the ferns', 'Every 3 days', '2026-12-28 23:59'],
    ["water the ferns every 3 weeks after it's done", 'water the ferns', 'Every 21 days', '2026-12-28 23:59'],
    ['water the ferns every 10 days after I did it', 'water the ferns', 'Every 10 days', '2026-12-28 23:59'],
    ['water the ferns every! 2 weeks', 'water the ferns', 'Every 14 days', '2026-12-28 23:59'],
    ['water the ferns every week after doing it', 'water the ferns', 'Every 7 days', '2026-12-28 23:59'],
    ['Call grandma every other Sunday', 'Call grandma', 'Every other Sunday', '2027-01-03 23:59'],
    ['Back up the laptop every month on the 31st', 'Back up the laptop', 'Every month on the last day', '2026-12-31 23:59'],
  ])('%s', (t, title, often, due) => expect(line(t)).toEqual([title, often, due, null]))
  it.each([
    ['remind me to stretch every day at 3pm', 'stretch', 'Every day', '2026-12-28 15:00'],
    ['remind me every Friday at 5 to send the hours', 'send the hours', 'Every Friday', '2027-01-01 17:00'],
    ['remind me to take the vitamins every morning', 'take the vitamins', 'Every day', '2026-12-29 9:00'],
    ['remind me to lock the door every evening', 'lock the door', 'Every day', '2026-12-28 18:00'],
    ['remind me every day at 9am to stretch', 'stretch', 'Every day', '2026-12-29 9:00'],
  ])('%s', (t, title, often, rings) => expect([line(t)[0], line(t)[1], line(t)[3]]).toEqual([title, often, rings]))
  it.each(['read every chapter', 'Every Day Carry', 'weekly report', 'daily log cleanup', 'IKEA', 'the Sunday Times', 'watch "every Friday"', 'fix each one', 'annually audited books'])('leaves %s as it is', (t) => {
    expect(line(t).slice(0, 2)).toEqual([t, null])
  })
  it('keeps its ledger, its length and what is said back of it', () => {
    const f = readLine('Send the hours 30m every friday at 5pm', [], NOW, TZ)
    expect([f.title, f.estimateMin]).toEqual(['Send the hours', 30])
    expect(whenSaid(f, NOW, TZ)).toBe(', every Friday, first Fri 5 PM')
    expect(whenSaid(readLine('remind me to stretch every day at 3pm', [], NOW, TZ), NOW, TZ)).toBe(', every day, rings 3 PM')
  })
})

describe('a task that comes back', () => {
  it('is done for good as it is cleared, and the next one waits for its day', () => {
    let s = typed('Send the hours every friday at 5pm')
    const [first] = s.entries
    expect([first.title, clock(first.due), clock(first.notBefore)]).toEqual(['Send the hours', '2027-01-01 17:00', '2027-01-01 0:00'])
    s = run(s, NOW, { type: 'entry/note', id: first.id, text: 'the portal' }, { type: 'entry/subtask-add', id: first.id, text: 'copy them' })
    s = run(s, NOW, { type: 'entry/subtask-toggle', id: first.id, subId: s.entries[0].subtasks![0].id })
    const friday = at('2027-01-01', 16 * 60)
    s = run(s, friday, { type: 'entry/complete', id: first.id })
    expect(s.entries[0].doneAt).toBe(friday)
    const [next] = open(s)
    expect(next).toMatchObject({ id: `again:${first.id}:2027-01-08`, notes: 'the portal', tomatoes: 0, order: first.order })
    expect(next.subtasks!.map((t) => [t.text, t.done])).toEqual([['copy them', false]])
    expect([clock(next.due), clock(next.notBefore)]).toEqual(['2027-01-08 17:00', '2027-01-08 0:00'])
    // And so on, under the name of the first.
    s = run(s, at('2027-01-08', 60), { type: 'entry/complete', id: next.id })
    expect(open(s).map((e) => e.id)).toEqual([`again:${first.id}:2027-01-15`])
  })
  it('done ahead of its day, comes next after that day; done late, after today', () => {
    const s = typed('Send the hours every friday')
    const id = s.entries[0].id
    expect(clock(open(run(s, NOW, { type: 'entry/complete', id }))[0].due)).toBe('2027-01-08 23:59')
    expect(clock(open(run(s, at('2027-01-04', 60), { type: 'entry/complete', id }))[0].due)).toBe('2027-01-08 23:59')
  })
  it('piles nothing up: missed, it is for the latest of its days once that has come', () => {
    const s = typed('Send the hours every friday at 5pm')
    // Late from Friday night until the next one.
    expect(clock(run(s, at('2027-01-06', 60), replan).entries[0].due)).toBe('2027-01-01 17:00')
    const later = run(s, at('2027-01-19', 60), replan)
    expect(open(later)).toHaveLength(1)
    expect([clock(later.entries[0].due), clock(later.entries[0].notBefore)]).toEqual(['2027-01-15 17:00', '2027-01-15 0:00'])
    // Years away from the computer.
    expect(clock(run(typed('stretch every day'), zonedEpoch(TZ, 2034, 3, 2, 600), replan).entries[0].due)).toBe('2034-03-02 23:59')
    expect(run(later, at('2027-01-19', 61), replan).entries).toBe(later.entries)
  })
  it('is on its next day when it is skipped, with nothing in the history', () => {
    let s = typed('stretch every day at 3pm')
    s = run(s, NOW, { type: 'entry/skip', id: s.entries[0].id })
    expect([s.entries.length, clock(s.entries[0].due), s.entries[0].history]).toEqual([1, '2026-12-29 15:00', undefined])
    const once = typed('stretch tomorrow')
    expect(run(once, NOW, { type: 'entry/skip', id: once.entries[0].id }).entries).toEqual(once.entries)
  })
  it('opened again, takes the next one back, unless somebody has worked on that', () => {
    let s = typed('stretch every day')
    const id = s.entries[0].id
    s = run(s, NOW, { type: 'entry/complete', id })
    const next = open(s)[0].id
    const back = run(s, NOW + 1000, { type: 'entry/reopen', id })
    expect(back.entries.map((e) => e.id)).toEqual([id])
    expect(open(run(back, NOW + 2000, { type: 'entry/complete', id })).map((e) => e.id)).toEqual([next])
    let on = run(s, NOW + 1000, { type: 'desk/select', entryId: next, ledgerId: null, mode: 'pomodoro' })
    on = run(on, NOW + 60_000, { type: 'entry/reopen', id })
    expect(open(on).map((e) => e.id).sort()).toEqual([next, id].sort())
  })
  it('deleted, it does not come back; taken out of the trash, it goes on', () => {
    let s = typed('stretch every day')
    const id = s.entries[0].id
    s = run(s, NOW, { type: 'entry/delete', id })
    expect(open(s)).toEqual([])
    s = run(s, NOW + 1, { type: 'entry/restore', id }, { type: 'entry/complete', id })
    expect(open(s)).toHaveLength(1)
  })
  it('is given how often by hand, and its first day with it, and stops', () => {
    let s = run(world(), NOW, { type: 'entry/add', title: 'Water the ferns', ledgerId: null, estimateMin: null })
    const id = s.entries[0].id
    s = run(s, NOW, { type: 'entry/update', id, patch: { repeat: { every: 'week', n: 1, days: [3] } } })
    expect([clock(s.entries[0].due), clock(s.entries[0].notBefore)]).toEqual(['2026-12-30 23:59', '2026-12-30 0:00'])
    s = run(s, NOW, { type: 'entry/update', id, patch: { repeat: null } }, { type: 'entry/complete', id })
    expect(open(s)).toEqual([])
    // One with a day of its own keeps it.
    s = run(typed('Send the form by Friday'), NOW)
    s = run(s, NOW, { type: 'entry/update', id: s.entries[0].id, patch: { repeat: { every: 'week', n: 2, days: [5] } } })
    expect(clock(s.entries[0].due)).toBe('2027-01-01 23:59')
    expect(clock(open(run(s, NOW, { type: 'entry/complete', id: s.entries[0].id }))[0].due)).toBe('2027-01-15 23:59')
  })
  it('changed to other days, goes to the first of them, at its time; a day given with it stays', () => {
    let s = typed('Send the hours every friday at 5pm')
    const id = s.entries[0].id
    s = run(s, NOW, { type: 'entry/update', id, patch: { repeat: { every: 'week', n: 1, days: [3] } } })
    expect([clock(s.entries[0].due), clock(s.entries[0].notBefore)]).toEqual(['2026-12-30 17:00', '2026-12-30 0:00'])
    s = run(s, NOW, { type: 'entry/update', id, patch: { repeat: { every: 'week', n: 1, days: [4] }, due: at('2027-01-07', 540), notBefore: start('2027-01-07') } })
    expect(clock(s.entries[0].due)).toBe('2027-01-07 9:00')
    // The same again changes nothing.
    expect(run(s, NOW, { type: 'entry/update', id, patch: { repeat: { every: 'week', n: 1, days: [4] } } }).entries).toEqual(s.entries)
  })
  it.each([
    ['every friday', 'Every Friday', null], ['fridays', 'Every Friday', null], ['friday', 'Every Friday', null], ['mon, wed and fri', 'Every Mon, Wed and Fri', null], ['weekdays', 'Weekdays', null], ['3 days', 'Every 3 days', null],
    ['daily', 'Every day', null], ['day', 'Every day', null], ['every other monday at 9', 'Every other Monday', '2027-01-04 9:00'], ['monthly on the 1st', 'Every month on the 1st', null], ['every month on the last day', 'Every month on the last day', null],
    ['once', 'One time', null], ['', 'One time', null], ['every blue moon', undefined, undefined], ['sometimes', undefined, undefined],
  ])('reads %s in a box of its own', (t, often, first) => {
    const x = oftenOf(t, NOW, TZ)
    expect([x && repeatText(x.repeat), x && clock(x.due)]).toEqual([often, first])
  })
  it('goes over to the chores and back with how often it comes', () => {
    let s = typed('water the ferns every wednesday')
    s = run(s, NOW, { type: 'entry/toChore', id: s.entries[0].id })
    expect(s.chores[0]).toMatchObject({ repeat: { every: 'week', n: 1, days: [3] }, due: '2026-12-30' })
    s = run(s, NOW, { type: 'chore/toEntry', id: s.chores[0].id, ledgerId: null })
    expect(open(s)[0]).toMatchObject({ repeat: { every: 'week', n: 1, days: [3] }, due: at('2026-12-30'), notBefore: start('2026-12-30') })
  })
  it('keeps the hour over a change of the clocks', () => {
    let s = typed('stretch every day at 9am', zonedEpoch(TZ, 2027, 3, 13, 480))
    s = run(s, zonedEpoch(TZ, 2027, 3, 13, 550), { type: 'entry/complete', id: s.entries[0].id })
    expect(clock(open(s)[0].due)).toBe('2027-03-14 9:00')
  })
})

describe('a reminder that comes back', () => {
  const rings = (s: MayorlyState, from: number, to: number) => ringsOf(s, from, to).filter((r) => r.kind === 'remind').map((r) => clock(r.at))
  it('rings on each of its days, whether anything of Mayorly runs by then or not', () => {
    const s = typed('remind me to stretch every day at 3pm')
    expect(rings(s, NOW, NOW + 3 * DAY)).toEqual(['2026-12-28 15:00', '2026-12-29 15:00', '2026-12-30 15:00'])
    // Done today: from tomorrow.
    expect(rings(run(s, NOW, { type: 'entry/complete', id: s.entries[0].id }), NOW, NOW + 3 * DAY)).toEqual(['2026-12-29 15:00', '2026-12-30 15:00'])
    // Missed yesterday, it rings today all the same.
    expect(rings(run(s, at('2026-12-30', 60), replan), at('2026-12-30', 60), at('2026-12-30', 1000))).toEqual(['2026-12-30 15:00'])
  })
  it('put off once it has rung, rings later this time, and at its own time the next', () => {
    let s = typed('remind me to stretch every day at 3pm')
    const [three, id] = [at('2026-12-28', 15 * 60), s.entries[0].id]
    s = run(s, three + 1000, { type: 'entry/update', id, patch: { remindAt: three + 20 * 60_000 } })
    s = run(s, three + 21 * 60_000, { type: 'entry/update', id, patch: { remindAt: three + 50 * 60_000 } })
    expect(clock(s.entries[0].remindAt)).toBe('2026-12-28 15:50')
    expect(clock(open(run(s, three + DAY / 6, { type: 'entry/complete', id }))[0].remindAt)).toBe('2026-12-29 15:00')
    // Another time set ahead of it is the time from then on.
    let moved = typed('remind me to stretch every day at 3pm')
    moved = run(moved, NOW, { type: 'entry/update', id: moved.entries[0].id, patch: { remindAt: at('2026-12-28', 17 * 60) } })
    expect(clock(open(run(moved, NOW, { type: 'entry/complete', id: moved.entries[0].id }))[0].remindAt)).toBe('2026-12-29 17:00')
  })
  it('is in the morning of its days, and late only until the next', () => {
    const s = typed('Send the hours every monday')
    const day = (d: string) => ringsOf(s, at(d, 0), at(d, 12 * 60)).find((r) => r.kind === 'day')?.says
    expect([day('2026-12-28'), day('2026-12-30'), day('2027-01-04')]).toEqual(['Due today: Send the hours', 'Past due: Send the hours', 'Due today: Send the hours'])
  })
})

describe('on two devices', () => {
  const both = (a: MayorlyState, b: MayorlyState, base: MayorlyState) => mergeStates(a, b, NOW, undefined, base)
  it('cleared on both, it leaves one next', () => {
    const base = typed('stretch every day')
    const id = base.entries[0].id
    const a = run(base, NOW, { type: 'entry/complete', id })
    const b = run(base, NOW + 5000, { type: 'entry/complete', id })
    expect(open(both(a, b, base)).map((e) => e.id)).toEqual([`again:${id}:2026-12-29`])
    // One of them a day later: what the earlier next was for has been done.
    const c = run(base, NOW + DAY, { type: 'entry/complete', id })
    for (const s of [both(a, c, base), both(c, a, base)]) expect(open(s).map((e) => e.id)).toEqual([`again:${id}:2026-12-30`])
  })
  it('cleared on one and moved on by the other, it is cleared', () => {
    const base = typed('stretch every day')
    const a = run(base, NOW, { type: 'entry/complete', id: base.entries[0].id })
    const b = run(base, NOW + DAY, replan)
    for (const s of [both(a, b, base), both(b, a, base)]) expect([s.entries.length, open(s).length]).toEqual([2, 1])
  })
})
