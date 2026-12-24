import { describe, expect, it } from 'vitest'
import { BEHIND, Behind } from './behind'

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
