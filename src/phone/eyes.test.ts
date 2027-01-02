import { describe, expect, it, vi } from 'vitest'
import { reduce, sampleState, type Action, type MayorlyState } from '@core/index'
import { alarmsOf, courseOf, NO_PLAN, planned } from './alarms'
import { glanceOf, type Glance } from './glance'

vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: {} }))
vi.mock('./platform', () => ({ native: false }))
vi.mock('@capacitor/haptics', () => ({ Haptics: {}, ImpactStyle: {}, NotificationType: {} }))
const { eyesLeft, eyesWait, phoneEyes, phoneRing, ringShown } = await import('./eyes')
const { lastKept } = await import('./notify')
const { EYE, eyeClock, eyeDesk, eyeRing, eyeStep, ringAt } = await import('../shared/eyes')
type PhoneEyes = Parameters<typeof phoneEyes>[0]

const S = 1000
const MIN = 60 * S
const base: PhoneEyes = { times: [20 * MIN, 40 * MIN], up: null, done: 0, front: 0 }

/** Looks once a second from `from` to `to`: what the screen did, and when. */
function run(e: PhoneEyes, from: number, to: number, busy: (t: number) => boolean = () => false) {
  const did: [number, string][] = []
  for (let t = from; t <= to; t += S) {
    const [next, d] = phoneEyes(e, t, busy(t))
    e = next
    if (d) did.push([t / S, d])
  }
  return { e, did }
}

describe('the eye break on the phone, Mayorly in front', () => {
  it('goes black at each break for 20 seconds', () => {
    expect(run(base, 0, 41 * MIN).did).toEqual([[1200, 'show'], [1220, 'end'], [2400, 'show'], [2420, 'end']])
  })
  it('waits for an open sheet, then has its whole 20 seconds; past two minutes it lets go', () => {
    expect(run(base, 0, 25 * MIN, (t) => t < 20 * MIN + 45 * S).did).toEqual([[1245, 'show'], [1265, 'end']])
    expect(run(base, 0, 25 * MIN, (t) => t < 20 * MIN + EYE.sheetMs).did).toEqual([])
  })
  it('while one waits for a sheet the eye is empty, not filling behind it', () => {
    const open = (t: number) => run(base, 0, t, () => true).e
    expect([19, 20, 21.9, 22].map((m) => eyesWait(open(m * MIN), m * MIN))).toEqual([false, true, true, false])
    // Shown, or behind another app, it waits for nothing.
    expect(eyesWait(run(base, 0, 20 * MIN).e, 20 * MIN + S)).toBe(false)
    expect(eyesWait({ ...base, front: null }, 20 * MIN + S)).toBe(false)
  })
  it('skipped is done with, and the next comes at its time', () => {
    const { e } = run(base, 0, 20 * MIN + 3 * S)
    expect(e.up).toEqual({ at: 20 * MIN, until: 20 * MIN + 20 * S })
    expect(run({ ...e, up: null, done: 20 * MIN }, 20 * MIN + 4 * S, 41 * MIN).did).toEqual([[2400, 'show'], [2420, 'end']])
  })
  it('the ring by the tomato is full at once after a skip, empty while one waits, and else as it is', () => {
    const ring = { at: 20 * MIN + 4 * S, full: 0.2, rate: 1 / EYE.restMs }
    const full = (e: PhoneEyes, now: number) => ringShown(e, ring, now)!.full
    const skipped = { ...base, done: 20 * MIN, skipped: 20 * MIN }
    expect([4, 19, 21].map((s) => full(skipped, 20 * MIN + s * S))).toEqual([1, 1, 0.2])
    expect(full(run(base, 0, 21 * MIN, () => true).e, 21 * MIN)).toBe(0)
    expect(full(run(base, 0, 20 * MIN).e, 20 * MIN + S)).toBe(0.2)
    expect(ringShown(skipped, null, 20 * MIN + 4 * S)).toBeNull()
  })
})

