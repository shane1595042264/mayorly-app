import { describe, expect, it } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '@core/index'
import { Ringer, type Up } from './ringer'

const MIN = 60_000
const T0 = Date.UTC(2026, 11, 28, 14, 0)
const world = () => {
  const s = emptyState()
  s.settings.calendar.tz = 'UTC'
  s.settings.reminders = { ...s.settings.reminders, morningMin: null }
  const w = { s: s as MayorlyState, now: T0, free: true, sounds: [] as string[], up: [] as Up[], n: 0, kept: null as unknown }
  const run = (a: Action) => void (w.s = reduce(w.s, a, { now: w.now, newId: () => `i${++w.n}`, random: () => 0.5, device: 'mac' }).state)
  const open = () => new Ringer({
    state: () => w.s, now: () => w.now, load: () => w.kept, keep: (k) => void (w.kept = structuredClone(k)), log: () => {}, free: () => w.free, clock: (t) => new Date(t).toISOString().slice(11, 16),
    show: (up, fresh) => { w.up = up; if (fresh) w.sounds.push(fresh.title) },
  })
  return { w, run, open }
}
const event = (title: string, start: number): Action => ({ type: 'calendar/event-add', title, start, end: start + 60 * MIN })

describe('reminders on a computer', () => {
  it('rings once, and not again after a restart', () => {
    const { w, run, open } = world()
    let r = open()
    r.tick()
    run(event('Dentist', T0 + 30 * MIN))
    w.now = T0 + 19 * MIN
    r.tick()
    expect(w.sounds).toEqual([])
    w.now = T0 + 20 * MIN
    r.tick()
    r.tick()
    expect([w.sounds, w.up.map((x) => x.says)]).toEqual([['Dentist'], ['In 10 minutes, 2:30 PM']])
    r = open()
    w.now += 1000
    r.tick()
    expect(w.sounds).toEqual(['Dentist'])
  })

  it('says what was missed while the computer slept, and nothing of the day before', () => {
    const { w, run, open } = world()
    const r = open()
    r.tick()
    run(event('Dentist', T0 + 30 * MIN))
    run({ type: 'entry/capture', text: 'remind me to call mom at 3pm' })
    w.now = T0 + 3 * 60 * MIN
    r.tick()
    expect(w.up.map((x) => [x.title, x.late, x.says])).toEqual([['call mom', true, 'Missed: 15:00'], ['Dentist', true, 'Missed: 14:30']])
    const { w: b, run: go, open: again } = world()
    again().save()
    go(event('Dentist', T0 + 30 * MIN))
    b.now = T0 + 20 * 60 * MIN
    again().tick()
    expect(b.up).toEqual([])
  })

  it('waits while nobody can see it, and comes as they can', () => {
    const { w, run, open } = world()
    const r = open()
    run(event('Dentist', T0 + 30 * MIN))
    w.free = false
    w.now = T0 + 20 * MIN
    r.tick()
    expect(w.up).toEqual([])
    w.free = true
    w.now += 30_000
    r.tick()
    expect(w.up.map((x) => [x.title, x.late])).toEqual([['Dentist', false]])
  })

  it('goes once the task is cleared, and an event five minutes into it', () => {
    const { w, run, open } = world()
    const r = open()
    run({ type: 'entry/capture', text: 'remind me to call mom at 2:20pm' })
    run(event('Dentist', T0 + 30 * MIN))
    w.now = T0 + 20 * MIN
    r.tick()
    expect(w.up).toHaveLength(2)
    run({ type: 'entry/complete', id: w.s.entries[0].id })
    r.tick()
    expect(w.up.map((x) => x.title)).toEqual(['Dentist'])
    w.now = T0 + 36 * MIN
    r.tick()
    expect(w.up).toEqual([])
  })

  it('puts an event off here, and a task in the account', () => {
    const { w, run, open } = world()
    const r = open()
    run({ type: 'entry/capture', text: 'remind me to call mom at 2:20pm' })
    run(event('Dentist', T0 + 30 * MIN))
    w.now = T0 + 20 * MIN
    r.tick()
    r.later(w.up.find((x) => x.kind === 'event')!.id, 5)
    run({ type: 'entry/update', id: w.s.entries[0].id, patch: { remindAt: w.now + 10 * MIN } })
    r.answer(w.up[0].id)
    expect(w.up).toEqual([])
    w.now = T0 + 25 * MIN
    r.tick()
    expect(w.up.map((x) => [x.title, x.says])).toEqual([['Dentist', 'At 14:30']])
    w.now = T0 + 30 * MIN
    r.tick()
    expect(w.sounds.filter((x) => x === 'call mom')).toHaveLength(2)
  })

  it('rings again until somebody answers, on any device, and not for what is being done', () => {
    const { w, run, open } = world()
    const r = open()
    r.tick()
    run({ type: 'settings/update', patch: { reminders: { ...w.s.settings.reminders, again: 10 } } })
    run({ type: 'entry/capture', text: 'remind me to water the ferns at 3pm' })
    const id = w.s.entries.at(-1)!.id
    const at = Date.UTC(2026, 11, 28, 15, 0)
    for (const min of [0, 5, 10]) (w.now = at + min * MIN), r.tick()
    expect([w.sounds.length, w.up.length, w.up[0].says]).toEqual([2, 1, 'Again, from 3 PM'])
    // Answered on a phone meanwhile: the card goes, and nothing comes after it.
    w.now = at + 12 * MIN
    run({ type: 'entry/update', id, patch: { heard: w.now } })
    for (const min of [12, 20, 30, 40]) (w.now = at + min * MIN), r.tick()
    expect([w.sounds.length, w.up.length]).toEqual([2, 0])
  })

  it('says nothing of a planned session that is what is being done', () => {
    const { w, run, open } = world()
    w.s.settings.reminders = { ...w.s.settings.reminders, plan: true }
    run({ type: 'entry/capture', text: 'letter' })
    run({ type: 'entry/capture', text: 'form' })
    const [a, b] = w.s.entries.map((e) => e.id)
    const at = { of: 1, chunk: 0, late: false, seq: 0, assumed: false }
    w.s.calendar.blocks = [{ ...at, id: 'x', entryId: a, start: T0 + 10 * MIN, end: T0 + 20 * MIN }, { ...at, id: 'y', entryId: b, start: T0 + 20 * MIN, end: T0 + 30 * MIN }]
    run({ type: 'desk/deploy', mode: 'pomodoro', entryId: a })
    const r = open()
    w.now = T0 + 11 * MIN
    r.tick()
    expect(w.up).toEqual([])
    w.now = T0 + 21 * MIN
    r.tick()
    expect(w.up.map((x) => x.title)).toEqual(['form'])
  })

  it('sounds an alarm again until it is answered, and before any other reminder', () => {
    const { w, run, open } = world()
    const r = open()
    run({ type: 'entry/capture', text: 'alarm at 2:10pm to take the pills' })
    run({ type: 'entry/capture', text: 'remind me to call mom at 2:10pm' })
    w.sounds = []
    for (const m of [10, 15, 20]) {
      w.now = T0 + m * MIN
      r.tick()
      r.tick()
    }
    expect(w.sounds.filter((x) => x === 'take the pills')).toHaveLength(3)
    // The two came at once, and the alarm is the one that is heard. One card of it, however often it has rung, and in front.
    expect(w.sounds).toHaveLength(3)
    expect(w.up.map((x) => [x.title, !!x.alarm])).toEqual([['take the pills', true], ['call mom', false]])
    run({ type: 'entry/update', id: w.s.entries[0].id, patch: { heard: w.now } })
    w.now = T0 + 25 * MIN
    r.tick()
    expect(w.up.map((x) => x.title)).toEqual(['call mom'])
  })

})
