import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '../core/index'
import { againAt } from '../shared/siri'
import { answersOf, leaveOf } from './alarmkit'
import { loudOf, placeRings, PLACES_MOST, RING_IDS, ringAlarms, uuidOf } from './alarms'
import { ringOf } from './outside'
import { foundPlaces } from './places'

const did = vi.hoisted(() => ({ opened: [] as string[], started: [] as string[], days: [] as number[] }))
vi.mock('./taskacts', () => ({ openTask: (id: string) => did.opened.push(id), startTask: (id: string) => did.started.push(id), showCalendar: (t: number) => did.days.push(t) }))
vi.mock('./platform', () => ({ native: false, web: false }))
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: {} }))
import { answered, pressed } from './rings'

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

describe("a task's alarm on the phone", () => {
  const wake = () => run(world(), { type: 'entry/capture', text: 'alarm at 6pm to take the pills' }, { type: 'entry/capture', text: 'remind me to call the plumber at 5pm' })
  it('keeps repeating Android alarms on their own channel', () => {
    const list = ringAlarms(wake(), NOW, false, true)
    expect(list[0].channelId).toBe('reminders')
    expect(list.slice(1).map((n) => n.channelId)).toEqual(['alarms', 'alarms', 'alarms', 'alarms'])
  })

  it('is one of iOS where that is allowed, and then no notification as well', () => {
    const s = wake()
    // Said again until it is answered, where all there is are notifications.
    expect(ringAlarms(s, NOW).map((a) => a.title).filter((t) => t === 'take the pills').length).toBeGreaterThan(1)
    expect(ringAlarms(s, NOW, true).map((a) => a.title)).toEqual(['call the plumber'])
    const pills = s.entries.find((e) => e.title === 'take the pills')!.id
    expect(loudOf(s, NOW)).toEqual([{ id: expect.any(String), title: 'take the pills', body: expect.any(String), at: Date.parse('2026-12-28T18:00:00-05:00'), of: pills, kind: 'remind', when: expect.any(Number) }])
    // Reminders off is all of them.
    expect(loudOf(run(s, { type: 'settings/update', patch: { reminders: { ...s.settings.reminders, on: false } } }), NOW)).toEqual([])
  })
  it('keeps its id as long as it is the same, and has another for another time or name', () => {
    const s = wake()
    const [a] = loudOf(s, NOW)
    expect(a.id).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-8[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/)
    expect(loudOf(s, NOW + 3_600_000)[0].id).toBe(a.id)
    const to = (patch: object) => loudOf(run(s, { type: 'entry/update', id: a.of, patch }), NOW)[0].id
    expect(new Set([a.id, to({ remindAt: a.at + 60_000 }), to({ title: 'take the vitamins' })]).size).toBe(3)
    expect(to({ notes: 'with water' })).toBe(a.id)
    expect(new Set(Array.from({ length: 5000 }, (_, i) => uuidOf(`remind:${i}`))).size).toBe(5000)
  })
  it('reaches a phone that is closed the same way, by what its app can do', () => {
    const s = wake()
    const was = ringOf(s, NOW, 'phone-1')
    expect('loud' in was || 'places' in was).toBe(false)
    expect(was.alarms.some((a) => a.title === 'take the pills')).toBe(true)
    const is = ringOf(s, NOW, 'phone-1', false, { loud: true, places: true })
    expect(is.alarms.some((a) => a.title === 'take the pills')).toBe(false)
    expect(is.loud).toEqual(loudOf(s, NOW))
    expect(is.places).toEqual([])
  })
  it('is answered with nobody in reach, and the account hears of it once the page runs', () => {
    vi.setSystemTime(NOW + 5 * 60_000)
    let s = wake()
    const { of } = loudOf(s, NOW)[0]
    s = run(s, { type: 'entry/update', id: of, patch: { remindAt: NOW - 60_000 } })
    const engine = { get state() { return s }, dispatch: (a: Action) => void (s = run(s, a)) } as unknown as Parameters<typeof pressed>[0]
    const e = () => s.entries.find((x) => x.id === of)!
    pressed(engine, { of, at: NOW, text: 'heard' })
    expect([e().heard, e().remindAt]).toEqual([NOW, NOW - 60_000])
    pressed(engine, { of, at: NOW, text: String(NOW + 10 * 60_000) })
    expect(e().remindAt).toBe(NOW + 10 * 60_000)
    // It has been given another time since: that one stands.
    pressed(engine, { of, at: NOW - 1000, text: String(NOW + 8 * 60_000) })
    expect(e().remindAt).toBe(NOW + 10 * 60_000)
    vi.useRealTimers()
  })
  it('takes from the native part only what makes sense', () => {
    expect(answersOf([{ of: 'a', at: 5, text: 'heard' }, { of: 3, at: 5, text: 'heard' }, null, { of: 'a', text: 'heard' }])).toEqual([{ of: 'a', at: 5, text: 'heard' }])
    expect([leaveOf('allowed'), leaveOf('perhaps'), leaveOf(undefined)]).toEqual(['allowed', 'none', 'none'])
    expect([againAt('heard', NOW), againAt(String(NOW + 60_000), NOW), againAt(String(NOW - 1), NOW), againAt(String(NOW + 86_400_000), NOW)]).toEqual([null, NOW + 60_000, null, null])
  })
})

