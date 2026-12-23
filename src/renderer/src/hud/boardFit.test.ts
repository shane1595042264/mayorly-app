import { describe, expect, it } from 'vitest'
import { boardFit } from './boardFit'

describe("voice's board on its screen", () => {
  it('is its own size where a pet in a corner keeps its room, and never above it', () => {
    expect(boardFit(400, 900)).toBe(1)
    expect(boardFit(660, 900)).toBe(1)
    expect(boardFit(10, 2000)).toBe(1)
  })

  it('shrinks clear of the pet, down to a fifth off', () => {
    expect(boardFit(720, 900) * 720).toBeCloseTo(660)
    expect(boardFit(825, 900)).toBeCloseTo(0.8)
  })

  it('past that keeps only clear of the edges', () => {
    // Clear of the pet it would be 0.79 of its size, which nobody reads from the kitchen.
    expect(boardFit(835, 900)).toBe(1)
    expect(boardFit(720, 640) * 720).toBeCloseTo(592)
  })

  it('fits whatever the board and the window', () => {
    for (let height = 80; height <= 1400; height += 7) {
      for (const room of [480, 640, 672, 720, 900, 1080, 1440, 1920]) {
        const k = boardFit(height, room)
        expect(k).toBeGreaterThan(0)
        expect(k).toBeLessThanOrEqual(1)
        expect(k * height).toBeLessThanOrEqual(room - 48 + 1e-9)
      }
    }
  })
})
