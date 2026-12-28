import { beforeEach, describe, expect, it, vi } from 'vitest'
import { entryTomatoes, migrate, reduce, dayStats, entryActivity, entrySpentMs, lastDays, leisureSpentMs, recentTasks, sittingFocus, startOfDay, taskTomatoes, type Action, type Ctx, type MayorlyState, type Segment } from './index'
import { everOn } from './logindex'
import { longId, years } from './scale.fixture'

// Freezing what goes in would go through the log itself.
vi.unmock('./reducer')

// Five thousand entries and fifty thousand intervals: some years of a busy desk. Nothing here is timed, since a test
// computer is as fast as it is that day. It counts how often the log is gone through, which is what made all of this slow.

const MIN = 60_000
const DAY = 24 * 60 * MIN

/** A list, and how many times over it has been read since it was last asked. */
function watched<T>(list: T[]) {
  let reads = 0
  const seen = new Proxy(list, { get(of, key) { if (typeof key === 'string' && /^\d+$/.test(key)) reads++; return Reflect.get(of, key) } })
  return { list: seen, walks: () => { const n = reads / list.length; reads = 0; return n } }
}

let s: MayorlyState
let now: number
let ids = 0
const ctx = (at = now): Ctx => ({ now: at, newId: () => longId('f', ++ids), random: () => 0.5, device: 'here' })
const act = (from: MayorlyState, action: Action, at = now) => reduce(from, action, ctx(at)).state

beforeEach(() => {
  ({ s, now } = years())
  // At the desk, on one of the entries.
  s = act(act(s, { type: 'desk/claim', name: 'here' }), { type: 'desk/select', mode: 'pomodoro', entryId: s.entries.at(-1)!.id })
})

describe('some years of it', () => {
  it('goes through the log a few times for all the rows of a page together, and not at all when they are drawn again', () => {
    const [log, coins] = [watched(s.segments), watched(s.tokens)]
    const st = { ...s, segments: log.list, tokens: coins.list }
    const page = (at: number) => {
      for (const e of st.entries) [entryTomatoes(st, e.id, at), entrySpentMs(st, e.id, at), everOn(st, e.id)]
      for (const x of st.leisure) leisureSpentMs(st, x.id, at)
      recentTasks(st, 50)
    }
    page(now)
    expect(log.walks()).toBeLessThan(4)
    // Only the open interval is looked at again: once for each number asked for.
    page(now + 5000)
    expect(log.walks()).toBeLessThan(0.5)
    for (const e of st.entries.slice(0, 100)) entryActivity(st, e)
    expect(coins.walks()).toBeLessThan(3)
  })

  it('counts a day, and the week, from the days alone', () => {
    const [log, coins] = [watched(s.segments), watched(s.tokens)]
    const st = { ...s, segments: log.list, tokens: coins.list }
    lastDays(st, now, 7)
    dayStats(st, startOfDay(now), now)
    expect(log.walks()).toBeLessThan(4)
    expect(coins.walks()).toBeLessThan(4)
    for (let sec = 1; sec <= 240; sec++) dayStats(st, startOfDay(now), now + sec * 250)
    expect(log.walks()).toBeLessThan(0.5)
    // Where a day begins and ends among them is looked up each time: some dozen reads, of a list that is short.
    expect(coins.walks()).toBeLessThan(3)
  })

  it('passes a second at the desk without going through the log', () => {
    const [log, coins] = [watched(s.segments), watched(s.tokens)]
    const st = { ...s, segments: log.list, tokens: coins.list }
    taskTomatoes(st, now)
    log.walks()
    coins.walks()
    for (let sec = 1; sec <= 20; sec++) {
      taskTomatoes(st, now + sec * 1000)
      expect(act(st, { type: 'desk/tick' }, now + sec * 1000)).toBe(st)
    }
    expect(log.walks()).toBeLessThan(0.1)
    expect(coins.walks()).toBeLessThan(2)
  })

  it('makes the plan again without a new one, and goes through the log no more than a few times', () => {
    const windows = [0, 1, 2].map((d) => ({ start: now + d * DAY, end: now + d * DAY + 9 * 60 * MIN }))
    const replan: Action = { type: 'schedule/replan', windows, horizonEnd: now + 3 * DAY }
    const planned = act(s, replan)
    const log = watched(planned.segments)
    const st = { ...planned, segments: log.list }
    expect(act(st, replan)).toBe(st)
    expect(log.walks()).toBeLessThan(5)
    act(st, replan)
    expect(log.walks()).toBeLessThan(1.5)
  })

  it('copies nothing of what is over as somebody acts, and what is known of the log is known of the next state', () => {
    let looks = 0
    // One in the middle, which says when anybody looks at it, and which cannot be cloned at all.
    const middle = s.segments.length >> 1
    const seen = new Proxy(s.segments[middle], { get(of, key) { looks++; return Reflect.get(of, key) } })
    s = { ...s, segments: s.segments.map((x, i): Segment => (i === middle ? seen : x)) }
    const known = entrySpentMs(s, s.entries[0].id, now)
    looks = 0
    const [note, next] = [s.entries.at(-2)!, s.entries.at(-3)!]
    for (const [action, at] of [
      [{ type: 'entry/note', id: note.id, text: 'the big one by the window' }, now],
      [{ type: 'desk/select', entryId: next.id }, now + MIN],
      [{ type: 'desk/pause' }, now + 2 * MIN],
      [{ type: 'desk/resume' }, now + 3 * MIN],
      [{ type: 'entry/complete', id: note.id }, now + 4 * MIN],
    ] as [Action, number][]) {
      const was = s
      s = act(was, action, at)
      expect(s.segments[middle]).toBe(seen)
      expect(s.segments.filter((x, i) => x !== was.segments[i] && was.segments[i]?.end != null)).toEqual([])
      expect(s.tokens.slice(0, was.tokens.length).every((x, i) => x === was.tokens[i])).toBe(true)
      // Whether it is open, to copy and to end it, a few times over: never what it was on.
      expect(looks).toBeLessThan(12)
      looks = 0
      for (const e of s.entries.slice(0, 200)) entryTomatoes(s, e.id, at)
      expect(looks).toBe(0)
    }
    expect(entrySpentMs(s, s.entries[0].id, now)).toBe(known)
    expect(sittingFocus(s, now + 4 * MIN)).toBe(3 * MIN)
  })

  it('opens a save without going through the log for every entry', () => {
    const log = watched(JSON.parse(JSON.stringify(s.segments)) as Segment[])
    const opened = migrate({ ...s, segments: log.list })!
    expect(log.walks()).toBeLessThan(20)
    expect(opened.entries.find((e) => e.id === s.entries.at(-1)!.id)?.tomatoes).toBe(Math.floor(entryTomatoes(s, s.entries.at(-1)!.id, now)))
  })

  it('is some 300 bytes an interval on its way to the disk and to the server, all of it', () => {
    expect(JSON.stringify(s).length / s.segments.length).toBeLessThan(330)
    // What a day of switches adds, as the reducer writes it: no field may creep into every interval unseen.
    const had = { all: JSON.stringify(s).length, log: s.segments.length }
    let at = now
    for (let i = 0; i < 300; i++) s = act(act(s, { type: 'desk/claim', name: 'here' }, (at += MIN)), { type: 'desk/select', entryId: s.entries.at(-1 - (i % 40))!.id }, at)
    const more = s.segments.length - had.log
    expect(more).toBeGreaterThan(290)
    expect(JSON.stringify(s.segments.slice(had.log)).length / more).toBeLessThan(260)
    expect((JSON.stringify(s).length - had.all) / more).toBeLessThan(400)
  })
})