describe('a task that rings at a place', () => {
  const at = (name: string, more: object = {}) => ({ name, lat: 10, lng: -40, radius: 300, on: 'arrive' as const, ...more })
  const errands = (n: number) => {
    let s = world()
    for (let i = 0; i < n; i++) {
      s = run(s, { type: 'entry/add', title: `Errand ${i}`, ledgerId: null, estimateMin: null })
      s = { ...s, entries: s.entries.map((e) => (e.title === `Errand ${i}` ? { ...e, createdAt: NOW + i, place: at(`Shop ${i}`) } : e)) }
    }
    return s
  }

  it('is watched for from the newest on, never in the room of what rings at a time', () => {
    const s = errands(20)
    expect(placeRings(s, NOW, 0).map((p) => p.title)).toEqual(Array.from({ length: PLACES_MOST }, (_, i) => `Errand ${19 - i}`))
    expect(placeRings(s, NOW, 60)).toHaveLength(4)
    expect(placeRings(s, NOW, 64)).toEqual([])
  })
  it('says where, and is quiet once it is cleared, put off or taken off, or with reminders off', () => {
    const s = errands(1)
    const [{ id }] = s.entries
    expect(placeRings(s, NOW, 0)).toEqual([{ of: id, title: 'Errand 0', body: 'Arriving at Shop 0', lat: 10, lng: -40, radius: 300, on: 'arrive' }])
    expect(placeRings(run(s, { type: 'entry/update', id, patch: { place: at('Shop 0', { on: 'leave' }) } }), NOW, 0)[0]).toMatchObject({ body: 'Leaving Shop 0', on: 'leave' })
    const quiet: Action[] = [
      { type: 'entry/complete', id }, { type: 'entry/update', id, patch: { place: null } }, { type: 'entry/update', id, patch: { notBefore: NOW + 86_400_000 } },
      { type: 'settings/update', patch: { reminders: { ...s.settings.reminders, on: false } } },
    ]
    for (const a of quiet) expect(placeRings(run(s, a), NOW, 0)).toEqual([])
  })
  it('has the buttons of a reminder: in ten minutes is a time, and the place stays', () => {
    let s = errands(1)
    const [{ id }] = s.entries
    const engine = { get state() { return s }, act: (a: Action) => void (s = run(s, a)), dispatch: () => {} } as unknown as Parameters<typeof answered>[0]
    vi.setSystemTime(NOW)
    answered(engine, 'later', { kind: 'place', of: id, when: 0 })
    expect(s.entries[0]).toMatchObject({ remindAt: NOW + 10 * 60_000, place: { name: 'Shop 0' } })
    answered(engine, 'tap', { kind: 'place', of: id, when: 0 })
    expect(did.opened).toEqual([id])
    answered(engine, 'done', { kind: 'place', of: id, when: 0 })
    expect(s.entries[0].doneAt).toBe(NOW)
    vi.useRealTimers()
  })
  it('is looked up by Apple, and only what has a point counts', () => {
    expect(foundPlaces([{ name: 'Library', address: '1 Market Square', lat: 1, lng: 2 }, { name: 'Nowhere' }, { name: '', lat: 1, lng: 2 }, null])).toEqual([{ name: 'Library', address: '1 Market Square', lat: 1, lng: 2 }])
    expect(foundPlaces('no')).toEqual([])
  })
})

describe('the native parts', () => {
  const swift = readFileSync('mobile/ios/App/App/SiriServer.swift', 'utf8')
  const fields = (name: string) => [...new RegExp(`struct ${name}: Decodable, Sendable \\{([^}]*)\\}`).exec(swift)![1].matchAll(/^\s+(?:let|var) (\w+):/gm)].map((m) => m[1]).sort()
  it('read an alarm and a place by the fields they are sent with', () => {
    let s = run(world(), { type: 'entry/capture', text: 'alarm at 6pm to take the pills' })
    s = { ...s, entries: s.entries.map((e) => ({ ...e, place: { name: 'Shop', lat: 1, lng: 2, radius: 100, on: 'arrive' as const } })) }
    expect(Object.keys(loudOf(s, NOW)[0]).sort()).toEqual(fields('Loud'))
    expect(Object.keys(placeRings(s, NOW, 0)[0]).sort()).toEqual(fields('Place'))
    expect(fields('Ring')).toEqual(['alarms', 'clear', 'loud', 'places'])
  })
})
