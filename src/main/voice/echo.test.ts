import { describe, expect, it } from 'vitest'
import { Echo, loudEnd, ROOM, type Room } from './echo'
import { RATE } from './listener'
import { noise, placed, plus, returned, spoken, windowsOf } from './speech.fixture'

// Its own voice taken out of the microphone. How it fares in rooms with bent speakers, clocks that run apart and people
// who walk about is measured elsewhere (docs/voice.md, Its own voice); here, that it does what it is for.

const loud = (x: Float32Array) => 10 * Math.log10(x.reduce((a, v) => a + v * v, 0) / x.length + 1e-12)
const between = (x: Float32Array, from: number, to: number) => x.subarray(Math.round(from * RATE), Math.round(to * RATE))
/** As much as comes back, 40 ms late: 14 dB under what is played, at -14. */
const back = (x: Float32Array, db = -14) => returned(x, 40, () => db)
function through(heard: Float32Array, played: Float32Array, room: Room | null = null, beside = 0) {
  const e = new Echo(room, beside)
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
    expect([e.late, e.room(), e.nowhere]).toEqual([null, null, true])
    expect(left.subarray(0, 4 * RATE)).toEqual(mic.subarray(0, 4 * RATE))
  })

  it('that is heard only a while after it began, from speakers that wake late, is found after all', () => {
    const mic = plus(back(SAID).map((v, i) => (i < 2 * RATE ? 0 : v)), QUIET)
    const e = new Echo(null)
    const p = windowsOf(SAID)
    const nowhere = windowsOf(mic).map((w, i) => (e.take(w, p[i]), e.nowhere))
    // Until then it was nowhere, which was true.
    expect([nowhere[60], nowhere.at(-1)]).toEqual([true, false])
    expect(e.late! / RATE).toBeCloseTo(0.04, 2)
  })

  it('from speakers turned low, not much louder than the room, is learned as well', () => {
    const mic = plus(back(SAID, -41), QUIET)
    const { left, e } = through(mic, SAID)
    expect([e.late! / RATE, e.nowhere]).toEqual([expect.closeTo(0.04, 2), false])
    expect(loud(between(mic, 3, 6)) - loud(between(left, 3, 6))).toBeGreaterThan(6)
  })

  it('is not taken for found in the hiss of the room, before it is heard at all', () => {
    // As late as this through a Bluetooth speaker. The room it knows would fit anything there.
    const room = through(plus(back(SAID), QUIET), SAID).e.room()!
    for (const seed of [6, 7, 8, 9]) {
      const next = spoken(seed, 2, -14)
      const mic = plus(returned(next, 340, () => -14), noise(seed, 2, -60))
      const e = new Echo(room, loudEnd(windowsOf(noise(seed + 20, 2, -60))))
      const places = windowsOf(mic).map((w, i) => (e.take(w, windowsOf(next)[i]), e.late))
      expect(places.slice(0, 10)).toEqual(Array(10).fill(null))
      expect(places.at(-1)! / RATE).toBeCloseTo(0.34, 2)
      expect([e.fits! > 0.975, e.known, e.nowhere]).toEqual([true, true, false])
    }
  })

  it('knows another room for one, and what a low rumble adds to what is heard for none', () => {
    const room = through(plus(back(SAID), QUIET), SAID).e.room()!
    const next = spoken(3, 2, -14)
    let [a, b] = [0, 0]
    const hum = noise(11, 2, 0).map((v) => (b += 0.03 * ((a += 0.03 * (v - a)) - b)))
    const gain = 10 ** (-34 / 20) / Math.sqrt(hum.reduce((s, x) => s + x * x, 0) / hum.length)
    const loudHum = hum.map((v) => v * gain)
    const same = through(plus(back(next), loudHum), next, room, loudEnd(windowsOf(loudHum))).e
    expect([same.fits! > 0.975, same.known]).toEqual([true, true])
    const other = back(next).map((_, i, x) => 0.5 * x[i] + 0.6 * (x[i - 7] ?? 0) - 0.5 * (x[i - 23] ?? 0) + 0.4 * (x[i - 61] ?? 0))
    const e = through(plus(other, noise(6, 2, -70)), next, room).e
    expect([e.fits! < 0.975, e.known]).toEqual([true, false])
    // And learns that one from there on.
    expect(e.room()).not.toBeNull()
  })

  it('is not taken out of a sound it is not in: what is heard stays as it is, and it says so', () => {
    const mic = plus(back(SAID).map((v, i) => (i < 3 * RATE ? v : 0)), QUIET)
    const e = new Echo(null)
    const p = windowsOf(SAID)
    const all = windowsOf(mic).map((w, i) => ({ w, ...e.take(w, p[i]) }))
    const muted = all.slice(Math.ceil((3.2 * RATE) / 512))
    expect(muted.filter((x) => !x.there).length / muted.length).toBeGreaterThan(0.7)
    for (const x of muted) if (!x.there) expect(loud(x.left)).toBeLessThan(loud(x.w) + 1.8)
    // While it was, only a syllable that dies away was not.
    expect(all.slice(30, 90).filter((x) => !x.there).length).toBeLessThan(10)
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
