import { describe, expect, it } from 'vitest'
import { movedTo, overAt, pace, restsAt, wayOf } from './hold'

// Four rows with a gap of two under each; the third is twice as tall.
const ROWS = [{ top: 0, height: 50 }, { top: 52, height: 50 }, { top: 104, height: 100 }, { top: 206, height: 50 }]

describe('a row that is carried', () => {
  it('takes another’s place once its edge is past the middle of that one', () => {
    expect([0, 27, 28, 103, 105, 182, 900].map((dy) => overAt(ROWS, 0, dy))).toEqual([0, 0, 1, 1, 2, 3, 3])
    expect([0, -51, -53, -900].map((dy) => overAt(ROWS, 3, dy))).toEqual([3, 3, 2, 0])
  })
  it('has the ones between make way, by as much as it took itself', () => {
    expect(ROWS.map((_, i) => wayOf(ROWS, 0, 2, i))).toEqual([0, -52, -52, 0])
    expect(ROWS.map((_, i) => wayOf(ROWS, 2, 0, i))).toEqual([102, 102, 0, 0])
    expect(ROWS.map((_, i) => wayOf(ROWS, 1, 1, i))).toEqual([0, 0, 0, 0])
  })
  it('comes to rest where the list will have it', () => {
    // After the second and the third: they stand at 0 and 52, so it is at 154.
    expect(restsAt(ROWS, 0, 2)).toBe(154)
    expect(restsAt(ROWS, 3, 1)).toBe(-154)
    expect(restsAt(ROWS, 1, 1)).toBe(0)
  })
  it('stands between the two it was put down between', () => {
    const rows = ['a', 'b', 'c', 'd']
    expect([movedTo(rows, 0, 2), movedTo(rows, 3, 1), movedTo(rows, 1, 1)].map((x) => x.join(''))).toEqual(['bcad', 'adbc', 'abcd'])
  })
  it('takes the page along at its edges alone', () => {
    expect(pace(400, 100, 700)).toBe(0)
    expect(pace(100, 100, 700)).toBe(-14)
    expect(pace(700, 100, 700)).toBe(14)
    expect(pace(190, 100, 700)).toBe(-1)
  })
})
