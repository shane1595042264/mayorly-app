import { describe, expect, it } from 'vitest'
import { nextStrike, STRIKES, type Rect, type Strike } from '../../../shared/impact'
import { around, CRACK, dice, lengthOf, onFrame, planOf, stormOf, type P, type Sky } from './strike'

// Lightning grown from a seed (MAYOR-114): another every time, and always one that hits something.

const home: Rect = { x: 0, y: 0, width: 1512, height: 944 }
const letters = (n: number): Rect[] => Array.from({ length: n }, (_, i) => ({ x: 756 - n * 13 + i * 26, y: 430, width: 24, height: 80 }))
const window1: Rect = { x: 260, y: 130, width: 940, height: 640 }
const sky = (over: Partial<Sky> = {}): Sky => ({ home, letters: letters(18), pointer: [360, 660], frames: [window1], tomato: [1420, 870], ...over })
const many = Array.from({ length: 300 }, (_, i): Strike => ({ kind: STRIKES[i % STRIKES.length], seed: 1 + i * 7919, from: 0.05 + 0.9 * ((i * 0.37) % 1) }))

describe('a strike', () => {
  it('is the same for one seed and another for every other', () => {
    const shape = (s: Strike) => JSON.stringify(planOf(s, sky()).channels.map((c) => c.path.map((p) => p.map(Math.round))))
    expect(shape(many[0])).toBe(shape({ ...many[0] }))
    expect(new Set(many.map(shape)).size).toBe(many.length)
  })

  it('comes from the top of the screen or round its edge, is there by the crack, and is over within the second', () => {
    for (const s of many) {
      const { channels, contacts, runs } = planOf(s, sky())
      const seen = [...channels.map((c) => c.path[0]), ...(s.kind === 'rim' ? runs.map((r) => onFrame(r.rect, r.from).p) : [])]
      expect([s, Math.min(...seen.map((p) => p[1])) < home.height * 0.2]).toEqual([s, true])
      expect([s, contacts.some((c) => c.at >= CRACK - 1 && c.at <= CRACK + 1)]).toEqual([s, true])
      for (const c of channels) {
        expect(c.path.length).toBeGreaterThan(1)
        expect(c.path.flat().every(Number.isFinite)).toBe(true)
        expect(c.born).toBeLessThanOrEqual(c.there)
      }
      expect([s, Math.max(...contacts.map((c) => c.at)) < 860]).toEqual([s, true])
      expect(channels.length).toBeLessThan(70)
    }
  })

  it('reaches every letter, from the one it hit outward', () => {
    for (const n of [1, 2, 7, 18, 60]) {
      for (const s of many.slice(0, 60)) {
        const { zaps, struck, contacts } = planOf(s, sky({ letters: letters(n) }))
        expect([s, n, zaps.length, zaps.every((z) => z >= CRACK && z < 780)]).toEqual([s, n, n, true])
        expect(struck.length).toBeGreaterThan(0)
        for (const x of struck) expect(x.letter >= 0 && x.letter < n).toBe(true)
        expect(contacts.some((c) => c.on === 'letter')).toBe(true)
      }
    }
  })

  it('finds something to hit with no words, no pointer, no windows and no tomato', () => {
    for (const s of many) {
      const { contacts, zaps } = planOf(s, sky({ letters: [], pointer: null, frames: [], tomato: null }))
      expect(zaps).toEqual([])
      expect([s, contacts.length > 0]).toEqual([s, true])
    }
  })

  it('uses what stands on the screen: the pointer, the tomato and the windows all get it now and then', () => {
    const on = new Set(many.flatMap((s) => planOf(s, sky()).contacts.map((c) => c.on)))
    expect([...on].sort()).toEqual(['edge', 'frame', 'letter', 'pointer', 'tomato'])
    // A bolt that comes down over a window's upper edge runs along it.
    const lit = many.filter((s) => planOf(s, sky()).runs.some((r) => r.rect === window1)).length
    expect(lit).toBeGreaterThan(many.length * 0.5)
  })

  it('branches, and its branches die out sooner than it does', () => {
    const forks = many.map((s) => planOf(s, sky()).channels.filter((c) => c.shape === 'fork').length)
    expect(forks.reduce((a, b) => a + b, 0) / forks.length).toBeGreaterThan(4)
    for (const c of planOf(many[0], sky()).channels.filter((x) => x.shape === 'fork')) expect(c.fades).toBeLessThan(100)
  })

  it('never lights the whole screen more than its one time: what comes again is only the bolt', () => {
    // The flash is drawn once, at the crack (hud/lightning.ts); the strokes after it are at most a handful.
    for (const s of many) expect(planOf(s, sky()).strokes.length).toBeLessThan(16)
  })
})

describe('round a frame', () => {
  it('goes from the upper left corner to the right and comes back to it', () => {
    const box: Rect = { x: 10, y: 20, width: 100, height: 50 }
    for (const p of [[10, 20], [60, 20], [110, 45], [80, 70], [10, 40]] as P[]) expect(onFrame(box, around(box, p)).p).toEqual(p)
    expect(onFrame(box, 300).p).toEqual([10, 20])
    expect(onFrame(box, -10).p).toEqual([10, 30])
    expect(onFrame(box, 50).out).toEqual([0, -1])
  })
})

describe('thunder', () => {
  it('is made of the bolt: as many cracks as strokes, a tick for each letter, and a roll as long as the path is far', () => {
    const rolls = new Set<number>()
    for (const s of many.slice(0, 80)) {
      const plan = planOf(s, sky())
      const storm = stormOf(plan, s.seed, home.height)
      expect(storm.strokes.length).toBe(plan.strokes.length)
      expect(storm.zaps.length).toBe(18)
      expect(storm.steps.length).toBeGreaterThan(2)
      expect(storm.steps.every((x, i) => x > 0 && x < CRACK / 1000 && (!i || x > storm.steps[i - 1]))).toBe(true)
      expect(storm.roll.length).toBeGreaterThan(5)
      expect(storm.roll.every((p) => p.late >= 0 && p.late < 3 && p.loud > 0)).toBe(true)
      rolls.add(Math.round(Math.max(...storm.roll.map((p) => p.late)) * 1000))
    }
    expect(rolls.size).toBeGreaterThan(70)
  })
})

describe('the next one', () => {
  it('never comes down the way the last did, nor from the same part of the sky', () => {
    const r = dice(7)
    let last: Strike | null = null
    const kinds = new Map<string, number>()
    for (let i = 0; i < 2000; i++) {
      const next: Strike = nextStrike(last, r)
      if (last) {
        expect(next.kind).not.toBe(last.kind)
        expect(Math.abs(next.from - last.from)).toBeGreaterThanOrEqual(0.25 - 1e-9)
      }
      expect(next.from).toBeGreaterThanOrEqual(0.05)
      expect(next.from).toBeLessThanOrEqual(0.95)
      kinds.set(next.kind, (kinds.get(next.kind) ?? 0) + 1)
      last = next
    }
    for (const k of STRIKES) expect(kinds.get(k)!).toBeGreaterThan(300)
  })
  it('takes a path with real length', () => {
    for (const s of many.slice(0, 40)) expect(Math.max(...planOf(s, sky()).channels.map((c) => lengthOf(c.path)))).toBeGreaterThan(80)
  })
})
