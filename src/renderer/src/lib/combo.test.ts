import { describe, expect, it } from 'vitest'
import { arc, CONTACT, continues, FRAME, HOLD_MS, INVERT, milestone, poses, score, STOP_MS, sweepIn, timing, variation } from './combo'

describe('a hit', () => {
  it('lands in two frames, reverses for two, holds the exact pose for eight more and springs back in five', () => {
    const t = timing(Infinity)
    const frames = poses(t, variation(1), 1.7)
    expect(frames[0].transform).toContain('1.7')
    expect(frames[1].offset * t.strike).toBeCloseTo(2 * FRAME)
    expect(frames[1].transform).toBe(frames[2].transform)
    expect((frames[2].offset - frames[1].offset) * t.strike).toBeCloseTo(INVERT + 8 * FRAME)
    expect(t.strike - t.release).toBeCloseTo(5 * FRAME)
  })

  it('shortens the stop and the flight as the keys come closer', () => {
    let prev = timing(0)
    for (let gap = 1; gap <= 950; gap++) {
      const t = timing(gap)
      expect(t.freeze >= prev.freeze && t.freeze <= 134).toBe(true)
      expect(t.flight >= prev.flight && t.flight <= 250).toBe(true)
      expect(t.release).toBe(CONTACT + INVERT + t.freeze)
      prev = t
    }
    expect(timing(0).freeze).toBeCloseTo(3 * FRAME)
    expect(timing(0).flight).toBeCloseTo(100)
  })

  it('overlaps hits at thirty per second, with no delay added for earlier flights', () => {
    const gap = 1000 / 30
    const t = timing(gap)
    const ends: number[] = []
    for (let n = 0; n < 500; n++) {
      const start = n * gap
      ends.push(start + t.strike + t.flight)
      while (ends[0] <= start) ends.shift()
      expect(ends.length).toBeLessThanOrEqual(9)
    }
    expect(ends.at(-1)! - 499 * gap).toBeLessThan(320)
  })

  it('varies the hard lines and the arc, with repeatable seeds and exact endpoints', () => {
    for (let i = 0; i < 300; i++) {
      const v = variation(i)
      expect(v).toEqual(variation(i))
      expect(v.lines).not.toEqual(variation(i + 1).lines)
      expect(Math.abs(v.tilt)).toBeLessThanOrEqual(5)
      expect(v.lines.every((l) => l.width >= 2 && l.width <= 5 && l.length < 0.6)).toBe(true)
      const path = arc(120, 500, v, 60)
      expect(Math.abs(path[0].angle) + Math.abs(path.at(-1)!.angle)).toBe(0)
      expect(path[0]).toMatchObject({ x: 0, y: 0, scale: 1 })
      expect(path.at(-1)).toMatchObject({ x: 120, y: 500, scale: 0.38 })
      expect(path.every((p) => p.x >= -60 && p.x <= 180 && p.y >= -60 && p.y <= 500)).toBe(true)
    }
  })
})

describe('the number above the hand', () => {
  it('ends 900 ms after a tap and gives a held key time to arrive', () => {
    expect(continues(899)).toBe(true)
    expect(continues(900)).toBe(false)
    expect(sweepIn(385)).toBe(515)
    expect(HOLD_MS).toBe(4000)
    expect(sweepIn(HOLD_MS)).toBe(260)
  })
  it('appears at three, grows and heats up to red', () => {
    expect([1, 2, 3].map((n) => score(n).show)).toEqual([false, false, true])
    expect(score(3).heat).toBe(0)
    expect(score(10).size).toBeGreaterThan(score(3).size)
    expect(score(10).heat).toBeLessThan(score(25).heat)
    expect(score(500)).toEqual({ size: 68, heat: 1, show: true })
  })
  it('stops for nine frames only at the big counts', () => {
    expect(Array.from({ length: 501 }, (_, n) => n).filter(milestone)).toEqual([10, 25, 50, 100, 200, 300, 400, 500])
    expect(STOP_MS).toBeCloseTo(150)
  })
})
