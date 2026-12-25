import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { evened, Lift } from './lift'
import { RATE, WINDOW } from './listener'
import type { Sound } from './wire'

// The microphone's tap (public/mic-tap.js), run as the page runs it: 128 samples at a time. And how loud the detector
// is given what it sends.

const code = readFileSync(join(import.meta.dirname, '../../renderer/public/mic-tap.js'), 'utf8')
function tap(options?: object) {
  const out: Sound[] = []
  let Tap: new (options?: object) => { process(inputs: Float32Array[][]): boolean } = null!
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', code)(class { port = { postMessage: (m: Sound) => out.push(m) } }, (_: string, c: typeof Tap) => (Tap = c), RATE)
  const t = new Tap(options)
  return {
    out,
    /** Plays it; what came out meanwhile. */
    play(x: Float32Array): Sound[] {
      const from = out.length
      for (let i = 0; i + 128 <= x.length; i += 128) t.process([[x.subarray(i, i + 128)]])
      return out.slice(from)
    },
    process: (inputs: Float32Array[][]) => t.process(inputs),
  }
}
let seed = 1
const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647
const amp = (db: number) => 10 ** (db / 20)
/** Seconds of a room: steady noise this loud. */
const room = (s: number, db: number) => Float32Array.from({ length: Math.round((s * RATE) / WINDOW) * WINDOW }, () => (chance() - 0.5) * Math.sqrt(12) * amp(db))
const tone = (s: number, hz: number, db: number) => Float32Array.from({ length: Math.round((s * RATE) / WINDOW) * WINDOW }, (_, i) => Math.sin((2 * Math.PI * hz * i) / RATE) * Math.SQRT2 * amp(db))
const plus = (a: Float32Array, b: Float32Array) => a.map((v, i) => v + (b[i] ?? 0))
const level = (x: Float32Array) => 10 * Math.log10(x.reduce((a, v) => a + v * v, 0) / x.length)
const windows = (all: Sound[]) => all.reduce((a, m) => a + m.sound.length / WINDOW, 0)

it('one that takes another\'s place knows the room from its first window, whoever is speaking in it', () => {
  const before = tap()
  const lift = before.play(room(5, -65)).at(-1)!.lift
  expect(lift).toBeGreaterThan(4)
  const loud = plus(room(0.5, -65), tone(0.5, 400, -30))
  const next = tap({ processorOptions: { lift } }).play(loud)
  expect(next.every((m) => Math.abs(m.lift / lift - 1) < 0.01 && m.still === 0)).toBe(true)
  // One that knows of none takes who is speaking for the room.
  expect(tap().play(loud).at(-1)!.lift).toBeLessThan(2)
})

describe('while something is said out loud', () => {
  /** What was heard and what was played, in its two inputs. */
  const both = (t: ReturnType<typeof tap>, mic: Float32Array, own: Float32Array | null) => {
    const from = t.out.length
    for (let i = 0; i + 128 <= mic.length; i += 128) t.process([[mic.subarray(i, i + 128)], own ? [own.subarray(i, i + 128)] : []])
    return t.out.slice(from)
  }
  it('what is played goes out with each window of what is heard, sample for sample, and the room is listened to as it comes', () => {
    const t = tap()
    expect(both(t, room(6, -70), null).every((m) => m.own === undefined)).toBe(true)
    // A whole second may be kept back as it begins.
    const [mic, own] = [room(3, -70), tone(3, 300, -20)]
    const sent = both(t, mic, own)
    expect(sent.slice(1).every((m) => !m.quiet && m.sound.length === WINDOW && m.own!.length === WINDOW)).toBe(true)
    const all = Float32Array.from(sent.flatMap((m) => [...m.own!]))
    const at = all.findIndex((x) => x !== 0)
    expect(all.subarray(at, at + RATE)).toEqual(own.subarray(own.findIndex((x) => x !== 0)).subarray(0, RATE))
    // What was kept back before it began has nothing of it.
    expect(at / WINDOW).toBeLessThanOrEqual(31)
    // Joined and silent, between two pieces, it is still said to be there; and with nothing joined it is not.
    expect(both(t, room(0.5, -70), new Float32Array(RATE / 2)).every((m) => m.own)).toBe(true)
    const after = both(t, room(4, -70), null)
    expect(after.slice(1).every((m) => m.own === undefined)).toBe(true)
    expect(after.at(-1)!.quiet).toBe(true)
  })
})

