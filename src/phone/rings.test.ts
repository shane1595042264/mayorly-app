import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '../core/index'
import { RING_IDS, ringAlarms } from './alarms'

const did = vi.hoisted(() => ({ opened: [] as string[], started: [] as string[], days: [] as number[] }))
vi.mock('./taskacts', () => ({ openTask: (id: string) => did.opened.push(id), startTask: (id: string) => did.started.push(id), showCalendar: (t: number) => did.days.push(t) }))
vi.mock('./platform', () => ({ native: false }))
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: {} }))
import { answered } from './rings'

const TZ = 'America/New_York'
const NOW = Date.parse('2026-12-28T10:00:00-05:00')
let n = 0
const run = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: NOW, newId: () => `n${++n}`, random: () => 0.5, device: 'phone-1' }).state, s)
const world = () => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  s.settings.reminders = { ...s.settings.reminders, morningMin: null }
  return s
}
beforeEach(() => Object.values(did).forEach((x) => (x.length = 0)))

describe('reminders on the phone', () => {
  it('sets what rings in the days to come, the soonest first, with buttons on what is a task', () => {
    const s = run(world(), { type: 'entry/capture', text: 'remind me to call the plumber at 5pm' }, { type: 'calendar/event-add', title: 'Dentist', start: Date.parse('2026-12-28T14:00:00-05:00'), end: Date.parse('2026-12-28T15:00:00-05:00') })
    const all = ringAlarms(s, NOW)
    expect(all.map((a) => [a.id, a.title, a.schedule.at.toISOString(), a.actionTypeId])).toEqual([
      [RING_IDS[0], 'Dentist', '2026-12-28T18:50:00.000Z', undefined], [RING_IDS[1], 'call the plumber', '2026-12-28T22:00:00.000Z', 'task'],
    ])
  })
  it('never sets more than it has numbers for, and none with reminders off', () => {
    const lines = Array.from({ length: 20 }, (_, i): Action => ({ type: 'entry/capture', text: `remind me to do thing ${i} in ${i + 1} hours` }))
    const s = run(world(), ...lines)
    expect(ringAlarms(s, NOW).map((a) => a.id)).toEqual(RING_IDS)
    expect(ringAlarms(run(s, { type: 'settings/update', patch: { reminders: { ...s.settings.reminders, on: false } } }), NOW)).toEqual([])
  })
  it('does what its buttons say', () => {
    let s = run(world(), { type: 'entry/capture', text: 'remind me to call the plumber at 5pm' }, { type: 'entry/add', title: 'Water the ferns', ledgerId: null, estimateMin: null })
    const [call, ferns] = s.entries.map((e) => e.id)
    const engine = { get state() { return s }, act: (a: Action) => void (s = run(s, a)) } as unknown as Parameters<typeof answered>[0]
    const about = (of: string) => ({ kind: 'remind' as const, of, when: NOW })
    vi.setSystemTime(NOW)
    answered(engine, 'later', about(call))
    expect(s.entries[0].remindAt).toBe(NOW + 10 * 60_000)
    answered(engine, 'done', about(call))
    expect(s.entries[0].doneAt).toBe(NOW)
    // Done already: a tap on what was still lying there opens nothing.
    answered(engine, 'tap', about(call))
    answered(engine, 'tap', about(ferns))
    answered(engine, 'start', about(ferns))
    answered(engine, 'tap', { kind: 'event', of: 'ev', when: NOW + 5 })
    expect(did).toEqual({ opened: [ferns], started: [ferns], days: [NOW + 5] })
    vi.useRealTimers()
  })
})

describe('one that rings until it is answered', () => {
  it('leaves room for the reminders after it, and an answer here ends it', () => {
    let s = world()
    for (let i = 0; i < 6; i++) s = run(s, { type: 'entry/capture', text: `remind me to water fern ${i + 1} at ${i + 1}pm` })
    s = run(s, { type: 'settings/update', patch: { reminders: { ...s.settings.reminders, again: 10, morningMin: null } } })
    const all = ringAlarms(s, NOW)
    expect(all.length).toBeLessThanOrEqual(RING_IDS.length)
    expect(new Set(all.map((a) => a.title)).size).toBe(6)
    expect(all.filter((a) => a.body.startsWith('Again')).length).toBe(6)
    const acts: Action[] = []
    const engine = { state: s, act: (a: Action) => void acts.push(a), dispatch: (a: Action) => void acts.push(a) }
    answered(engine, 'done', { kind: 'remind', of: s.entries[0].id, when: NOW })
    expect(acts.map((a) => a.type)).toEqual(['entry/update', 'entry/complete'])
    answered(engine, 'later', { kind: 'remind', of: s.entries[0].id, when: NOW })
    expect(acts).toHaveLength(3)
  })
})
