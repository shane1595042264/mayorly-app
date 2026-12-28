import { describe, expect, it } from 'vitest'
import { digitOf } from '../plus/arms'
import { draftOf, keepDraft } from './useDraft'

describe('a line begun in a box that closed', () => {
  it('is there again for an hour, and gone once it is used', () => {
    keepDraft('capture', 'call the plumber about', 1000)
    expect(draftOf('capture', 1000 + 59 * 60_000)).toBe('call the plumber about')
    expect(draftOf('capture', 1000 + 61 * 60_000)).toBeNull()
    keepDraft('capture', 'call the plumber', 5000)
    keepDraft('capture', '')
    expect(draftOf('capture', 5001)).toBeNull()
  })
})

describe('the number on a tile of the swap menu', () => {
  it('is the one that picks it, in every arm: its own, or its place', () => {
    const orders: { n?: number }[] = [{}, {}, {}, {}]
    const ledgers = [{ n: 1 }, { n: 2 }, { n: 0 }]
    expect(orders.map((o, i) => digitOf(o, i))).toEqual([1, 2, 3, 4])
    expect(ledgers.map((o, i) => digitOf(o, i))).toEqual([1, 2, 0])
  })
})
