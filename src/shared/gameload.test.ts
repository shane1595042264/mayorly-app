import { describe, expect, it } from 'vitest'
import { onDeskId, reduce, sampleState, type Action, type MayorlyState } from '../core/index'
import { BG3_POLL_MS, BG3_WINDOW, isBg3Task, isLoadingScreen, LOAD_GAP_MS, loadHolds, loadStep, loadWatch, lookOf, NO_LOAD, onBg3, windowSize, type LoadMemory } from './gameload'

const now = Date.parse('2026-12-04T21:30:00Z')
const W = 480
const H = 270

type Paint = (x: number, y: number) => [number, number, number]

/** A frame 4 bytes a pixel, blue first as Windows hands it over, rows `pad` bytes longer than the pixels. */
function frame(paint: Paint, o: { rgba?: boolean; pad?: number; w?: number; h?: number } = {}) {
  const w = o.w ?? W
  const h = o.h ?? H
  const stride = w * 4 + (o.pad ?? 0)
  const px = new Uint8Array(stride * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = paint(x / w, y / h)
      const i = y * stride + x * 4
      px.set(o.rgba ? [r, g, b, 255] : [b, g, r, 255], i)
    }
  }
  return { px, w, h }
}

/** A painting: every colour, mostly lit, some of it dark. */
const painting: Paint = (x, y) => {
  const k = Math.floor(x * 97 + y * 53) % 9
  return [40 + k * 22, 60 + ((k * 5) % 9) * 18, 30 + ((k * 7) % 9) * 15]
}
const black: Paint = () => [0, 0, 0]
/** The progress and the sun at the right end of the bar: thin bright strokes. */
const progress = (x: number, y: number) => x > 0.9 && x < 0.96 && y > 0.94 && y < 0.967 && Math.floor(x * 480 + y * 270) % 3 === 0

/** Baldur's Gate 3 loading: a painting down to 0.935 of the height, the black bar under it, the progress at its right end. */
const loading: Paint = (x, y) => (y < 0.935 ? painting(x, y) : progress(x, y) ? [230, 214, 170] : black(x, y))
/** Play: the world, and the hotbar along the foot. */
const play: Paint = (x, y) => (y > 0.88 && x > 0.25 && x < 0.75 ? [90, 80, 70] : painting(x, y))
/** Play at night with the interface hidden: dark, but never black. */
const night: Paint = (x, y) => painting(x, y).map((v) => Math.round(v / 4)) as [number, number, number]
/** A dialogue or a cutscene: black bars over and under the picture, the words in the lower one. */
const dialogue: Paint = (x, y) => (y < 0.12 || y > 0.85 ? (y > 0.88 && y < 0.93 && x > 0.3 && x < 0.7 && Math.floor(x * 480) % 2 === 0 ? [235, 235, 235] : black(x, y)) : painting(x, y))
/** A dialogue as above with something small and bright where the progress would be (a pet over the corner). */
const dialogueLit: Paint = (x, y) => (progress(x, y) ? [230, 60, 40] : dialogue(x, y))
/** A loading screen whose painting is night: its top dark, still a painting. */
const darkLoading: Paint = (x, y) => (y < 0.935 ? night(x, y) : progress(x, y) ? [230, 214, 170] : black(x, y))

const looks = (paint: Paint, o?: Parameters<typeof frame>[1]) => {
  const f = frame(paint, o)
  return lookOf(f.px, f.w, f.h)
}

