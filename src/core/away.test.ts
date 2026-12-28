import { describe, expect, it } from 'vitest'
import './frozen.setup'
import {
  awaySince, balance, blockView, couchTomatoes, entryTomatoes, leftAt, migrate, onDeskId, reduce, sampleState, thereNow, unheld,
  type Action, type HudEvent, type MayorlyState, type Settings,
} from './index'

// A computer closed, or its screen locked, with the timer left going (MAYOR-77): the block in progress runs to its
// end, a rest may follow it, and whatever comes next waits for somebody, on every copy of the desk alike.

const T0 = Date.parse('2026-12-22T15:00:00Z')
const MIN = 60_000
const HOUR = 60 * MIN
let n = 0

const step = (s: MayorlyState, a: Action, now: number, device = 'mac'): { state: MayorlyState; events: HudEvent[] } =>
  reduce(s, a, { now, newId: () => `n${++n}`, random: () => 0.5, device })
const run = (s: MayorlyState, a: Action, now: number, device = 'mac') => step(s, a, now, device).state
const act = (s: MayorlyState, a: Action, now: number, device = 'mac', asked = false) => run(run(s, { type: 'desk/claim', name: device, ...(asked ? { asked } : {}) }, now, device), a, now, device)
const copy = (s: MayorlyState) => JSON.parse(JSON.stringify(s)) as MayorlyState
/** On the desk as a blitz from before 2026-12-27 has it: a block that counts up, with no end. */
const endless = (s: MayorlyState): MayorlyState => ({ ...s, desk: { ...s.desk, block: { ...s.desk.block!, durationMs: null } } })

function account(settings: Partial<Settings> = {}, coins = 0) {
  let s: MayorlyState = { ...sampleState(T0 - HOUR, () => `s${++n}`), entries: [], leisure: [], tokens: [], segments: [], sittings: [], supersets: [] }
  s = run(s, { type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, longRestMin: 15, longRestEvery: 4, autoStartFocus: true, autoStartRest: true, runWhenClosed: true, ...settings } }, T0 - HOUR)
  for (const text of ['legal: Report', 'legal: Dishes ~10']) s = run(s, { type: 'entry/capture', text }, T0 - HOUR)
  s = run(s, { type: 'leisure/add', title: 'Hades' }, T0 - HOUR)
  if (coins) s = { ...s, tokens: [{ id: 'gift', at: T0 - HOUR, amount: coins, reason: 'harvest', tomatoes: coins, sittingId: 'old' }] }
  const id = (title: string) => (s.entries.find((e) => e.title === title) ?? s.leisure.find((x) => x.title === title))!.id
  return { s, report: id('Report'), dishes: id('Dishes'), hades: id('Hades') }
}
const minutes = (s: MayorlyState, id: string, now: number) => s.segments.filter((x) => (x.entryId === id || x.leisureId === id) && x.kind !== 'rest').reduce((ms, x) => ms + (x.end ?? now) - x.start, 0) / MIN