describe('the eye break on the phone, behind another app or locked', () => {
  it('shows nothing: the notifications do it', () => {
    expect(run({ ...base, front: null }, 0, 41 * MIN).did).toEqual([])
  })
  it('opened from the notification it shows what is left, and nothing once it is over', () => {
    const { did } = run({ ...base, front: 20 * MIN + 6 * S }, 20 * MIN + 6 * S, 22 * MIN)
    expect(did).toEqual([[1206, 'show'], [1220, 'end']])
    expect(run({ ...base, front: 20 * MIN + 25 * S }, 20 * MIN + 25 * S, 22 * MIN).did).toEqual([])
  })
  it('one on the screen as the phone locks is over without a sound; its notification says so', () => {
    const { e } = run(base, 0, 20 * MIN + 3 * S)
    const [next, did] = phoneEyes({ ...e, front: null }, 20 * MIN + 4 * S, false)
    expect([next.up, next.done, did]).toEqual([null, 20 * MIN, null])
  })
})

describe('leaving Mayorly with a break about', () => {
  it('one that waited for a sheet was never shown, so nothing says it is over', () => {
    const { e } = run(base, 0, 20 * MIN + 10 * S, () => true)
    const [left, unseen] = eyesLeft(e, 20 * MIN + 10 * S)
    expect([unseen, left.front, left.done]).toEqual([20 * MIN, null, 20 * MIN])
    // Back within the two minutes, it is not shown after all.
    expect(run({ ...left, front: 21 * MIN }, 21 * MIN, 23 * MIN).did).toEqual([])
  })
  it('one on the screen, one whose look away has rung, and no break at all keep what is to ring', () => {
    const shown = run(base, 0, 20 * MIN + 3 * S).e
    expect(eyesLeft(shown, 20 * MIN + 4 * S)[1]).toBeNull()
    const opened = run({ ...base, front: 20 * MIN + 5 * S }, 20 * MIN + 5 * S, 20 * MIN + 9 * S, () => true).e
    expect(eyesLeft(opened, 20 * MIN + 10 * S)[1]).toBeNull()
    expect(eyesLeft(base, 5 * MIN)[1]).toBeNull()
  })
})

