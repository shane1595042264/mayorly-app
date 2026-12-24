import { describe, expect, it } from 'vitest'
import { Echo, ROOM, type Room } from './echo'
import { RATE } from './listener'
import { noise, placed, plus, returned, spoken, windowsOf } from './speech.fixture'

// Its own voice taken out of the microphone. How it fares in rooms with bent speakers, clocks that run apart and people
// who walk about is measured elsewhere (docs/voice.md, Its own voice); here, that it does what it is for.

const loud = (x: Float32Array) => 10 * Math.log10(x.reduce((a, v) => a + v * v, 0) / x.length + 1e-12)
const between = (x: Float32Array, from: number, to: number) => x.subarray(Math.round(from * RATE), Math.round(to * RATE))
/** As much as comes back, 40 ms late: 14 dB under what is played, at -14. */
const back = (x: Float32Array, db = -14) => returned(x, 40, () => db)
function through(heard: Float32Array, played: Float32Array, room: Room | null = null) {
  const e = new Echo(room)
  const p = windowsOf(played)
  const left = new Float32Array(heard.length)
  windowsOf(heard).forEach((w, i) => left.set(e.take(w, p[i]).left, i * w.length))
  return { left, e }
}
const SAID = spoken(1, 6, -14)
const QUIET = noise(5, 6, -70)

describe('its own voice in the microphone', () => {
  it('is found by itself, as late as it comes back, and taken out within seconds', () => {
    const mic = plus(back(SAID), QUIET)
    const { left, e } = through(mic, SAID)
    expect(e.late! / RATE).toBeCloseTo(0.04, 2)
    expect(loud(between(mic, 3, 6)) - loud(between(left, 3, 6))).toBeGreaterThan(12)
  })

  it('what somebody else says meanwhile stays, though its own is far louder', () => {
    const near = placed(spoken(9, 1, -36), 4, 6)
    const { left } = through(plus(back(SAID), near, QUIET), SAID)
    const says = between(near, 4, 5)
    const rest = between(left, 4, 5).map((v, i) => v - says[i])
    expect(loud(between(left, 4, 5))).toBeGreaterThan(loud(says) - 1)
    // What is there besides them is less than they are.
    expect(loud(rest)).toBeLessThan(loud(says) - 3)
  })

  it('the next time it knows the room from the start, and in a moment how loud the speakers are now', () => {
    const { e } = through(plus(back(SAID), QUIET), SAID)
    const room = e.room()!
    expect(room).toHaveLength(ROOM)
    const next = spoken(3, 2, -14)
    const early = (db: number, r: Room | null) => {
      const mic = plus(back(next, db), noise(6, 2, -70))
      return loud(between(mic, 0.4, 1)) - loud(between(through(mic, next, r).left, 0.4, 1))
    }
    expect(early(-14, room)).toBeGreaterThan(early(-14, null) + 4)
    for (const turned of [10, -8]) expect(early(-14 + turned, room), `${turned} dB`).toBeGreaterThan(10)
  })

  it('that does not come back, into headphones, is not looked for in what is said: nothing is changed', () => {
    const mic = plus(placed(spoken(9, 2, -30), 1, 6), QUIET)
    const { left, e } = through(mic, SAID)
    expect([e.late, e.room()]).toEqual([null, null])
    expect(left.subarray(0, 4 * RATE)).toEqual(mic.subarray(0, 4 * RATE))
  })

  // A buffer on the way runs dry or over on a busy computer, or somebody turns the speakers up while it talks.
  it.each([['10 ms later', 160, 0], ['20 ms sooner', -320, 0], ['60 ms later', 960, 0], ['10 dB louder', 0, 10], ['8 dB softer', 0, -8]])('is taken out again a moment after it comes back %s, from one sample to the next', (_, by, db) => {
    const b = back(SAID)
    const at = 3 * RATE
    const mic = plus(b.map((v, i) => (i < at ? v : (b[i - by] ?? 0) * 10 ** (db / 20))), QUIET)
    const { left, e } = through(mic, SAID)
    expect(e.slips).toBeGreaterThan(0)
    expect((e.late! / RATE) * 1000).toBeCloseTo(40 - 0.5 + by / 16, 0)
    expect(loud(between(mic, 3.3, 4)) - loud(between(left, 3.3, 4))).toBeGreaterThan(8)
  })

  it('no person is taken for that, however loud', () => {
    for (const db of [-34, -24, -14]) {
      const { e } = through(plus(back(SAID), placed(spoken(9, 2, db), 3, 6), QUIET), SAID)
      expect([db, Math.round((e.late! / RATE) * 1000)]).toEqual([db, 40])
    }
  })

  it('is followed where the two clocks run apart', () => {
    // A tenth of a millisecond in every second: a USB microphone beside the computer's own speakers.
    const [x, long] = [spoken(1, 10, -14), noise(5, 10, -70)]
    const b = back(x)
    const slow = b.map((_, i) => ((at) => b[Math.floor(at)] * (1 - (at % 1)) + (b[Math.floor(at) + 1] ?? 0) * (at % 1))(i * (1 - 1e-4)))
    const { left, e } = through(plus(slow, long), x)
    expect(e.late! / RATE).toBeGreaterThan(0.0397)
    expect(loud(between(slow, 7, 10)) - loud(between(left, 7, 10))).toBeGreaterThan(8)
  })
})