describe('the microphone\'s tap', () => {
  it('says for how long nothing has been louder than the room: not at all while anything is, two seconds at the most', () => {
    const t = tap()
    t.play(room(6, -70))
    expect(t.play(plus(room(1, -70), tone(1, 500, -40))).at(-1)!.still).toBe(0)
    const after = t.play(room(4, -70))
    // The first of them still has the end of it.
    expect(after.slice(1, 41).map((m) => m.still)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1))
    expect(after.at(-1)).toMatchObject({ quiet: true, still: 62 })
  })

  it('sends a quiet room a second at once, and says that it was quiet', () => {
    const t = tap()
    t.play(room(6, -70))
    const sent = t.play(room(20, -70))
    expect(sent.length).toBeGreaterThanOrEqual(19)
    expect(sent.length).toBeLessThanOrEqual(22)
    expect(sent.every((m) => m.quiet && m.sound.length <= RATE)).toBe(true)
  })

  it('sends a voice as it comes from its first window on, with what was kept back before it, and goes on for two seconds after', () => {
    const t = tap()
    t.play(room(10, -70))
    const before = windows(t.out)
    const said = t.play(plus(tone(0.64, 500, -50), room(0.64, -70)))
    expect(said[0].quiet).toBe(false)
    // All of what was kept back and the first window of the voice.
    expect(before + windows(said.slice(0, 1))).toBe(Math.round((10 * RATE) / WINDOW) + 1)
    expect(said.slice(1).every((m) => !m.quiet && m.sound.length === WINDOW)).toBe(true)
    const after = t.play(room(4, -70))
    const live = after.filter((m) => !m.quiet).length * WINDOW
    expect(live / RATE).toBeGreaterThan(1.9)
    expect(live / RATE).toBeLessThan(2.3)
    expect(after.at(-1)!.quiet).toBe(true)
  })

  it('loses nothing on the way, and takes out only what is lower than any voice', () => {
    const t = tap()
    const x = plus(tone(12, 700, -40), tone(12, 20, -30))
    t.play(x)
    const all = Float32Array.from(t.out.flatMap((m) => [...m.sound]))
    expect(all.length).toBeGreaterThan(x.length - 32 * WINDOW)
    expect(level(all.subarray(RATE, 2 * RATE))).toBeCloseTo(-40, 0)
    // Lined up with what went in.
    const at = (k: number) => all.subarray(k, k + 4000).reduce((a, v, i) => a + v * x[k + i], 0)
    expect(at(RATE * 3)).toBeGreaterThan(0)
  })

  it('is not kept awake by a hum, nor for longer than ten seconds by a fan', () => {
    const t = tap()
    t.play(plus(room(8, -70), tone(8, 30, -40)))
    expect(t.play(plus(room(4, -70), tone(4, 30, -40))).every((m) => m.quiet)).toBe(true)
    expect(t.play(room(8, -50)).every((m) => !m.quiet)).toBe(true)
    t.play(room(6, -50))
    expect(t.play(room(4, -50)).every((m) => m.quiet)).toBe(true)
    // Off again: the room is as quiet as before at once.
    expect(t.play(room(4, -70)).at(-1)!.lift).toBeGreaterThan(5)
  })

  it('says how much louder the detector may have it: a lot in a silent room, nothing in a loud one, and stands a dead microphone', () => {
    const lift = (db: number) => {
      const t = tap()
      t.play(room(12, db))
      return 20 * Math.log10(t.out.at(-1)!.lift)
    }
    expect(lift(-70)).toBeGreaterThan(18)
    expect(lift(-70)).toBeLessThan(28)
    expect(lift(-30)).toBe(0)
    expect(lift(-110)).toBe(40)
    const t = tap()
    const sent = t.play(new Float32Array(12 * RATE))
    expect(sent.at(-1)).toMatchObject({ quiet: true, lift: 100 })
    expect(sent.at(-1)!.sound.every((v) => v === 0)).toBe(true)
    // Nothing connected yet.
    expect(t.process([])).toBe(true)
    expect(t.process([[]])).toBe(true)
  })
})

describe('how loud the detector is given it', () => {
  const each = (l: Lift, x: Float32Array, most: number) => {
    const out: number[] = []
    for (let i = 0; i + WINDOW <= x.length; i += WINDOW) out.push(level(l.take(x.subarray(i, i + WINDOW), most)))
    return out
  }

  it('brings a voice to where the detector is at its best, from across the room or close by', () => {
    expect(each(new Lift(), tone(1, 400, -52), 100).at(-1)).toBeCloseTo(-25, 0)
    expect(each(new Lift(), tone(1, 400, -10), 100).at(-1)).toBeCloseTo(-25, 0)
    // No louder than the room allows.
    expect(each(new Lift(), tone(1, 400, -52), 10).at(-1)).toBeCloseTo(-32, 0)
  })

  it('leaves the end of a word as far under it as it was, and is ready for somebody quieter two seconds later', () => {
    const l = new Lift()
    each(l, tone(0.6, 400, -20), 100)
    const tail = each(l, tone(0.2, 400, -50), 100)
    expect(tail[0]).toBeLessThan(-52)
    expect(tail.at(-1)).toBeLessThan(-50)
    each(l, room(2, -80), 100)
    expect(each(l, tone(0.5, 400, -45), 100).at(-1)).toBeGreaterThan(-28)
  })

  it('gives the recognizer something said as loud as anything else, near or far', () => {
    const top = (x: Float32Array) => Math.max(...Array.from({ length: Math.floor(x.length / WINDOW) }, (_, i) => level(x.subarray(i * WINDOW, (i + 1) * WINDOW))))
    const said = (db: number) => Float32Array.from([...room(0.3, db - 40), ...tone(0.5, 400, db), ...room(0.2, db - 40)])
    for (const db of [-60, -35, -8]) expect(top(evened(said(db)))).toBeCloseTo(-20, 0)
    expect(evened(new Float32Array(900))).toHaveLength(900)
    expect(evened(new Float32Array(0))).toHaveLength(0)
  })

  it('never goes past what sound can be', () => {
    const l = new Lift()
    const bang = new Float32Array(WINDOW)
    bang[7] = 0.9
    expect(Math.max(...l.take(bang, 100).map(Math.abs))).toBeLessThanOrEqual(1)
    expect([...l.take(new Float32Array(WINDOW), 100)].every((v) => v === 0)).toBe(true)
  })
})
