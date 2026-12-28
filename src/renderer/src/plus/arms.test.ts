import { describe, expect, it } from 'vitest'
import { digitOf } from './arms'

// The number on a tile is the key that picks it, in every arm: until the Mode and Orders arms said theirs, a press there did nothing.
describe('the number keys of the swap menu', () => {
  /** What a press picks, as the menu finds it. */
  const picks = (arm: { n?: number }[], digit: number) => arm.findIndex((o, i) => digitOf(o, i) === digit)
  const ARMS: Record<string, { n?: number }[]> = {
    'the ledgers and the couch': [...Array.from({ length: 8 }, (_, i) => ({ n: i + 1 })), { n: 0 }],
    'the tasks': Array.from({ length: 7 }, (_, i) => ({ n: i + 1 })),
    'the modes, with supersets': Array.from({ length: 6 }, () => ({})),
    'the orders, with another chore': Array.from({ length: 6 }, () => ({})),
    'more than there are keys': Array.from({ length: 12 }, () => ({})),
  }
  for (const [name, arm] of Object.entries(ARMS)) it(`picks what it is on: ${name}`, () => {
    arm.forEach((o, i) => { if (digitOf(o, i) <= 9) expect(picks(arm, digitOf(o, i))).toBe(i) })
    expect(new Set(arm.map(digitOf)).size).toBe(arm.length)
  })
})
