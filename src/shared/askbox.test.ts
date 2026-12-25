import { describe, expect, it } from 'vitest'
import { ASK, askBox, askPlace, movedTo } from './askbox'

const MAC = { x: 0, y: 33, width: 1280, height: 799 }
const PORTRAIT = { x: -1080, y: -200, width: 1080, height: 1880 }

describe('the window with an answer', () => {
  it('comes up in the upper middle of the tomato\'s screen, as tall as what is in it', () => {
    expect(askBox(260, 1, null, [MAC], MAC)).toEqual({ x: 360, y: 145, width: 560, height: 260 })
    expect(askBox(40, 1, null, [MAC], MAC).height).toBe(ASK.least.height)
    // Never taller than most of the screen: the rest is scrolled to.
    expect(askBox(3000, 1, null, [MAC], MAC)).toMatchObject({ height: 559, y: 145 })
    // Bigger text needs a wider one, up to the screen.
    expect(askBox(260, 1.6, null, [MAC], MAC)).toMatchObject({ width: 896, x: 192 })
    expect(askBox(260, 1.6, null, [{ ...MAC, width: 700 }], { ...MAC, width: 700 })).toMatchObject({ width: 676, x: 12 })
  })

  it('stays where and as big as somebody made it, also on another screen, and comes back when that is gone', () => {
    const mine = { x: -900, y: 100, width: null, height: null }
    expect(askBox(260, 1, mine, [MAC, PORTRAIT], MAC)).toEqual({ x: -900, y: 100, width: 560, height: 260 })
    expect(askBox(260, 1, mine, [MAC], MAC)).toEqual({ x: 360, y: 145, width: 560, height: 260 })
    expect(askBox(260, 1, { ...mine, width: 700, height: 400 }, [MAC, PORTRAIT], MAC)).toEqual({ x: -900, y: 100, width: 700, height: 400 })
    // Low on the screen a longer answer grows upward, never past the foot of it.
    expect(askBox(500, 1, { x: 300, y: 700, width: null, height: null }, [MAC], MAC)).toEqual({ x: 300, y: 332, width: 560, height: 500 })
    // Dragged half off the side it stays there, as any window does.
    expect(askBox(260, 1, { x: 1100, y: 100, width: null, height: null }, [MAC], MAC)).toMatchObject({ x: 1100, y: 100 })
    expect(askBox(260, 1, { x: 1270, y: 100, width: null, height: null }, [MAC], MAC)).toMatchObject({ x: 360 })
  })

  it('knows what was done to it by hand from what it did itself', () => {
    const given = { x: 360, y: 145, width: 560, height: 260 }
    expect(movedTo(given, given, null)).toBeNull()
    expect(movedTo(given, { ...given, x: 361 }, null)).toBeNull()
    expect(movedTo(given, { ...given, x: 500 }, null)).toEqual({ x: 500, y: 145, width: null, height: null })
    // Made taller, it keeps that height; moved after that, too.
    const taller = movedTo(given, { ...given, height: 420 }, null)
    expect(taller).toEqual({ x: 360, y: 145, width: null, height: 420 })
    expect(movedTo({ ...given, height: 420 }, { ...given, height: 420, y: 60 }, taller)).toEqual({ x: 360, y: 60, width: null, height: 420 })
  })

  it('reads what was kept, and nothing that was broken', () => {
    expect(askPlace(JSON.parse('{"x":1,"y":2,"width":null,"height":300}'))).toEqual({ x: 1, y: 2, width: null, height: 300 })
    for (const bad of [null, 3, 'x', {}, { x: 1 }, { x: NaN, y: 1 }]) expect(askPlace(bad)).toBeNull()
  })
})