describe('what rings on the phone', () => {
  let n = 0
  const newId = () => `id${++n}`
  function desk(patch: object = {}) {
    let s: MayorlyState = sampleState(0, newId)
    const act = (a: Action, now: number) => (s = reduce(s, a, { now, newId, random: () => 0.5, device: 'phone-1' }).state)
    act({ type: 'settings/update', patch: { autoStartFocus: true, autoStartRest: true, focusMin: 25, shortRestMin: 5, longRestMin: 15, longRestEvery: 4, eyes: { on: true, when: 'focus', everyScreen: true, skipped: 'full', force: false, video: true, tell: false }, ...patch } }, 0)
    act({ type: 'desk/claim', name: 'Phone' }, 0)
    act({ type: 'entry/capture', text: 'LGL a long read', start: true }, 0)
    return { act, get s() { return s } }
  }
  const at = (x: { schedule?: { at?: Date } }) => (x.schedule!.at!.getTime() / MIN).toFixed(2)

  it('a break is two, away and back, between the block ends, with ids of their own', () => {
    const { notifications } = alarmsOf(desk().s, 0, 'phone-1')
    const soonest = [...notifications].sort((a, b) => a.schedule!.at!.getTime() - b.schedule!.at!.getTime()).slice(0, 5)
    expect(soonest.map((x) => [at(x), x.title])).toEqual([['20.00', 'Eye break'], ['20.33', 'Eye break over'], ['25.00', 'Focus done'], ['30.00', 'Rest over'], ['50.00', 'Eye break']])
    expect(new Set(notifications.map((x) => x.id)).size).toBe(notifications.length)
    // iOS keeps 64 for an app.
    expect(notifications.length).toBeLessThanOrEqual(64)
    expect(notifications.filter((x) => x.threadIdentifier === 'eyes').every((x) => x.foreground === false)).toBe(true)
  })
  it('in the middle of one, only its end is still to come', () => {
    const { notifications } = alarmsOf(desk().s, 20 * MIN + 5 * S, 'phone-1')
    expect(notifications.filter((x) => x.threadIdentifier === 'eyes').slice(0, 2).map((x) => [at(x), x.title])).toEqual([['20.33', 'Eye break over'], ['50.00', 'Eye break']])
  })
  it('a block with no end of its own has no ending to ring, and still has its breaks', () => {
    const d = desk()
    d.act({ type: 'desk/standDown' }, MIN)
    d.act({ type: 'entry/capture', text: 'LGL no estimate' }, MIN)
    d.act({ type: 'desk/deploy', mode: 'blitz', entryId: d.s.entries.find((e) => e.title.endsWith('no estimate'))!.id }, 2 * MIN)
    d.s.desk.block!.durationMs = null
    const { notifications, breaks } = alarmsOf(d.s, 2 * MIN, 'phone-1')
    // A minute of focus before the stand down counts, and it goes quiet after two hours: nobody may be there.
    expect(breaks.map((x) => x / MIN)).toEqual([21, 41, 61, 81, 101, 121])
    expect(notifications.every((x) => x.threadIdentifier === 'eyes')).toBe(true)
  })
  it('the breaks stop with the last block end that rings', () => {
    const { notifications } = alarmsOf(desk().s, 0, 'phone-1')
    const last = (eyes: boolean) => Math.max(...notifications.filter((x) => (x.threadIdentifier === 'eyes') === eyes).map((x) => x.schedule!.at!.getTime()))
    expect(last(true)).toBeLessThan(last(false))
  })
  it('off, the block ends ring as they did; paused or run elsewhere, nothing does', () => {
    const off = desk({ eyes: { on: false, when: 'focus', everyScreen: true, skipped: 'full', force: false, video: true, tell: false } })
    expect(alarmsOf(off.s, 0, 'phone-1').notifications.every((x) => x.threadIdentifier === undefined)).toBe(true)
    expect(alarmsOf(off.s, 0, 'phone-1').notifications.length).toBeGreaterThan(0)
    // Force mode has the breaks: the block ends still ring, and the lock screen's eye goes by its clock.
    const rung = (s: MayorlyState, forced = false) => alarmsOf(s, 0, 'phone-1', null, forced).notifications.map((x) => [x.id, at(x), x.title, x.body, x.actionTypeId])
    expect(alarmsOf(desk().s, 0, 'phone-1', null, true).breaks).toEqual([])
    expect(rung(desk().s, true)).toEqual(rung(off.s))
    expect(planned(planned(NO_PLAN, desk().s, 0, 'phone-1')!, desk().s, 1000, 'phone-1', true)?.breaks).toEqual([])
    expect(glanceOf(desk().s, 6 * MIN, 'phone-1', null, 5 * MIN)?.show.eye?.drains.slice(0, 2)).toEqual([5 * MIN, 25 * MIN])
    const d = desk()
    expect(alarmsOf(d.s, 0, 'phone-2').notifications).toEqual([])
    d.act({ type: 'desk/pause' }, MIN)
    expect(alarmsOf(d.s, MIN, 'phone-1').notifications).toEqual([])
  })
  it('a computer closed with its timer left going rings here: its block and the rest, and no further', () => {
    const mac = (s: MayorlyState, a: Action, now: number) => reduce(s, a, { now, newId, random: () => 0.5, device: 'mac' }).state
    const on = mac(mac(desk({ eyes: { on: false, when: 'focus', everyScreen: true, skipped: 'full', force: false, video: true, tell: false } }).s, { type: 'desk/claim', name: 'MacBook' }, MIN), { type: 'desk/resume' }, MIN)
    const closed = mac(on, { type: 'desk/leave', at: 10 * MIN, on: true }, 10 * MIN)
    const [seen, shut] = [on, closed].map((doc) => reduce(sampleState(0, newId), { type: 'sync/replace', state: JSON.parse(JSON.stringify(doc)) }, { now: 10 * MIN, newId, random: () => 0.5, device: 'phone-1' }).state)
    expect(alarmsOf(seen, 10 * MIN, 'phone-1').notifications).toEqual([])
    expect(alarmsOf(shut, 10 * MIN, 'phone-1').notifications.map((x) => [at(x), x.title])).toEqual([['25.00', 'Focus done'], ['30.00', 'Rest over']])
    expect(courseOf(shut, 'phone-1')).not.toBe(courseOf(seen, 'phone-1'))
  })

  it('is worked out when the course of the desk changes, and not for a name, a note or a tomato', () => {
    const d = desk()
    const first = planned(NO_PLAN, d.s, 0, 'phone-1')!
    expect(first.breaks.slice(0, 2)).toEqual([20 * MIN, 50 * MIN])
    d.act({ type: 'entry/update', id: d.s.desk.block!.entryId!, patch: { title: 'Another name' } }, MIN)
    d.act({ type: 'entry/capture', text: 'LGL and more' }, MIN)
    expect(planned(first, d.s, MIN, 'phone-1')).toBeNull()
    d.act({ type: 'desk/pause' }, 21 * MIN)
    const paused = planned(first, d.s, 21 * MIN, 'phone-1')!
    expect([paused.breaks, paused.last]).toEqual([[], 20 * MIN])
    // Resumed at once, the count goes on from the break there was.
    d.act({ type: 'desk/resume' }, 23 * MIN)
    expect(planned(paused, d.s, 23 * MIN, 'phone-1')!.breaks.slice(0, 2)).toEqual([52 * MIN, 82 * MIN])
  })
  it('focus that a sync brings in from another device moves the breaks, and the ring is empty as each comes', () => {
    const d = desk({ focusMin: 50 })
    const s = d.s
    const first = planned(NO_PLAN, s, S, 'phone-1')!
    expect(first.breaks.slice(0, 2).map((t) => t / MIN)).toEqual([20, 40])
    const more: MayorlyState = { ...s, segments: [{ ...s.segments.at(-1)!, id: 'elsewhere', start: -15 * MIN, end: 0 }, ...s.segments] }
    const next = planned(first, more, 2 * S, 'phone-1')!
    expect(next.breaks.slice(0, 2).map((t) => t / MIN)).toEqual([5, 25])
    for (const [i, t] of next.breaks.slice(0, 2).entries()) expect(phoneRing(more, t - S, 'phone-1', i ? next.breaks[0] : null)!.full).toBeLessThan(0.002)
    // Nothing new in it, and the plan stands.
    expect(planned(next, more, 3 * S, 'phone-1')).toBeNull()
  })
  it('opened again it counts on from the last break that came', () => {
    const d = desk({ focusMin: 50 })
    const first = planned(NO_PLAN, d.s, S, 'phone-1')!
    const kept = JSON.stringify(first.breaks)
    d.act({ type: 'desk/pause' }, 21.4 * MIN)
    expect([lastKept(kept, 21.5 * MIN), lastKept(kept, MIN), lastKept(null, MIN), lastKept('{"a":1}', MIN), lastKept('[', MIN)]).toEqual([20 * MIN, null, null, null, null])
    expect(phoneRing(d.s, 21.5 * MIN, 'phone-1', lastKept(kept, 21.5 * MIN))!.full).toBeCloseTo(0.93, 2)
    d.act({ type: 'desk/resume' }, 22 * MIN)
    const again = planned({ ...NO_PLAN, last: lastKept(kept, 22 * MIN) }, d.s, 22 * MIN, 'phone-1')!
    expect(again.breaks.slice(0, 2).map((t) => Number((t / MIN).toFixed(3)))).toEqual([20, 40.6])
  })
  it('a block with no end is planned again as its two hours go by', () => {
    const d = desk()
    d.act({ type: 'desk/standDown' }, MIN)
    d.act({ type: 'entry/capture', text: 'LGL no estimate' }, MIN)
    d.act({ type: 'desk/deploy', mode: 'blitz', entryId: d.s.entries.find((e) => e.title.endsWith('no estimate'))!.id }, 10 * MIN)
    d.s.desk.block!.durationMs = null
    let plan = planned(NO_PLAN, d.s, 10 * MIN, 'phone-1')!
    expect(planned(plan, d.s, 39 * MIN, 'phone-1')).toBeNull()
    plan = planned(plan, d.s, 40 * MIN, 'phone-1')!
    expect(plan.breaks.map((x) => x / MIN)).toEqual([50, 70, 90, 110, 130, 150])
    // Nobody looked for five hours: it goes on in time.
    plan = planned(plan, d.s, 341 * MIN, 'phone-1')!
    expect(plan.breaks.map((x) => x / MIN)).toEqual([350, 370, 390, 410, 430, 450])
  })
})

