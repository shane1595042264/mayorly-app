import { describe, expect, it } from 'vitest'
import { onDeskId, reduce, sampleState, type Action, type MayorlyState } from '../core/index'
import { BG3_POLL_MS, isBg3Task, isLoading, LOAD_GAP_MS, LOAD_GPU, loadHolds, loadStep, loadWatch, NO_LOAD, onBg3, readingOf, type GameReading, type LoadMemory } from './gameload'
import { FOUNDER_GPU, FOUNDER_LOAD } from './gameload.fixture'

const now = Date.parse('2026-12-04T21:30:00Z')
const game = (gpu: number | null, o: Partial<GameReading> = {}): GameReading => ({ pid: 50520, gpu, min: false, ...o })

describe("the reader's lines", () => {
  it('reads the game, its GPU use and whether it is minimized', () => {
    expect(readingOf('{"pid":50520,"gpu":31.2,"min":false}')).toEqual({ pid: 50520, gpu: 31.2, min: false })
    expect(readingOf('{"pid":50520,"gpu":0.4,"min":true}')).toEqual({ pid: 50520, gpu: 0.4, min: true })
    expect(readingOf('{"pid":0}')).toEqual({ pid: 0, gpu: null, min: false })
    expect(readingOf('{"pid":50520,"gpu":null,"min":false}')?.gpu).toBeNull()
    expect(readingOf('{"pid":50520,"gpu":null,"err":"Category does not exist."}')).toEqual({ pid: 50520, gpu: null, min: false, err: 'Category does not exist.' })
  })

  it('refuses what is not one of its lines', () => {
    for (const line of ['', 'Add-Type : error', '[]', 'null', '{"gpu":3}', '{"pid":-1}', '{"pid":"50520"}', '{"pid":1.5}']) expect(readingOf(line)).toBeNull()
    expect(readingOf('{"pid":50520,"gpu":"3"}')?.gpu).toBeNull()
    expect(readingOf('{"pid":50520,"gpu":-1}')?.gpu).toBeNull()
  })
})

describe("Baldur's Gate 3's loading screen", () => {
  it('is the game running and all but idle on the graphics card', () => {
    expect(isLoading(game(0.3))).toBe(true)
    expect(isLoading(game(LOAD_GPU - 0.1))).toBe(true)
    expect(isLoading(game(LOAD_GPU))).toBe(false)
    expect(isLoading(game(30))).toBe(false)
  })

  it('is never a minimized game, a game that is not running, or a reading Windows did not give', () => {
    expect(isLoading(game(0.2, { min: true }))).toBe(false)
    expect(isLoading({ pid: 0, gpu: null, min: false })).toBe(false)
    expect(isLoading(game(null))).toBe(false)
  })
})

/** Readings every poll from `now`, one per entry; what started and ended at each. */
function watch(seen: boolean[], from: LoadMemory = NO_LOAD) {
  let m = from
  return seen.map((loading, i) => {
    const step = loadWatch(m, loading, now + i * BG3_POLL_MS)
    m = step.memory
    return step.started ? 'start' : step.ended ? 'end' : m.on ? 'on' : '-'
  })
}

describe('the watch', () => {
  it('starts on the second reading in a row and ends after three without', () => {
    expect(watch([true, true, true, false, false, false, false])).toEqual(['-', 'start', 'on', 'on', 'on', 'end', '-'])
  })

  it('is one loading screen through a reading or two that came out high', () => {
    expect(watch([true, true, false, true, false, false, true, true])).toEqual(['-', 'start', 'on', 'on', 'on', 'on', 'on', 'on'])
    expect(watch([true, false, true, false, true])).toEqual(['-', '-', '-', '-', '-'])
  })

  it('counts afresh after a gap: the reader had stopped meanwhile', () => {
    const one = loadWatch(NO_LOAD, true, now).memory
    expect(loadWatch(one, true, now + LOAD_GAP_MS + 1).started).toBe(false)
    const on = loadWatch(one, true, now + BG3_POLL_MS).memory
    expect(on.on).toBe(true)
    expect(loadWatch(on, false, now + BG3_POLL_MS + LOAD_GAP_MS + 1)).toMatchObject({ ended: true, started: false })
  })

  it("finds the founder's quickload in twelve minutes of his play, once, and nothing else", () => {
    const seen = watch(FOUNDER_GPU.map((gpu) => isLoading(game(gpu))))
    const starts = seen.flatMap((x, i) => (x === 'start' ? [i] : []))
    const ends = seen.flatMap((x, i) => (x === 'end' ? [i] : []))
    // A second and a half into the loading screen, and over three readings after it.
    expect(starts).toEqual([FOUNDER_LOAD.first + 1])
    expect(ends).toEqual([FOUNDER_LOAD.last + 3])
    // Play is far from the line: never under 15% in a second.
    const play = FOUNDER_GPU.filter((_, i) => i < FOUNDER_LOAD.first || i > FOUNDER_LOAD.last)
    expect(Math.min(...play)).toBeGreaterThanOrEqual(15)
    expect(play.length).toBeGreaterThan(700)
  })
})