describe('a computer closed with the timer going', () => {
  it('pauses as it closes with the setting off, as it always has', () => {
    const { s, report } = account({ runWhenClosed: false })
    const shut = run(act(s, { type: 'desk/select', entryId: report }, T0), { type: 'desk/leave', at: T0 + 10 * MIN }, T0 + 10 * MIN)
    expect(shut.desk.status).toBe('paused')
    expect(shut.desk.away).toBeUndefined()
    // The last word on this desk: that it stopped as its computer went.
    expect(shut.words?.at(-1)).toEqual({ at: T0 + 10 * MIN, by: 'mac', kind: 'away' })
    expect(minutes(run(shut, { type: 'desk/back' }, T0 + 9 * HOUR), report, T0 + 9 * HOUR)).toBe(10)
  })

  it('runs the block to its end and the rest after it, and the next one waits, however long it stays shut', () => {
    const { s, report } = account()
    const shut = run(act(s, { type: 'desk/select', entryId: report }, T0), { type: 'desk/leave', at: T0 + 10 * MIN }, T0 + 10 * MIN)
    expect(shut.desk.status).toBe('running')
    const now = T0 + 9 * HOUR
    const { state: open, events } = step(shut, { type: 'desk/back' }, now)
    expect(minutes(open, report, now)).toBe(25)
    expect(entryTomatoes(open, report, now)).toBe(1)
    expect(open.desk).toMatchObject({ status: 'ready', runStartedAt: null, block: { kind: 'focus', entryId: report } })
    expect(open.desk.away).toBeUndefined()
    expect(open.segments.at(-1)).toMatchObject({ kind: 'rest', start: T0 + 25 * MIN, end: T0 + 30 * MIN })
    // Each said as of when it happened.
    expect(events.filter((e) => e.type === 'block').map((e) => [e.at - T0, e.type === 'block' && e.started])).toEqual([[25 * MIN, true], [30 * MIN, false]])
    // Somebody is there again: the next block, once started, goes on to the ones after it as usual.
    const later = run(act(open, { type: 'desk/resume' }, now), { type: 'desk/tick' }, now + 40 * MIN)
    expect(later.desk).toMatchObject({ status: 'running', block: { kind: 'focus' } })
  })

  it('told twice, locked and then closed, is told once', () => {
    const { s, report } = account()
    const shut = run(act(s, { type: 'desk/select', entryId: report }, T0), { type: 'desk/leave', at: T0 + 10 * MIN }, T0 + 10 * MIN)
    expect(run(shut, { type: 'desk/leave', at: T0 + 11 * MIN }, T0 + 11 * MIN)).toBe(shut)
  })

  it('closed as it was picked up, or by a clock set back since, has nobody there all the same', () => {
    const { s, report } = account()
    const on = act(s, { type: 'desk/select', entryId: report }, T0)
    for (const at of [T0, T0 - MIN]) expect(awaySince(run(on, { type: 'desk/leave', at }, at).desk)).toBe(T0)
  })

  it('looked at every second, by a screen that is only locked, comes to the same', () => {
    const { s, report } = account()
    let shut = run(act(s, { type: 'desk/select', entryId: report }, T0), { type: 'desk/leave', at: T0 + 10 * MIN }, T0 + 10 * MIN)
    for (let t = T0 + 10 * MIN; t <= T0 + 2 * HOUR; t += 20_000) shut = run(shut, { type: 'desk/tick' }, t)
    expect(shut.desk.status).toBe('ready')
    expect(minutes(shut, report, T0 + 2 * HOUR)).toBe(25)
  })

  it('waits at the rest when rests wait for you', () => {
    const { s, report } = account({ autoStartRest: false })
    const open = run(run(act(s, { type: 'desk/select', entryId: report }, T0), { type: 'desk/leave', at: T0 + 10 * MIN }, T0 + 10 * MIN), { type: 'desk/back' }, T0 + 3 * HOUR)
    expect(open.desk).toMatchObject({ status: 'ready', block: { kind: 'rest' } })
    expect(minutes(open, report, T0 + 3 * HOUR)).toBe(25)
  })

  it('opened before the end, it simply went on, and what follows starts by itself', () => {
    const { s, report } = account()
    const open = run(run(act(s, { type: 'desk/select', entryId: report }, T0), { type: 'desk/leave', at: T0 + 10 * MIN }, T0 + 10 * MIN), { type: 'desk/back' }, T0 + 20 * MIN)
    expect(blockView(open, T0 + 20 * MIN)).toMatchObject({ elapsedMs: 20 * MIN, status: 'running' })
    const later = run(open, { type: 'desk/tick' }, T0 + 40 * MIN)
    expect(later.desk).toMatchObject({ status: 'running', block: { kind: 'focus' } })
    expect(minutes(later, report, T0 + 40 * MIN)).toBe(35)
  })

  it('a pick made before anything else said somebody was back counts what ran first', () => {
    const { s, report, dishes } = account()
    const shut = run(act(s, { type: 'desk/select', entryId: report }, T0), { type: 'desk/leave', at: T0 + 10 * MIN }, T0 + 10 * MIN)
    const now = T0 + 5 * HOUR
    const picked = act(shut, { type: 'desk/select', entryId: dishes }, now)
    expect(minutes(picked, report, now)).toBe(25)
    expect(onDeskId(picked)).toBe(dishes)
    expect(picked.desk).toMatchObject({ status: 'running', runStartedAt: now })
    expect(picked.desk.away).toBeUndefined()
  })

  it('the next slot of a superset waits like any block', () => {
    const { s, report, dishes } = account()
    const both = run(s, { type: 'superset/save', superset: { id: 'ss', name: 'Two', slots: [{ id: 'a', target: { kind: 'entry', entryId: report }, minutes: 20 }, { id: 'b', target: { kind: 'entry', entryId: dishes }, minutes: 20 }], rounds: 3, restMin: 5, roundRestMin: 10, order: 'fixed', onClear: 'next-in-ledger' } } as Action, T0)
    const on = act(both, { type: 'desk/deploy', mode: 'superset', supersetId: 'ss' } as Action, T0)
    const open = run(run(on, { type: 'desk/leave', at: T0 + 5 * MIN }, T0 + 5 * MIN), { type: 'desk/back' }, T0 + 4 * HOUR)
    const now = T0 + 4 * HOUR
    expect(open.desk.status).toBe('ready')
    expect(minutes(open, report, now) + minutes(open, dishes, now)).toBe(20)
  })

  it('the flow is as any pomodoro: its block ends, and the one after the rest waits', () => {
    const { s, dishes } = account()
    const open = run(run(act(s, { type: 'desk/deploy', mode: 'blitz', entryId: dishes } as Action, T0), { type: 'desk/leave', at: T0 + 4 * MIN }, T0 + 4 * MIN), { type: 'desk/back' }, T0 + 6 * HOUR)
    expect(open.desk).toMatchObject({ status: 'ready', plan: { mode: 'blitz' }, block: { kind: 'focus', entryId: dishes, durationMs: 25 * MIN } })
    expect(minutes(open, dishes, T0 + 6 * HOUR)).toBe(25)
  })

  it('a block with no end, of an older app, runs for a focus block, then pauses; past that, where you left', () => {
    const { s, report } = account()
    const blitz = endless(act(s, { type: 'desk/deploy', mode: 'blitz', entryId: report } as Action, T0))
    const shut = (x: MayorlyState, at: number) => run(run(x, { type: 'desk/leave', at }, at), { type: 'desk/back' }, T0 + 6 * HOUR)
    const over = shut(blitz, T0 + 4 * MIN)
    expect(over.desk).toMatchObject({ status: 'paused', bankMs: 25 * MIN, block: { entryId: report } })
    expect(minutes(over, report, T0 + 6 * HOUR)).toBe(25)
    expect(minutes(shut(blitz, T0 + 40 * MIN), report, T0 + 6 * HOUR)).toBe(40)
    // Only locked, it stops there at once, not at the next thing the clock is due for.
    expect(run(run(blitz, { type: 'desk/leave', at: T0 + 4 * MIN }, T0 + 4 * MIN), { type: 'desk/tick' }, T0 + 25 * MIN).desk.status).toBe('paused')
    // Going on adds to what it had, to the end of the next one.
    const on = act(over, { type: 'desk/resume' }, T0 + 6 * HOUR)
    expect(blockView(on, T0 + 6 * HOUR + MIN)).toMatchObject({ elapsedMs: 26 * MIN, remainingMs: 24 * MIN })
  })

  it('the couch takes the coins of its block and no more', () => {
    const { s, hades } = account({}, 5)
    const open = run(run(act(s, { type: 'desk/select', leisureId: hades }, T0), { type: 'desk/leave', at: T0 + 5 * MIN }, T0 + 5 * MIN), { type: 'desk/back' }, T0 + 9 * HOUR)
    expect(couchTomatoes(open, hades, T0 + 9 * HOUR)).toBe(1)
    expect(balance(open)).toBe(4)
    expect(open.desk).toMatchObject({ status: 'ready', block: { kind: 'leisure' } })
  })
})

