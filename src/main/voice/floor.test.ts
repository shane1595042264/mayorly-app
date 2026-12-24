import { describe, expect, it } from 'vitest'
import { Floor, type Returned } from './floor'
import { RATE, WINDOW } from './listener'
import { noise, placed, plus, returned, speech, spoken, windowsOf } from './speech.fixture'

// Who has the floor while Mayorly speaks: what the listener is given of what comes in.

function floor(voiced = true) {
  const fed: { w: Float32Array; nothing: boolean }[] = []
  const over: number[] = []
  const softer: boolean[] = []
  const perhaps: number[] = []
  return { fed, over, softer, perhaps, floor: new Floor({ feed: (w, nothing) => void fed.push({ w, nothing }), voiced: () => voiced, softer: (on) => void softer.push(on), over: (n) => void over.push(n), perhaps: (w) => void perhaps.push(w.length) }) }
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
      if (told) f.said(Math.ceil((7 * RATE) / WINDOW), Math.floor(RATE / WINDOW), () => false)
      const mic = windowsOf(plus(returned(SAID, 40, gone), placed(speech(9, 0.9, -34), 1.5, 3), room(3)))
      windowsOf(SAID).forEach((own, i) => f.take(mic[i], own, 1, true))
      return over.length
    }
    expect([asks(false), asks(true)]).toEqual([0, 1])
  })

  it('nor is what the same voice said before that; what another did is', () => {
    const asks = (theirs: boolean) => {
      const { over, floor: f } = floor()
      const at = (s: number) => Math.round((s * RATE) / WINDOW)
      for (const w of windowsOf(room(4))) f.take(w, null)
      for (const w of windowsOf(plus(speech(9, 6, -30), room(6)))) f.take(w, null)
      f.heard(at(6), 0)
      for (const w of windowsOf(plus(placed(speech(9, 1, -30), 1, 5), room(5, 7)))) f.take(w, null)
      const compared: number[] = []
      f.said(at(4), at(3), (windows) => (compared.push(windows.length), theirs))
      expect(compared).toEqual([at(6)])
      const mic = windowsOf(plus(returned(SAID, 40, gone), placed(speech(9, 0.9, -34), 1.5, 3), room(3)))
      windowsOf(SAID).forEach((own, i) => f.take(mic[i], own, 1, true))
      return over.length
    }
    expect([asks(false), asks(true)]).toEqual([0, 1])
  })

  it('keys and doors are loud enough, but no voice: it talks on, and hears who speaks after them', () => {
    const heard = { voice: false }
    const over: number[] = []
    const f = new Floor({ feed: () => {}, voiced: () => heard.voice, softer: () => {}, over: (n) => void over.push(n), perhaps: () => {} })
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

// The microphone as it is (MAYOR-94): its voice comes back from a laptop's own speakers louder than a person at it, and
// bent, so that not all of it can be taken out.
describe('with its voice still in the sound', () => {
  const bent = (x: Float32Array) => x.map((v) => Math.tanh(0.7 * v + 0.1 * v * v) / 0.7)
  const back = (x: Float32Array, db = 0) => returned(bent(x), 40, () => db, 0.1)
  const says = (f: Floor, own: Float32Array, of: number, near: Float32Array | null = null, db = 0) => {
    for (const w of windowsOf(room(1, of))) f.take(w, null)
    const all = [back(own, db), room(own.length / RATE, of + 40), ...(near ? [near] : [])]
    const mic = windowsOf(plus(...all))
    windowsOf(own).forEach((x, i) => f.take(mic[i], x, of, false))
    let told: Returned | null = null
    for (const w of windowsOf(room(0.5, of + 80))) told = f.take(w, null) ?? told
    return told!
  }
  const talks = [spoken(1, 5, -14), spoken(3, 4, -14), spoken(5, 4, -14), spoken(2, 4, -14)]

  it('it never stops for itself, turned up or down, and the listener hears nothing of it', () => {
    const { fed, over, floor: f } = floor()
    says(f, talks[0], 1)
    const n = fed.length
    for (const [i, db] of [0, 10, -6].entries()) says(f, talks[i + 1], i + 2, null, db)
    expect(over).toEqual([])
    expect(loudest(plus(...[fed.slice(n).filter((x) => x.nothing).map((x) => x.w)].flat()))).toBe(0)
  })

  it('tells how loud it came back, in a room how loud, and what was left of it, whoever spoke into it and however loud', () => {
    const { over, floor: f } = floor()
    talks.slice(0, 3).forEach((x, i) => says(f, x, i + 1))
    const alone = says(f, talks[3], 4)
    const into = says(f, talks[3], 5, placed(spoken(9, 1.2, -6), 2, 4))
    expect([over.length, into.near, alone.near]).toEqual([1, true, false])
    expect([alone.least! < -10, alone.room < alone.back - 20]).toEqual([true, true])
    expect(Math.abs(into.back - alone.back)).toBeLessThan(2)
    expect(into.least).toBeLessThan(-10)
  })

  it('nor where it is not in there at all any more: muted, or headphones plugged in, in the middle of it', () => {
    const { fed, over, softer, floor: f } = floor()
    talks.slice(0, 3).forEach((x, i) => says(f, x, i + 1))
    const [own, n] = [talks[3], fed.length]
    const mic = plus(back(own).map((v, i) => (i < 1.5 * RATE ? v : 0)), room(4, 77))
    windowsOf(own).forEach((x, i) => f.take(windowsOf(mic)[i], x, 9, false))
    for (const w of windowsOf(room(0.5))) f.take(w, null)
    expect([over, softer]).toEqual([[], []])
    // And what the listener is given as it ends is the room, not its own voice turned round.
    const heard = fed.slice(n).filter((x) => !x.nothing).map(({ w }) => 10 * Math.log10(w.reduce((a, v) => a + v * v, 0) / w.length))
    expect(heard.length).toBeGreaterThan(20)
    expect(Math.max(...heard)).toBeLessThan(-60)
    says(f, talks[0], 10)
    expect(over).toEqual([])
  })

  it('nor in another room, or through other speakers, than it knows; and it says how well that fitted', () => {
    const { over, floor: f } = floor()
    talks.slice(0, 3).forEach((x, i) => says(f, x, i + 1))
    expect(says(f, talks[3], 4).fits).toBeGreaterThan(0.975)
    const other = (x: Float32Array) => back(x, -6).map((_, i, b) => 0.5 * b[i] + 0.6 * (b[i - 7] ?? 0) - 0.5 * (b[i - 23] ?? 0) + 0.4 * (b[i - 61] ?? 0))
    const mic = windowsOf(plus(other(talks[0]), room(5, 78)))
    windowsOf(talks[0]).forEach((x, i) => f.take(mic[i], x, 11, false))
    let told: Returned | null = null
    for (const w of windowsOf(room(0.5))) told = f.take(w, null) ?? told
    expect(told!.fits).toBeLessThan(0.975)
    expect(over).toEqual([])
  })

  it('into headphones whoever is heard is somebody, but no film that was on before', () => {
    for (const [film, near, stops] of [[null, null, 0], [null, -34, 1], [-44, null, 0], [-44, -26, 1]] as const) {
      const { over, floor: f } = floor()
      const others = film === null ? noise(1, 26, -120) : speech(21, 26, film)
      const all = plus(others, noise(5, 26, -66))
      for (const w of windowsOf(all.subarray(0, 21 * RATE))) f.take(w, null)
      const own = talks[1]
      const mic = windowsOf(plus(all.subarray(21 * RATE), ...(near === null ? [] : [placed(speech(9, 0.9, near), 1.5, 4)])))
      windowsOf(own).forEach((x, i) => f.take(mic[i], x, 1, false))
      expect([film, near, over.length]).toEqual([film, near, stops])
      if (stops) expect((over[0] * WINDOW) / RATE).toBeLessThan(2)
    }
  })

  it('keys make it no softer, only what may be a voice does', () => {
    const softer: boolean[] = []
    const f = new Floor({ feed: () => {}, voiced: () => false, softer: (on) => void softer.push(on), over: () => {}, perhaps: () => {} })
    talks.slice(0, 3).forEach((x, i) => says(f, x, i + 1))
    says(f, talks[3], 4, placed(spoken(9, 1.2, -20), 2, 4))
    expect(softer).toEqual([])
  })

  it('nor when it comes back at another place from one moment to the next, as on a busy computer', () => {
    const { over, floor: f } = floor()
    talks.slice(0, 3).forEach((x, i) => says(f, x, i + 1))
    for (const by of [160, -160, 512, -512]) {
      const own = talks[3]
      const b = plus(back(own), room(4))
      const mic = windowsOf(b.map((_, i) => b[i < 2 * RATE ? i : i - by] ?? 0))
      let told: Returned | null = null
      windowsOf(own).forEach((x, i) => f.take(mic[i], x, 10 + by, false))
      for (const w of windowsOf(room(0.5))) told = f.take(w, null) ?? told
      expect([by, told!.slips > 0, told!.near]).toEqual([by, true, false])
    }
    expect(over).toEqual([])
  })

  it('somebody much softer than it speaks into it: it is told to be softer, and then to stop, and their words are there', () => {
    const { fed, over, softer, floor: f } = floor()
    talks.slice(0, 3).forEach((x, i) => says(f, x, i + 1))
    const n = fed.length
    says(f, talks[3], 4, placed(spoken(9, 1.2, -28), 2, 4))
    expect(softer.at(-1)).toBe(true)
    expect(over).toHaveLength(1)
    const at = (over[0] * WINDOW) / RATE
    expect(at).toBeGreaterThan(2)
    expect(at).toBeLessThan(3)
    const first = fed.slice(n + 31).findIndex((x) => !x.nothing)
    expect((first * WINDOW) / RATE).toBeLessThan(2.1)
  })

  it('what it knows of the room is there for the next voice process', () => {
    const one = floor()
    talks.slice(0, 3).forEach((x, i) => says(one.floor, x, i + 1))
    // Spoken into in its second second already.
    const early = (f: ReturnType<typeof floor>) => (says(f.floor, talks[3], 1, placed(spoken(9, 1.2, -24), 1.5, 4)), f.over.map((n) => (n * WINDOW) / RATE))
    expect(early(floor())).toEqual([])
    const two = floor()
    two.floor.knew(one.floor.learned()!)
    expect(early(two)[0]).toBeLessThan(2.2)
    two.floor.knew(null)
    expect(two.floor.learned()).toBeNull()
  })
})
