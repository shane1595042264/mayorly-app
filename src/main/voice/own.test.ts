import { describe, expect, it } from 'vitest'
import { Floor } from './floor'
import { RATE, WINDOW } from './listener'
import { bandsOf, Own } from './own'
import { noise, placed, plus, returned, speech, windowsOf } from './speech.fixture'

// Whose voice it is while Mayorly talks: it never takes itself for somebody, and hears somebody soon.

const SECONDS = 6
const ROOM = noise(3, SECONDS + 1, -66)
/** Chromium has taken most of it out after a second, and little in the first. */
const cancelled = (loud: number) => (s: number) => loud - (s < 0.4 ? 14 : Math.min(38, 14 + (s - 0.4) * 24))
const before = windowsOf(noise(4, 0.45, -66))

/** The seconds after it began to talk at which somebody else was heard; null when nobody was. */
function hears(mic: Float32Array, played: Float32Array, clean: boolean): number | null {
  const own = new Own(before)
  const [h, p] = [windowsOf(mic), windowsOf(played)]
  const at = h.findIndex((w, i) => own.take(w, p[i], clean))
  return at < 0 ? null : ((at + 1) * WINDOW) / RATE
}

describe('its own voice', () => {
  const said = [1, 2, 3, 4, 5, 6].map((seed) => speech(seed, SECONDS, -14))

  it('is never somebody else, however late, loud and long the room gives it back', () => {
    for (const [i, x] of said.entries()) for (const [ms, db, tail] of [[10, -10, 0.2], [60, -22, 0.4], [180, -16, 0.6], [330, -26, 0.3]]) {
      expect(hears(plus(returned(x, ms, () => db, tail), ROOM), x, false), `${i} ${ms} left in`).toBeNull()
      expect(hears(plus(returned(x, ms, cancelled(db), tail), ROOM), x, true), `${i} ${ms} taken out`).toBeNull()
    }
  })

  it('and a sound made in the room is not, but for one that goes on like a voice', () => {
    const x = said[0]
    const knock = placed(noise(8, 0.05, -30), 2, SECONDS)
    expect(hears(plus(returned(x, 40, cancelled(-20)), knock, ROOM), x, true)).toBeNull()
  })

  it('gives way to somebody who speaks: at once where it is taken out, and to a loud one where it is not', () => {
    for (const [i, x] of said.entries()) {
      const near = placed(speech(20 + i, 1.2, -30), 2.5, SECONDS)
      const at = hears(plus(returned(x, 40, cancelled(-20)), near, ROOM), x, true)
      expect(at, `${i}`).toBeGreaterThan(2.5)
      expect(at, `${i}`).toBeLessThan(2.95)
      const loud = placed(speech(20 + i, 1.2, -18), 2.5, SECONDS)
      const slower = hears(plus(returned(x, 40, () => -34), loud, ROOM), x, false)
      expect(slower, `${i}`).toBeGreaterThan(2.5)
      expect(slower, `${i}`).toBeLessThan(3.3)
    }
  })

  it('hears somebody who begins as it does, once it has spoken in that room, and still never itself', () => {
    const early = (lately: Float64Array | null) => said.map((x, i) => {
      const own = new Own(before, lately)
      // Begun a bit before its first sound.
      const near = placed(speech(40 + i, 1, -30), 0, SECONDS)
      const [h, p] = [windowsOf(plus(returned(x, 40, cancelled(-20)), near, ROOM)), windowsOf(x)]
      const at = h.findIndex((w, k) => own.take(w, p[k], true))
      return at < 0 ? 9 : ((at + 1) * WINDOW) / RATE
    })
    const learned = (loud: number) => {
      const own = new Own(before)
      const [h, p] = [windowsOf(plus(returned(said[2], 40, cancelled(loud)), ROOM)), windowsOf(said[2])]
      h.forEach((w, i) => own.take(w, p[i], true))
      return own.most
    }
    const [anew, again] = [early(null), early(learned(-20))]
    expect(again.filter((t) => t <= 0.3).length).toBeGreaterThan(anew.filter((t) => t <= 0.3).length)
    expect(Math.max(...again)).toBeLessThan(0.7)
    // The room gives more of it back than the last time: it is still its own.
    for (const louder of [0, 4, 7]) for (const [i, x] of said.entries()) {
      const own = new Own(before, learned(-20))
      const [h, p] = [windowsOf(plus(returned(x, 40, cancelled(-20 + louder)), ROOM)), windowsOf(x)]
      expect(h.some((w, k) => own.take(w, p[k], true)), `${louder} dB more, ${i}`).toBe(false)
    }
  })

  it('headphones the last time, or speakers turned up since: at most once it stops for itself, not at every question from then on', () => {
    const quiet = () => noise(5, 1.5, -66)
    for (const [first, then] of [[-120, -20], [-120, -8], [-20, -8], [-20, -2]]) for (let seed = 1; seed <= 4; seed++) {
      const over: number[] = []
      let now = 0
      const f = new Floor({ feed: () => {}, voiced: () => true, softer: () => {}, over: () => void over.push(now), perhaps: () => {} })
      for (now = 1; now <= 4; now++) {
        for (const w of windowsOf(quiet())) f.take(w, null)
        const x = speech(seed + now, 2, -14)
        const mic = windowsOf(plus(returned(x, 40, (s) => (now === 1 ? first : then) - (s < 0.4 ? 6 : 38)), noise(6, 2, -66)))
        windowsOf(x).forEach((own, i) => f.take(mic[i], own, now, true))
      }
      expect(over.filter((q) => q > 2), `${first} then ${then}, ${seed}`).toEqual([])
      expect(over.length).toBeLessThanOrEqual(1)
    }
  })

  it('hears somebody between two of its pieces', () => {
    const x = placed(said[0].subarray(0, 2 * RATE), 0, SECONDS)
    const near = placed(speech(30, 1, -40), 3, SECONDS)
    expect(hears(plus(returned(x, 40, cancelled(-20)), near, ROOM), x, true)).toBeLessThan(3.4)
  })

  it('a loud room is no voice', () => {
    const x = said[1]
    const fan = noise(12, SECONDS, -44)
    const own = new Own(windowsOf(noise(13, 0.45, -44)))
    const [h, p] = [windowsOf(plus(returned(x, 40, cancelled(-20)), fan)), windowsOf(x)]
    expect(h.some((w, i) => own.take(w, p[i], true))).toBe(false)
  })
})

describe('the bands of a window', () => {
  it('a tone is loud in its own, and as loud as it is', () => {
    const tone = (hz: number, db: number) => Float32Array.from({ length: WINDOW }, (_, i) => Math.SQRT2 * 10 ** (db / 20) * Math.sin((2 * Math.PI * hz * i) / RATE))
    for (const [hz, b] of [[320, 0], [500, 1], [720, 2], [1000, 3], [1350, 4], [1800, 5], [2400, 6], [3300, 7]]) {
      const all = bandsOf(tone(hz, -20))
      expect(all.indexOf(Math.max(...all))).toBe(b)
      expect(all[b]).toBeCloseTo(-20, 0)
    }
    expect(Math.max(...bandsOf(new Float32Array(WINDOW)))).toBeLessThan(-100)
  })
})
