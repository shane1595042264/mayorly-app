import { describe, expect, it } from 'vitest'
import { hand, MAX_CARDS } from './hand'

describe('the hand of keys', () => {
  it('starts at the centre and leaves nothing when empty', () => {
    expect(hand([], 600)).toEqual({ cards: [], pile: 0 })
    expect(hand([55], 600)).toEqual({ cards: [{ index: 0, x: 0, width: 55 }], pile: 0 })
    expect(hand([120], 0)).toEqual({ cards: [], pile: 0 })
    expect(hand([120], 11)).toEqual({ cards: [{ index: 0, x: 0, width: 11 }], pile: 0 })
  })

  it('closes the gaps, overlaps, then puts the oldest under a pile', () => {
    const keys = (n: number) => hand(Array(n).fill(55), 1000)
    const gap = (n: number) => {
      const { cards } = keys(n)
      return cards[1].x - cards[0].x - 55
    }
    expect(gap(2)).toBeGreaterThan(gap(6))
    expect(gap(6)).toBeGreaterThan(0)
    expect(gap(12)).toBeLessThan(0)
    expect(keys(12).pile).toBe(0)
    expect(keys(13).pile).toBeGreaterThan(0)
    expect(keys(500).cards).toHaveLength(12)
    expect(keys(500).cards[0].index).toBe(488)
  })

  it('keeps a long new chord whole while sharing the remaining space', () => {
    const { cards } = hand([160, 55, 270], 415)
    expect(cards[2].width).toBe(270)
    const left = cards.map(({ x, width }) => x - width / 2)
    expect(left[1] - left[0]).toBeGreaterThan(left[2] - left[1])
    expect(left[0]).toBe(-415 / 2)
  })

  it('keeps the pile when the window grows after older cards were put away', () => {
    const { cards, pile } = hand([60, 60], 800, true)
    expect(pile).toBeGreaterThan(0)
    expect(cards[0].x - 30 - pile).toBe(-(cards[1].x + 30))
  })

  it('fits and centres every hand, pile included, with a strip of every visible card in order', () => {
    const widths: number[] = []
    for (let n = 1; n <= 500; n++) {
      widths.push(n % 7 === 0 ? 1 : n % 11 === 0 ? 5000 : 30 + (n * 91.7) % 240)
      for (const room of [96, 185, 320, 1080 * 0.6, 1512 * 0.6, 2560 * 0.6]) {
        const { cards, pile } = hand(widths, room)
        const left = cards.map(({ x, width }) => x - width / 2)
        const right = cards.map(({ x, width }) => x + width / 2)
        expect(left[0] - pile).toBe(-right.at(-1)!)
        expect(right.at(-1)! * 2).toBeLessThanOrEqual(room)
        expect(cards.length).toBeLessThanOrEqual(MAX_CARDS)
        expect(pile > 0).toBe(cards.length < n)
        expect(cards.every(({ width, index }, i) =>
          index === n - cards.length + i && width >= 16 &&
          (i === 0 || (left[i] - left[i - 1] >= 16 && right[i] > right[i - 1])),
        )).toBe(true)
      }
    }
  })
})
