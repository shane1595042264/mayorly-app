import { describe, expect, it } from 'vitest'
import { flicked, MOST, pinched, rested, tapped, WHOLE } from './zoom'

const frame = { w: 360, h: 480 }
const picture = { w: 360, h: 270 }

describe('a picture under two fingers', () => {
  it('keeps what is between them there', () => {
    const z = pinched(WHOLE, { x: 50, y: -20 }, 100, { x: 80, y: 10 }, 200)
    // The point that was under the middle of the fingers is there still: size times where it is in the picture, and the way moved.
    expect([z.k, 50 * z.k + z.x, -20 * z.k + z.y]).toEqual([2, 80, 10])
    const on = pinched(z, { x: 0, y: 0 }, 100, { x: 0, y: 0 }, 50)
    expect([on.k, on.x, on.y]).toEqual([1, z.x / 2, z.y / 2])
  })
  it('comes to rest whole or larger, with nothing empty beside it', () => {
    expect(rested({ k: 0.7, x: 30, y: 9 }, picture, frame)).toEqual(WHOLE)
    expect(rested({ k: 2, x: 900, y: 300 }, picture, frame)).toEqual({ k: 2, x: 180, y: 30 })
    expect(rested({ k: 20, x: 0, y: 0 }, picture, frame).k).toBe(MOST)
  })
  it('goes close at a double tap and back at the next', () => {
    const z = tapped(WHOLE, { x: 40, y: 0 })
    expect([z.k, Math.round(40 * z.k + z.x)]).toEqual([2.6, 40])
    expect(tapped(z, { x: 0, y: 0 })).toEqual(WHOLE)
  })
  it('goes on, back or away with one finger', () => {
    expect([flicked(-80, 5), flicked(80, 5), flicked(10, 140), flicked(20, 20), flicked(60, 90)]).toEqual([1, -1, 'away', null, null])
  })
})
