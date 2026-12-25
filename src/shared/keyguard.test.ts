import { describe, expect, it } from 'vitest'
import { guardLine, tellNow, toldOf, triedOf, twinsUntil, type GuardLine } from './keyguard'

/** The presses counted after these lines. */
const after = (...lines: GuardLine[]) => lines.reduce(triedOf, 0)

describe('a press with Option that came to nothing', () => {
  it('is a shortcut tried on its own, however often', () => {
    expect(after({ option: 1, since: 5000 })).toBe(1)
    expect(after({ option: 1, since: 60_000 }, { option: 1, since: 60_400 }, { option: 2, since: 61_000 })).toBe(4)
    expect(after(...Array.from({ length: 9 }, (_, i) => ({ option: 1, since: 5000 + i * 600 })))).toBe(9)
  })
  it('is one of somebody who had just been typing, once the typing is two seconds ago', () => {
    // Every second or so, from 0.8 s after the last letter on: the tries do not start the two seconds over.
    expect([1, 2, 3, 4].map((n) => after(...Array.from({ length: n }, (_, i) => ({ option: 1, since: 800 + i * 1000 }))))).toEqual([0, 0, 1, 2])
  })
  it('is none in the middle of writing, whichever comes first', () => {
    // An accent: Option+E, then the letter it goes on.
    expect(after({ option: 1, since: 9000 }, { typed: true })).toBe(0)
    expect(after({ option: 1, since: 300 })).toBe(0)
    expect(after({ option: 1, since: 300 }, { option: 1, since: 200 })).toBe(0)
    expect(after({ option: 1, since: null })).toBe(0)
  })
  it('stands when the guard goes away meanwhile', () => {
    expect(after({ option: 1, since: 9000 }, { guard: false }, { running: [] })).toBe(1)
  })
})

describe('how often the pet says why', () => {
  const MIN = 60_000
  const told = (times: number, knows = false) => ({ at: 0, times, knows })
  it('at once, then less and less', () => {
    expect(tellNow(toldOf(null), 0)).toBe(true)
    expect([9, 10].map((m) => tellNow(told(1), m * MIN))).toEqual([false, true])
    expect([59, 60].map((m) => tellNow(told(2), m * MIN))).toEqual([false, true])
    expect([1439, 1440].map((m) => tellNow(told(7), m * MIN))).toEqual([false, true])
  })
  it('once a day at most to one who has used Control since', () => {
    expect([10, 1439, 1440].map((m) => tellNow(told(1, true), m * MIN))).toEqual([false, false, true])
  })
  it('and is not silent for as long as a clock was set back', () => expect(tellNow({ at: 9 * MIN, times: 3, knows: true }, MIN)).toBe(true))
  it('as it was kept, or as if nothing had been said', () => {
    expect(toldOf({ at: 5, times: 2, knows: true })).toEqual({ at: 5, times: 2, knows: true })
    expect([undefined, 'x', {}, { at: 5 }, { times: 2 }, { at: 5, times: 0 }, { at: 'x', times: 1 }, { at: 5, times: 1.5 }].map(toldOf)).toEqual(Array(8).fill({ at: 0, times: 0, knows: false }))
    expect(toldOf({ knows: true })).toEqual({ at: 0, times: 0, knows: true })
  })
})

describe('how long Control works once the guard is gone', () => {
  it('is half a minute, and ten for one who is using it', () => {
    expect(twinsUntil(null, null)).toBe(0)
    expect(twinsUntil(100_000, null)).toBe(130_000)
    expect(twinsUntil(100_000, 90_000)).toBe(690_000)
    // Used long before: that was another time.
    expect(twinsUntil(10_000_000, 90_000)).toBe(10_030_000)
  })
})

describe('a line of the helper', () => {
  it('is one of four, or nothing', () => {
    expect(['{"guard":true}', '{"running":["voiceover"]}', '{"option":2,"since":5230}', '{"typed":true}'].map(guardLine)).toEqual([{ guard: true }, { running: ['voiceover'] }, { option: 2, since: 5230 }, { typed: true }])
    expect(['', 'x', 'null', '[]', '{}', '{"guard":1}', '{"option":0}', '{"option":-1}', '{"option":"2"}', '{"typed":false}'].map(guardLine)).toEqual(Array(10).fill(null))
    expect(guardLine('{"windows":[[0,25,800,600],[1,2,3],"x",[1,2,null,4]]}')).toEqual({ windows: [{ x: 0, y: 25, width: 800, height: 600 }] })
    expect(guardLine('{"option":1}')).toEqual({ option: 1, since: null })
    expect(guardLine('{"running":[1,"a"]}')).toEqual({ running: ['a'] })
  })
})
