import { describe, expect, it } from 'vitest'
import { Floor } from './floor'
import { RATE, WINDOW } from './listener'
import { noise, placed, plus, returned, speech, windowsOf } from './speech.fixture'

// Who has the floor while Mayorly speaks: what the listener is given of what comes in.

function floor(voiced = true) {
  const fed: { w: Float32Array; nothing: boolean }[] = []
  const over: number[] = []
  return { fed, over, floor: new Floor({ feed: (w, nothing) => void fed.push({ w, nothing }), voiced: () => voiced, over: (n) => void over.push(n) }) }
}
const SAID = speech(1, 3, -14)
const room = (s: number, seed = 5) => noise(seed, s, -66)
const gone = (s: number) => -20 - (s < 0.4 ? 14 : 38)
const loudest = (x: Float32Array) => x.reduce((a, v) => Math.max(a, Math.abs(v)), 0)

describe('while Mayorly speaks', () => {
  it('the listener hears nothing of it, not a window is lost, and it is itself again after', () => {
    const { fed, over, floor: f } = floor()
    for (const w of windowsOf(room(1))) f.take(w, null)
    expect(fed.every((x) => !x.nothing)).toBe(true)
    const n = fed.length
    const mic = windowsOf(plus(returned(SAID, 40, gone), room(3)))
    windowsOf(SAID).forEach((own, i) => f.take(mic[i], own, 1, true))
    expect(f.mine).toBe(true)
    // Quiet in place of the sound, a third of a second behind it.
    expect(fed.slice(n).every((x) => x.nothing && loudest(x.w) === 0)).toBe(true)
    expect(mic.length - (fed.length - n)).toBe(11)
    const after = windowsOf(room(1, 6))
    for (const w of after) f.take(w, null)
    expect([f.mine, over, fed.length]).toEqual([false, [], n + mic.length + after.length])
    // What was held back as it ended comes first: how somebody may begin.
    expect(fed.slice(n + mic.length - 11).every((x) => !x.nothing)).toBe(true)
  })

  it('somebody speaks into it: told once, and the listener has all of their words, from a little before them', () => {
    const { fed, over, floor: f } = floor()
    for (const w of windowsOf(room(1))) f.take(w, null)
    const n = fed.length
    const mic = windowsOf(plus(returned(SAID, 40, gone), placed(speech(9, 0.9, -34), 1.5, 3), room(3)))
    windowsOf(SAID).forEach((own, i) => f.take(mic[i], own, 1, true))
    expect(over).toHaveLength(1)
    expect((over[0] * WINDOW) / RATE).toBeGreaterThan(1.5)
    expect((over[0] * WINDOW) / RATE).toBeLessThan(1.9)
    expect(f.mine).toBe(false)
    const began = fed.slice(n).findIndex((x) => !x.nothing)
    expect((began * WINDOW) / RATE).toBeLessThan(1.5)
    expect(fed.slice(n + began).map((x) => x.w)).toEqual(mic.slice(began))
  })

  it('knows once somebody has spoken into it whether the room is as quiet as before, whoever makes the noise', () => {
    const { floor: f } = floor()
    expect(f.stirs(windowsOf(speech(9, 0.4, -30))[5])).toBe(false)
    for (const w of windowsOf(room(1))) f.take(w, null)
    const mic = windowsOf(plus(returned(SAID, 40, gone), placed(speech(9, 0.9, -34), 1.5, 3), room(3)))
    windowsOf(SAID).forEach((own, i) => f.take(mic[i], own, 1, true))
    // The room by itself is quiet for seconds; a voice never for one, too soft for the detector or not.
    const longest = (x: Float32Array) => Math.max(...windowsOf(x).map((w) => (f.stirs(w) ? '1' : '0')).join('').split('1').map((q) => q.length))
    expect(longest(room(4, 8))).toBeGreaterThan(62)
    expect(longest(plus(speech(9, 3, -48), room(3, 8)))).toBeLessThan(20)
  })

  it('knows its own voice for two seconds after, and no longer; and of a new thing it says, only that', () => {
    const { floor: f } = floor()
    expect(f.voice()).toBeNull()
    const quiet = new Float32Array(WINDOW)
    const say = (x: Float32Array, of: number) => windowsOf(x).forEach((own) => f.take(quiet, own, of, true))
    say(SAID, 1)
    // Its pauses are no voice.
    expect(f.voice()!.length).toBeLessThanOrEqual(SAID.length)
    expect(f.voice()!.length).toBeGreaterThan(SAID.length / 2)
    for (let i = 0; i < 60; i++) f.take(quiet, null)
    expect(f.voice()).not.toBeNull()
    say(SAID.subarray(0, RATE / 2), 2)
    expect(f.voice()!.length).toBeLessThanOrEqual(RATE / 2)
    for (let i = 0; i < 64; i++) f.take(quiet, null)
    expect(f.voice()).toBeNull()
  })

  it('a second thing it says right after the first is its own again, though somebody spoke into that', () => {
    const { over, fed, floor: f } = floor()
    for (const w of windowsOf(room(1))) f.take(w, null)
    const mic = windowsOf(plus(returned(SAID, 40, gone), placed(speech(9, 0.6, -34), 1, 3), room(3)))
    windowsOf(SAID).forEach((own, i) => f.take(mic[i], own, 1, true))
    expect(over).toHaveLength(1)
    const [n, again] = [fed.length, windowsOf(plus(returned(SAID, 40, gone), room(3)))]
    windowsOf(SAID).forEach((own, i) => f.take(again[i], own, 2, true))
    expect(over).toHaveLength(1)
    expect(fed.slice(n).every((x) => x.nothing)).toBe(true)
  })

  it('a film that was on before is the room, and somebody louder is still heard over it', () => {
    const film = speech(21, 14, -46)
    for (const near of [null, -26]) {
      const { over, floor: f } = floor()
      const all = windowsOf(plus(film, noise(5, 14, -66)))
      for (const w of all.slice(0, 300)) f.take(w, null)
      const said = near === null ? noise(1, 3, -120) : placed(speech(9, 0.9, near), 1.5, 3)
      const mic = windowsOf(plus(returned(SAID, 40, gone), said))
      windowsOf(SAID).forEach((own, i) => f.take(mic[i].map((x, k) => x + all[300 + i][k]), own, 1, true))
      expect(over).toHaveLength(near === null ? 0 : 1)
      if (near !== null) expect((over[0] * WINDOW) / RATE).toBeGreaterThan(1.5)
    }
  })

  it('what was said to Mayorly just before is no part of the room: they may speak into its question as loud as that', () => {
    const asks = (told: boolean) => {
      const { over, floor: f } = floor()
      for (const w of windowsOf(room(2))) f.take(w, null)
      for (const w of windowsOf(plus(speech(9, 6, -30), room(6)))) f.take(w, null)
      for (const w of windowsOf(room(1, 7))) f.take(w, null)
      if (told) f.said(Math.ceil((7 * RATE) / WINDOW), Math.floor(RATE / WINDOW))
      const mic = windowsOf(plus(returned(SAID, 40, gone), placed(speech(9, 0.9, -34), 1.5, 3), room(3)))
      windowsOf(SAID).forEach((own, i) => f.take(mic[i], own, 1, true))
      return over.length
    }
    expect([asks(false), asks(true)]).toEqual([0, 1])
  })

  it('keys and doors are loud enough, but no voice: it talks on, and hears who speaks after them', () => {
    const heard = { voice: false }
    const over: number[] = []
    const f = new Floor({ feed: () => {}, voiced: () => heard.voice, over: (n) => void over.push(n) })
    for (const w of windowsOf(room(1))) f.take(w, null)
    const mic = windowsOf(plus(returned(SAID, 40, gone), placed(speech(9, 1.6, -30), 1, 3), room(3)))
    windowsOf(SAID).forEach((own, i) => {
      heard.voice = i > 62
      f.take(mic[i], own, 1, true)
    })
    expect(over).toHaveLength(1)
    expect(over[0]).toBeGreaterThan(62)
  })
})