/** The computers' clock on the same desk, looking once a second, with nothing in its way. */
/** What the lock screen makes of it (EyeRing in DeskWidget.swift), with nobody to tell it anything. */
const drawn = ({ still, fills, drains }: NonNullable<Glance['eye']>, now: number) => {
  const part = (t: number) => Math.min(1, Math.max(0, t))
  const up = (from: number) => part((now - from) / EYE.restMs)
  const down = (from: number) => part(1 - (now - from) / EYE.everyMs)
  return Math.max(still, fills === null ? 0 : up(fills), ...drains.map((t, i) => (i === 0 ? down(t) : Math.min(down(t), up(t)))))
}

describe('the phone breaks when a computer would', () => {
  const MODES: Record<string, { patch?: object; start: Action; at?: Record<number, Action[]>; every?: number }> = {
    'a pomodoro': { start: { type: 'desk/deploy', mode: 'pomodoro' } as Action },
    'fifty minutes and long rests': { patch: { focusMin: 50, longRestEvery: 2 }, start: { type: 'desk/deploy', mode: 'pomodoro' } as Action },
    'rests of nothing': { patch: { focusMin: 21, shortRestMin: 0, longRestMin: 0 }, start: { type: 'desk/deploy', mode: 'pomodoro' } as Action },
    'fifteen minutes with no rests': { patch: { focusMin: 15, shortRestMin: 0, longRestMin: 0 }, start: { type: 'desk/deploy', mode: 'pomodoro' } as Action },
    'the flow, a task cleared every 12 minutes': { start: { type: 'desk/deploy', mode: 'blitz' } as Action, every: 12 },
    'the flow, a task cleared every 19 minutes': { start: { type: 'desk/deploy', mode: 'blitz' } as Action, every: 19 },
    'the flow, a task cleared every 41 minutes': { start: { type: 'desk/deploy', mode: 'blitz' } as Action, every: 41 },
    'pauses short and long': { patch: { focusMin: 60 }, start: { type: 'desk/deploy', mode: 'pomodoro' } as Action, at: { 9: [{ type: 'desk/pause' }], 11: [{ type: 'desk/resume' }], 19: [{ type: 'desk/pause' }], 79: [{ type: 'desk/resume' }], 97: [{ type: 'desk/pause' }], 99: [{ type: 'desk/resume' }] } },
  }
  let n = 0
  for (const [name, m] of Object.entries(MODES)) {
    it(name, () => {
      let s: MayorlyState = sampleState(0, () => `e${++n}`)
      const act = (a: Action, now: number) => (s = reduce(s, a, { now, newId: () => `e${++n}`, random: () => 0.5, device: 'phone-1' }).state)
      act({ type: 'settings/update', patch: { autoStartFocus: true, autoStartRest: true, eyes: { on: true, when: 'focus', everyScreen: true, skipped: 'full', force: false, video: true, tell: false }, ...m.patch } }, 0)
      for (let i = 0; i < 25; i++) act({ type: 'entry/capture', text: `LGL number ${i}` }, 0)
      act({ type: 'desk/claim', name: 'Phone' }, 0)
      act({ ...m.start, entryId: s.entries.find((e) => e.title.endsWith('number 0'))!.id } as Action, 0)
      const phone: number[] = []
      const computer: number[] = []
      const rings: string[] = []
      let off = 0
      /** Breaks since the eye was last full on both, each of which sets the two up to 25 seconds apart. */
      let apart = 0
      let clock = eyeClock(0)
      let plan = planned(NO_PLAN, s, 0, 'phone-1')!
      /** The lock screen, put up once a block, and how often it was told anything. */
      let up: ReturnType<typeof glanceOf> = null
      let told = 0
      const locked: string[] = []
      for (let sec = 1; sec <= 240 * 60; sec++) {
        const now = sec * S
        if (sec % 60 === 0) for (const a of m.at?.[sec / 60] ?? []) act(a, now)
        if (m.every && sec % (m.every * 60) === 0 && s.desk.block?.entryId) act({ type: 'entry/complete', id: s.desk.block.entryId }, now)
        act({ type: 'desk/tick' }, now)
        // The phone looks when something changes; a break is there once its time has come.
        phone.push(...plan.breaks.filter((t) => t > now - S && t <= now))
        const next = planned(plan, s, now, 'phone-1')
        if (next) {
          phone.push(...next.breaks.filter((t) => t > now - S && t <= now && !phone.includes(t)))
          plan = next
        }
        const look = { now, on: true, idleMs: 3000, hold: null, ...eyeDesk(s, now, 'phone-1') }
        const [after, did] = eyeStep(clock, look)
        clock = after
        if (did === 'black') computer.push(now)
        // The ring is the same on both, but for the 20 seconds and the word before them, which come at other moments.
        const here = phoneRing(s, now, 'phone-1', plan.breaks.findLast((t) => t <= now) ?? plan.last)!
        const mine = ringAt(eyeRing(clock, look), now)
        const g = glanceOf(s, now, 'phone-1', plan.breaks.findLast((t) => t <= now) ?? plan.last)!
        if (g.key !== up?.key) {
          up = g
          told++
        }
        const eye = up.show.eye!
        const lit = drawn(eye, now)
        // Three minutes paused fill it: there over 20 seconds, in the app at once.
        const filling = up.show.paused && eye.fills !== null && now >= eye.fills && now < eye.fills + EYE.restMs
        if (!filling && Math.abs(lit - here.full) > 0.002) locked.push(`${(now / MIN).toFixed(2)}: ${lit.toFixed(3)} on the lock screen, ${here.full.toFixed(3)} in the app`)
        if (phone.at(-1) === now || did === 'black') apart++
        if (here.full >= 1 && mine >= 1) apart = 0
        const near = now - (phone.at(-1) ?? -Infinity) < (apart + 2) * 25 * S || now - (computer.at(-1) ?? -Infinity) < 30 * S || mine <= 0 || here.full <= 0
        // A computer's look a second late is a twentieth of a rest.
        off = !near && Math.abs(here.full - mine) > (here.rate > 0 ? 0.07 : 0.02) + (apart * 25) / 1200 ? off + 1 : 0
        if (off > 2) rings.push(`${(now / MIN).toFixed(1)}: ${here.full.toFixed(2)} here, ${mine.toFixed(2)} there`)
      }
      expect(computer.length, name).toBeGreaterThan(2)
      expect(rings.slice(0, 5)).toEqual([])
      expect(locked.slice(0, 5)).toEqual([])
      // Once a block, once a task, and in a block with no end once for every break that comes within its two hours.
      expect(told).toBeLessThan(s.segments.length + 14)
      if (m.every) expect(s.entries.filter((e) => e.doneAt).length).toBeGreaterThan(3)
      // A computer's comes with a word before it and counts from its end: up to 25 seconds later each time, until a rest.
      const late = computer.filter((t, i) => !(t - phone[i] >= 0 && t - phone[i] <= (i + 1) * 25 * S + 2 * MIN))
      expect(late, `${phone.map((t) => t / MIN)} | ${computer.map((t) => t / MIN)}`).toEqual([])
      // Four hours looked at second by second: eight seconds here, and far more on a computer with other things to do.
    }, 180_000)
  }
})