/** On the game's task, having come from alpha, with coins. */
function desk(title = "Baldur's Gate 3") {
  let n = 0
  const ctx = { now, newId: () => `id${++n}`, random: () => 0.5, device: 'here' }
  let s: MayorlyState = sampleState(now, ctx.newId)
  const act = (a: Action) => (s = reduce(s, a, ctx).state)
  act({ type: 'entry/capture', text: 'legal: alpha', start: true })
  act({ type: 'entry/capture', text: `dance: ${title}`, start: true })
  const id = (t: string) => s.entries.find((e) => e.title === t)!.id
  return { get s() { return s }, act, id }
}

describe("a loading screen on the game's task", () => {
  it('knows the task you play the game on by its name, never one that watches a stream', () => {
    for (const title of ["Baldur's Gate 3", 'Baldurs Gate 3', 'BG3', 'bg 3 honour mode', '博德之门3', "Baldur's Gate"]) expect(isBg3Task({ title })).toBe(true)
    for (const title of ['watch BG3 stream', "Baldur's Gate 3 on Twitch", 'League of Legends', 'bg30 report', 'Stream watch']) expect(isBg3Task({ title })).toBe(false)
    expect(isBg3Task({ title: "Baldur's Gate 3", watch: true })).toBe(false)
  })

  it('is Alt+Q, onto the recent task, and Alt+Q brings the game back', () => {
    const d = desk()
    expect(onBg3(d.s)).toBe("Baldur's Gate 3")
    const step = loadStep(d.s)
    expect(step).toMatchObject({ act: { type: 'desk/switch' }, why: 'switched', from: "Baldur's Gate 3" })
    d.act(step.act!)
    expect(onDeskId(d.s)).toBe(d.id('alpha'))
    expect(onBg3(d.s)).toBeNull()
    expect(loadStep(d.s).why).toBe("the desk is not on Baldur's Gate 3")
    d.act({ type: 'desk/switch' })
    expect(onDeskId(d.s)).toBe(d.id("Baldur's Gate 3"))
  })

  it('does nothing with the rule off, on another task, in a rest, from an idle or paused desk, or with nowhere to go', () => {
    const off = desk()
    off.act({ type: 'settings/update', patch: { autoSwitch: { ...off.s.settings.autoSwitch, bg3Loading: false } } })
    expect(loadStep(off.s)).toEqual({ act: null, why: 'the rule is off' })
    expect(loadStep(desk('dance class').s).why).toBe("the desk is not on Baldur's Gate 3")
    const resting = desk()
    resting.act({ type: 'desk/skip' })
    expect(resting.s.desk.block?.kind).toBe('rest')
    expect(loadStep(resting.s)).toEqual({ act: null, why: 'resting' })
    const idle = desk()
    idle.act({ type: 'desk/standDown' })
    expect(loadStep(idle.s).act).toBeNull()
    const paused = desk()
    paused.act({ type: 'desk/pause' })
    expect(paused.s.desk.status).toBe('paused')
    expect(loadStep(paused.s)).toEqual({ act: null, why: 'the desk is paused' })
    // Its screen locked with the timer left going: the game loads for nobody.
    const locked = desk()
    locked.act({ type: 'desk/leave', at: now, on: true })
    expect(loadStep(locked.s)).toEqual({ act: null, why: 'nobody is at this computer' })
    let n = 0
    const ctx = { now, newId: () => `x${++n}`, random: () => 0.5, device: 'here' }
    let alone: MayorlyState = sampleState(now, ctx.newId)
    alone = reduce(alone, { type: 'entry/capture', text: "dance: Baldur's Gate 3", start: true }, ctx).state
    expect(loadStep(alone)).toEqual({ act: null, why: 'no recent task to switch to' })
  })

  it('holds the desk off the game for an AI prompt while the loading screen that switched you away is still on', () => {
    const d = desk()
    d.act(loadStep(d.s).act!)
    // Alt+Q from alpha would go back to the game.
    expect(loadHolds(d.s, true)).toBe(true)
    expect(loadHolds(d.s, false)).toBe(false)
    d.act({ type: 'settings/update', patch: { autoSwitch: { ...d.s.settings.autoSwitch, bg3Loading: false } } })
    expect(loadHolds(d.s, true)).toBe(false)
    // Back on the game, the switch would leave it: nothing to hold.
    const back = desk()
    expect(loadHolds(back.s, true)).toBe(false)
  })
})
