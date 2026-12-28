import { describe, expect, it } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '../core/index'
import { answered, cardFacts, closed, planned, whyAsked } from './dayrun'

// Monday, 28 Dec 2026, 10:00 in New York.
const NOW = Date.UTC(2026, 11, 28, 15)
const HOUR = 3_600_000
function world() {
  let n = 0
  let s: MayorlyState = emptyState()
  const run = (a: Action, now = NOW) => { s = reduce(s, a, { now, newId: () => `i${++n}`, random: () => 0.5, device: 'mac' }).state }
  run({ type: 'settings/update', patch: { calendar: { ...s.settings.calendar, tz: 'America/New_York' } } })
  for (const t of ['one', 'two', 'three']) run({ type: 'entry/add', title: t, ledgerId: null, estimateMin: t === 'one' ? 90 : null })
  const e = (t: string) => s.entries.find((x) => x.title === t)!
  return { run, e, get s() { return s } }
}

describe('a day planned and closed, one task at a time', () => {
  it('has an answer do what it says, and nothing where nothing changes', () => {
    const w = world()
    w.run({ type: 'entry/update', id: w.e('two').id, patch: { due: NOW + 5 * HOUR } })
    expect(answered(w.s, w.e('one').id, 'today', NOW)).toEqual({ type: 'entry/batch', ids: [w.e('one').id], to: { day: '2026-12-28' } })
    expect(answered(w.s, w.e('one').id, 'tomorrow', NOW)).toMatchObject({ to: { day: '2026-12-29' } })
    expect(answered(w.s, w.e('one').id, 'week', NOW)).toMatchObject({ to: { day: '2027-01-04' } })
    expect([answered(w.s, w.e('two').id, 'today', NOW), answered(w.s, w.e('one').id, 'leave', NOW), answered(w.s, 'gone', 'done', NOW)]).toEqual([null, null, null])
    expect([answered(w.s, w.e('two').id, 'done', NOW)?.type, answered(w.s, w.e('two').id, 'delete', NOW)?.type]).toEqual(['entry/complete', 'entry/delete'])
  })
  it('says why it asks', () => {
    const w = world()
    w.run({ type: 'entry/update', id: w.e('two').id, patch: { due: NOW - 20 * HOUR } })
    w.run({ type: 'entry/update', id: w.e('three').id, patch: { due: NOW + 5 * HOUR } })
    expect(whyAsked(w.s, w.e('one'), NOW)).toEqual({ text: 'In the tray', late: false })
    expect(whyAsked(w.s, w.e('two'), NOW)).toEqual({ text: 'Was due yesterday', late: true })
    expect(whyAsked(w.s, w.e('three'), NOW).text).toBe('For today')
    w.run({ type: 'entry/subtask-add', id: w.e('one').id, text: 'a' })
    expect(cardFacts(w.s, w.e('one'), NOW)).toEqual({ estimate: '1h 30m planned', spent: null, steps: '0 of 1 steps' })
  })
  it('sums up what the day has become, and what it was', () => {
    const w = world()
    expect(planned(w.s, NOW)).toEqual({ title: 'Nothing is set for today.', why: 'The flow is there when you want it.', tasks: [], events: [] })
    w.run(answered(w.s, w.e('one').id, 'today', NOW)!)
    expect([planned(w.s, NOW).title, planned(w.s, NOW).why.startsWith('1 task, about 1h 30m')]).toEqual(['That is today.', true])
    w.run({ type: 'entry/complete', id: w.e('one').id })
    w.run(answered(w.s, w.e('two').id, 'tomorrow', NOW)!)
    expect(closed(w.s, NOW)).toMatchObject({ title: '1 cleared today', worked: null, tomorrow: 'Tomorrow: 1 task, two.' })
  })
})
