import { describe, expect, it } from 'vitest'
import { isMine, learned, likeness, sameVoice, voiceprint } from './speaker'

/** A voice saying something: the same direction, off by some. */
function voice(seed: number, off = 0.35) {
  let a = seed * 7919
  const next = () => (((a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1)
  const base = Array.from({ length: 64 }, next)
  return () => base.map((x) => x + next() * off * 2)
}

describe('whose voice it was', () => {
  const [me, other] = [voice(1), voice(2)]
  const print = voiceprint(Array.from({ length: 6 }, me))

  it('one person\'s sayings are alike, another\'s are not, however loud', () => {
    expect(likeness(print, me())).toBeGreaterThan(0.7)
    expect(Math.abs(likeness(print, other()))).toBeLessThan(0.4)
    const quiet = me().map((x) => x / 50)
    expect(likeness(print, quiet)).toBeGreaterThan(0.7)
  })

  it('two pieces of talk are one person\'s or two people\'s', () => {
    expect([sameVoice(me(), me()), sameVoice(me(), other()), sameVoice(other(), other())]).toEqual([true, false, true])
  })

  it('a short word is let through on less, and a more careful setting asks for more', () => {
    expect([isMine(0.35, 400, 'eager'), isMine(0.35, 700, 'eager'), isMine(0.4, 700, 'eager'), isMine(0.4, 1500, 'eager')]).toEqual([true, false, true, false])
    expect([isMine(0.5, 1500, 'eager'), isMine(0.5, 1500, 'steady'), isMine(0.55, 1500, 'steady'), isMine(0.55, 1500, 'careful')]).toEqual([true, false, true, false])
  })

  it('an answer said into what Mayorly was saying needs less, since half of what tells a voice is lost there', () => {
    expect([isMine(0.25, 700, 'eager'), isMine(0.25, 700, 'eager', true), isMine(0.15, 700, 'eager', true), isMine(0.25, 700, 'careful', true)]).toEqual([false, true, false, false])
  })

  it('learns the room from what was surely theirs, and nothing from what was not', () => {
    const far = voice(1, 0.6)
    let p = print
    for (let i = 0; i < 30; i++) p = learned(p, far())
    expect(p.n).toBeGreaterThan(20)
    expect(likeness(p, far())).toBeGreaterThan(0.6)
    expect(learned(print, other())).toBe(print)
    expect(Math.hypot(...p.mean)).toBeCloseTo(1)
  })
})
