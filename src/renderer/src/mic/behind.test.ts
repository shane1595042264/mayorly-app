import { describe, expect, it } from 'vitest'
import { BEHIND, Behind, joins, rest } from './behind'

// A microphone gives 1024 samples of 48,000 at once, the page takes 512 of 16,000, by a clock that stops when the
// computer hiccups.
function run(o: { secs: number; stops?: [at: number, ms: number][]; faster?: number }) {
  const b = new Behind()
  const says: number[] = []
  let stood = 0
  for (let t = 40; t < o.secs * 1000; t += 32) {
    for (const [at, ms] of o.stops ?? []) if (at > t - 32 && at <= t) stood += ms
    const given = Math.floor((t * (1 + (o.faster ?? 0)) + 7) / 21.333) * 21.333
    says.push(b.take(given, Math.floor((t - stood) / 32) * 32 - 32))
  }
  return says
}

describe('how far behind the microphone its page is', () => {
  it('is nothing while both keep step, whatever steps they go in', () => {
    expect(Math.max(...run({ secs: 120 }))).toBeLessThan(BEHIND / 2)
  })

  it('is as long as the page stood still, from then on', () => {
    const says = run({ secs: 60, stops: [[20_000, 40], [30_000, 90], [40_000, 60]] })
    const at = (s: number) => says[Math.round((s * 1000) / 32)]
    expect(at(19)).toBeLessThan(25)
    expect([at(29) > 20 && at(29) < BEHIND, Math.abs(at(39) - 130) < 25, Math.abs(at(59) - 190) < 25]).toEqual([true, true, true])
  })

  it('is told of a microphone whose clock runs faster too, which adds up over the hours', () => {
    const says = run({ secs: 1800, faster: 0.0001 })
    expect(says.at(-1)! - 180).toBeGreaterThan(-25)
    expect(Math.max(...run({ secs: 1800, faster: -0.0001 }))).toBeLessThan(BEHIND / 2)
  })

  it('says nothing before it has looked a few times', () => {
    const b = new Behind()
    expect([500, 0, 0, 0, 0, 0, 0].map((x) => b.take(x, 0))).toEqual([0, 0, 0, 0, 0, 0, 0])
  })
})

describe('where one tap goes on after another at the same microphone', () => {
  let seed = 11
  const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5
  /** What the microphone gives, 48,000 samples a second, and two taps that take every third of them, `apart` from each other. */
  const taps = (secs: number, of: (i: number) => number, apart: number) => {
    const all = Float32Array.from({ length: secs * 48_000 + 48 }, (_, i) => of(i))
    // Nothing above what 16,000 samples can hold, as a resampler leaves it.
    const cut = Float32Array.from({ length: 33 }, (_, i) => ((x) => (x ? Math.sin((Math.PI * x) / 3) / (Math.PI * x) : 1 / 3) * (0.5 + 0.5 * Math.cos((Math.PI * x) / 17)))(i - 16))
    const every = (from: number) => Float32Array.from({ length: secs * 16_000 }, (_, k) => cut.reduce((a, c, i) => a + c * (all[k * 3 + from + i] ?? 0), 0))
    return [every(0), every(apart)]
  }
  const hiss = () => chance() * 0.002
  /** A voice that falls from 130 Hz, by a seventh in a second, as at the end of a sentence. */
  const vowel = (i: number) => hiss() + [1, 2, 3, 4, 5, 8].reduce((a, k) => a + Math.sin((2 * Math.PI * 130 * k * i * (1 - 1.5e-6 * i)) / 48_000 + k) / k, 0) * 0.05

  // The new one began at 0.2 s, and the late one has just given what was heard up to 0.55 s.
  const [BEGAN, UP_TO] = [3200, 8800]
  it('is found to the sample in the hiss of a quiet room, or to the next one', () => {
    for (const apart of [0, 1, 2]) {
      const [late, now] = taps(1, hiss, apart)
      expect(Math.abs(joins(late.subarray(UP_TO - 512, UP_TO), now.subarray(BEGAN, 13_440))! - (UP_TO - BEGAN)), `${apart}`).toBeLessThanOrEqual(1)
    }
  })

  it('and while somebody speaks it goes on as they do, at most a turn or two of their voice sooner or later', () => {
    for (const apart of [0, 1, 2]) {
      const [late, now] = taps(1, vowel, apart)
      const since = now.subarray(BEGAN, 13_440)
      const at = joins(late.subarray(UP_TO - 512, UP_TO), since, true)!
      expect(Math.abs(at - (UP_TO - BEGAN)), `${apart}`).toBeLessThan(300)
      const [next, was] = [since.subarray(at, at + 256), late.subarray(UP_TO, UP_TO + 256)]
      const [off, all] = [next.reduce((a, x, k) => a + (x - was[k]) ** 2, 0), was.reduce((a, x) => a + x * x, 0)]
      expect(off / all, `${apart}`).toBeLessThan(0.05)
    }
  })

  it('but where two places are as good it would rather wait for the next sound', () => {
    const tone = (i: number) => Math.sin((2 * Math.PI * 500 * i) / 48_000) * 0.05 + hiss()
    const [late, now] = taps(1, tone, 0)
    const last = late.subarray(UP_TO - 512, UP_TO)
    expect([joins(last, now.subarray(BEGAN, 13_440)), joins(last, now.subarray(BEGAN, 13_440), true) !== null]).toEqual([null, true])
  })

  it('is not found before the new one has heard it, and what a room says is another thing from one moment to the next', () => {
    const [late, now] = taps(1, hiss, 1)
    for (const at of [512, 1600, 3200]) expect(joins(late.subarray(at, at + 512), now.subarray(3200, 13_440))).toBeNull()
  })

  it('with the microphone switched off it goes on at once', () => {
    expect(joins(new Float32Array(512), new Float32Array(2048))).toBe(2048)
  })

  it('goes on in whole windows, a few samples left out or given twice, whichever is less', () => {
    const since = Float32Array.from({ length: 4096 }, (_, i) => i)
    expect([rest(since, 1000).length, rest(since, 1000)[0]]).toEqual([3072, 1024])
    expect([rest(since, 1100).length, rest(since, 1100)[0]]).toEqual([3072, 1024])
    expect([rest(since, 1300).length, rest(since, 1300)[0]]).toEqual([2560, 1536])
    expect([rest(since, 4096).length, rest(since, 4000).length]).toEqual([0, 0])
  })
})