describe("Baldur's Gate 3's loading screen", () => {
  it('is the black bar along the foot with the progress at its right end, under a painting', () => {
    const l = looks(loading)
    expect(l.band).toBe(0)
    expect(l.bandLit).toBe(0)
    expect(l.corner).toBeGreaterThan(0.01)
    expect(l.corner).toBeLessThan(0.15)
    expect(l.top).toBeGreaterThan(0.5)
    expect(isLoadingScreen(l)).toBe(true)
    expect(isLoadingScreen(looks(darkLoading))).toBe(true)
  })

  it('reads blue-first and red-first pixels alike, and rows with padding after them', () => {
    expect(looks(loading, { rgba: true })).toEqual(looks(loading))
    expect(looks(loading, { pad: 64 })).toEqual(looks(loading))
    // A portrait screen's copy, 152x270: shares of its own size.
    expect(isLoadingScreen(looks(loading, { w: 152 }))).toBe(true)
  })

  it('is never play, a night with the interface hidden, a dialogue, a cutscene, a fade or a blank frame', () => {
    expect(isLoadingScreen(looks(play))).toBe(false)
    expect(isLoadingScreen(looks(night))).toBe(false)
    expect(isLoadingScreen(looks(dialogue))).toBe(false)
    // Black at the top too: whatever lights the bar's right end, a dialogue is no loading screen.
    expect(looks(dialogueLit).band).toBe(0)
    expect(isLoadingScreen(looks(dialogueLit))).toBe(false)
    expect(isLoadingScreen(looks(black))).toBe(false)
    expect(isLoadingScreen(lookOf(new Uint8Array(0), 0, 0))).toBe(false)
    expect(isLoadingScreen(lookOf(new Uint8Array(10), W, H))).toBe(false)
  })

  it('knows the game by its window, and its size from the title', () => {
    expect(BG3_WINDOW.test("Baldur's Gate 3 (1920x1080) - (DX11) - (6 + 6 WT)")).toBe(true)
    expect(BG3_WINDOW.test("Baldur's Gate 3 (3840x2160) - (Vulkan)")).toBe(true)
    expect(BG3_WINDOW.test("Baldur's Gate 3")).toBe(true)
    expect(BG3_WINDOW.test("Baldur's Gate 3 wiki - Google Chrome")).toBe(false)
    expect(BG3_WINDOW.test("xQc plays Baldur's Gate 3 - Twitch")).toBe(false)
    expect(windowSize("Baldur's Gate 3 (1920x1080) - (DX11) - (6 + 6 WT)")).toEqual({ width: 1920, height: 1080 })
    expect(windowSize("Baldur's Gate 3")).toBeNull()
  })
})

describe('the watch', () => {
  /** Looks every poll from `now`, one per entry; what started and ended at each. */
  function watch(seen: boolean[], from: LoadMemory = NO_LOAD) {
    let m = from
    return seen.map((loading, i) => {
      const step = loadWatch(m, loading, now + i * BG3_POLL_MS)
      m = step.memory
      return step.started ? 'start' : step.ended ? 'end' : m.on ? 'on' : '-'
    })
  }

  it('starts on the second look in a row and ends after three without', () => {
    expect(watch([true, true, true, false, false, false, false])).toEqual(['-', 'start', 'on', 'on', 'on', 'end', '-'])
  })

  it('is one loading screen through a look or two that came out wrong (the switch flashing over it)', () => {
    expect(watch([true, true, false, true, false, false, true, true])).toEqual(['-', 'start', 'on', 'on', 'on', 'on', 'on', 'on'])
    expect(watch([true, false, true, false, true])).toEqual(['-', '-', '-', '-', '-'])
  })

  it('counts afresh after a gap: the desk was elsewhere meanwhile', () => {
    const one = loadWatch(NO_LOAD, true, now).memory
    expect(loadWatch(one, true, now + LOAD_GAP_MS + 1).started).toBe(false)
    const on = loadWatch(one, true, now + BG3_POLL_MS).memory
    expect(on.on).toBe(true)
    expect(loadWatch(on, false, now + BG3_POLL_MS + LOAD_GAP_MS + 1)).toMatchObject({ ended: true, started: false })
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

  it('does nothing with the rule off, on another task, in a rest, from an idle desk, or with nowhere to go', () => {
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
    let n = 0
    const ctx = { now, newId: () => `x${++n}`, random: () => 0.5, device: 'here' }
    let alone: MayorlyState = sampleState(now, ctx.newId)
    alone = reduce(alone, { type: 'entry/capture', text: "dance: Baldur's Gate 3", start: true }, ctx).state
    expect(loadStep(alone)).toEqual({ act: null, why: 'no recent task to switch to' })
  })

  it('holds the desk off the game for an AI prompt while the loading screen that switched you away still shows', () => {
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