describe('the same desk from another device', () => {
  const closed = () => {
    const { s, report, dishes } = account()
    return { doc: run(act(s, { type: 'desk/select', entryId: report }, T0), { type: 'desk/leave', at: T0 + 10 * MIN }, T0 + 10 * MIN), report, dishes }
  }
  const held = (doc: MayorlyState, at: number) => run({ ...account({ runWhenClosed: false }).s }, { type: 'sync/replace', state: copy(doc) }, at, 'phone-1')

  it('is not taken for a computer that went away', () => {
    const { doc } = closed()
    expect(awaySince(doc.desk)).toBe(T0 + 10 * MIN)
    expect(leftAt(doc, T0 + 9 * HOUR, T0 + 10 * MIN)).toBeNull()
    expect(leftAt(doc, T0 + 9 * HOUR, null)).toBeNull()
  })

  it('taken over in the middle goes on there; taken over long after, it had its one block', () => {
    const { doc, report } = closed()
    const phone = held(doc, T0 + 12 * MIN)
    expect(phone.desk.heldAt).toBe(T0 + 12 * MIN)
    const early = act(phone, { type: 'desk/tick' }, T0 + 15 * MIN, 'phone-1')
    expect(blockView(early, T0 + 15 * MIN)).toMatchObject({ elapsedMs: 15 * MIN, status: 'running' })
    expect(early.desk.away).toBeUndefined()
    // The phone in hand: its blocks go on by themselves again.
    expect(run(early, { type: 'desk/tick' }, T0 + 40 * MIN, 'phone-1').desk).toMatchObject({ status: 'running', block: { kind: 'focus' } })
    const late = act(phone, { type: 'desk/tick' }, T0 + 5 * HOUR, 'phone-1')
    expect(minutes(late, report, T0 + 5 * HOUR)).toBe(25)
    expect(late.desk).toMatchObject({ status: 'ready', device: { id: 'phone-1' } })
    // And the laptop, opened after that, hears of it with its own clock caught up, or not yet: the same time either way.
    for (const mac of [doc, run(doc, { type: 'desk/back' }, T0 + 6 * HOUR)]) {
      const after = run(mac, { type: 'sync/merge', state: copy(late), syncedAt: T0, computer: true }, T0 + 6 * HOUR)
      expect(minutes(after, report, T0 + 6 * HOUR)).toBe(25)
      expect(after.desk.device?.id).toBe('phone-1')
      expect(after.segments.filter((x) => x.end === null)).toEqual([])
    }
  })

  it('an agent asked meanwhile acts on it as it stands by then, and what it starts runs its block and waits too', () => {
    const { doc, report, dishes } = closed()
    const now = T0 + 5 * HOUR
    const caught = run(run(copy(doc), { type: 'desk/claim', name: 'mac', asked: true }, now), { type: 'desk/tick' }, now)
    expect(minutes(caught, report, now)).toBe(25)
    expect(caught.desk.status).toBe('ready')
    const started = run(caught, { type: 'desk/select', entryId: dishes }, now)
    expect(started.desk.status).toBe('running')
    const later = run(started, { type: 'desk/tick' }, now + 8 * HOUR)
    expect(minutes(later, dishes, now + 8 * HOUR)).toBe(25)
    expect(later.desk.status).toBe('ready')
  })

  it('a stand down there leaves it closed: what an agent starts next is under the same rule', () => {
    const { doc, dishes } = closed()
    const now = T0 + HOUR
    const asked = (s: MayorlyState, a: Action, at: number) => act(copy(s), a, at, 'mac', true)
    const over = asked(doc, { type: 'desk/standDown' }, now)
    expect(over.desk).toMatchObject({ status: 'idle', away: T0 + 10 * MIN })
    const next = run(asked(over, { type: 'desk/select', entryId: dishes }, now + MIN), { type: 'desk/tick' }, now + 9 * HOUR)
    expect(minutes(next, dishes, now + 9 * HOUR)).toBe(25)
  })

  it('a claim made by an older build, which does not end it, does all the same', () => {
    const { doc } = closed()
    const old: MayorlyState = { ...doc, desk: { ...doc.desk, device: { id: 'pc', name: 'pc', at: T0 + 20 * MIN } } }
    expect(awaySince(old.desk)).toBeNull()
    expect(run(old, { type: 'desk/tick' }, T0 + 40 * MIN, 'pc').desk).toMatchObject({ status: 'running', block: { kind: 'focus' } })
  })

  it('held here and let go of keeps it closed over there', () => {
    const { doc } = closed()
    const phone = held(doc, T0 + 12 * MIN)
    expect(run(phone, { type: 'desk/back' }, T0 + 13 * MIN, 'phone-1')).toBe(phone)
    expect(awaySince(unheld(phone).desk)).toBe(T0 + 10 * MIN)
  })

  it('a block with no end that stopped on one nobody could hear from is no longer than that, though another computer went on from it later', () => {
    const { s, report, dishes } = account()
    const blitz = run(endless(act(s, { type: 'desk/deploy', mode: 'blitz', entryId: report }, T0)), { type: 'desk/tick' }, T0 + 26 * MIN)
    const pc = act(run(s, { type: 'sync/replace', state: copy(blitz) }, T0 + 26 * MIN, 'pc'), { type: 'desk/select', entryId: dishes }, T0 + 40 * MIN, 'pc')
    // It heard of the first tomato, the next is due at 50 minutes, and it took the laptop to be at it still.
    expect(minutes(pc, report, T0 + 40 * MIN)).toBe(40)
    const now = T0 + HOUR
    const shut = run(run(blitz, { type: 'desk/leave', at: T0 + 28 * MIN }, T0 + 28 * MIN), { type: 'desk/back' }, now - MIN)
    expect([shut.desk.status, minutes(shut, report, now), shut.words?.at(-1)]).toEqual(['paused', 28, { at: T0 + 28 * MIN, by: 'mac', kind: 'away' }])
    for (const [one, other, device] of [[shut, pc, 'mac'], [pc, shut, 'pc']] as const) {
      const x = run(one, { type: 'sync/merge', state: copy(other), syncedAt: T0, computer: true }, now, device)
      expect([device, minutes(x, report, now), minutes(x, dishes, now), x.desk.device?.id]).toEqual([device, 28, 20, 'pc'])
    }
  })

  it('is not stopped by a line captured where nobody had heard that somebody was back at it', () => {
    const { doc, report } = closed()
    // The phone hears that it was closed, then has no signal. The Mac is opened again and worked on.
    const phone = held(doc, T0 + 12 * MIN)
    const mac = run(run(doc, { type: 'desk/back' }, T0 + 12 * MIN), { type: 'desk/tick' }, T0 + 36 * MIN)
    expect(mac.desk).toMatchObject({ status: 'running', block: { kind: 'focus' } })
    const line = act(phone, { type: 'entry/capture', text: 'Idea' }, T0 + 38 * MIN, 'phone-1')
    expect(line.desk.status).toBe('ready')
    const now = T0 + 40 * MIN
    const after = run(mac, { type: 'sync/merge', state: copy(line), syncedAt: T0, computer: true }, now)
    expect(after.desk).toMatchObject({ status: 'running', device: { id: 'mac' }, block: { entryId: report } })
    expect(minutes(run(after, { type: 'desk/tick' }, now + 10 * MIN), report, now + 10 * MIN)).toBe(45)
    expect(after.entries.some((e) => e.title === 'Idea')).toBe(true)
    // The phone holds it again as soon as it hears.
    const told = run(line, { type: 'sync/replace', state: copy(after) }, now + MIN, 'phone-1')
    expect(told.desk).toMatchObject({ heldAt: now + MIN, device: { id: 'mac' } })
    // Still closed, it had come to its end by then, whether its own clock has caught up with that or not: the phone has it.
    for (const shut of [doc, run(doc, { type: 'desk/tick' }, now)]) {
      const over = run(shut, { type: 'sync/merge', state: copy(line), syncedAt: T0, computer: true }, now)
      expect(over.desk).toMatchObject({ status: 'ready', device: { id: 'phone-1' } })
      expect(minutes(over, report, now)).toBe(25)
      expect(over.segments.filter((x) => x.end === null)).toEqual([])
    }
  })

  it('shows its clock as far as it went there, on every device that holds it', () => {
    const { s, report, dishes, hades } = account({}, 5)
    const start = { pomodoro: { type: 'desk/select', entryId: report }, couch: { type: 'desk/select', leisureId: hades }, flow: { type: 'desk/deploy', mode: 'blitz', entryId: dishes }, 'no end': { type: 'desk/deploy', mode: 'blitz', entryId: report } } as Record<string, Action>
    const at = (doc: MayorlyState, heard: number, min: number) => {
      const t = thereNow(held(doc, T0 + heard * MIN), T0 + min * MIN)!
      return [t.elapsedMs / MIN, t.over]
    }
    for (const [name, a] of Object.entries(start)) {
      const open = name === 'no end' ? endless(act(s, a, T0)) : act(s, a, T0)
      const shut = run(open, { type: 'desk/leave', at: T0 + 4 * MIN }, T0 + 4 * MIN)
      const end = 25
      for (const heard of [5, 190]) {
        expect(at(shut, heard, 190), `${name}, closed, heard at ${heard}`).toEqual([end, true])
        if (heard < end) expect(at(shut, heard, end - 1), `${name}, closed`).toEqual([end - 1, false])
      }
      // At an open computer one with no end goes on, and any other block's end is told as it comes.
      expect(at(open, 5, 24), `${name}, open`).toEqual([24, false])
      expect(at(open, 5, 50), `${name}, open`).toEqual(name === 'no end' ? [50, false] : [25, true])
    }
    // Here, or held by nobody, there is nothing to say.
    expect(thereNow(s, T0)).toBeNull()
    // A phone's blocks turn over by themselves: its next one runs by now.
    const phone = act(s, start.pomodoro, T0, 'phone-1')
    const mac = run({ ...account().s }, { type: 'sync/replace', state: copy(phone) }, T0 + 5 * MIN, 'mac')
    expect(thereNow(mac, T0 + 40 * MIN)).toMatchObject({ elapsedMs: 25 * MIN, over: false })
  })

  it('an agent may leave it going on a computer that pauses when it closes', () => {
    const { s, report } = account({ runWhenClosed: false })
    const on = run(act(s, { type: 'desk/select', entryId: report }, T0, 'mac', true), { type: 'desk/leave', at: T0, on: true }, T0)
    const open = run(on, { type: 'desk/back' }, T0 + 9 * HOUR)
    expect(minutes(open, report, T0 + 9 * HOUR)).toBe(25)
    expect(open.desk.status).toBe('ready')
  })
})

describe('the setting', () => {
  it('is off until asked for, belongs to the computer, and is kept by a save', () => {
    expect(migrate({ schema: 1 })!.settings.runWhenClosed).toBe(false)
    const { s } = account()
    expect(run(s, { type: 'settings/update', patch: { runWhenClosed: 'yes' as unknown as boolean } }, T0).settings.runWhenClosed).toBe(false)
    expect(migrate(copy(s))!.settings.runWhenClosed).toBe(true)
    const theirs = copy(s)
    theirs.settings.runWhenClosed = false
    expect(run(s, { type: 'sync/replace', state: theirs }, T0).settings.runWhenClosed).toBe(true)
  })
})
