import { describe, expect, it } from 'vitest'
import { ASK, askBox, askPlace, askSide, movedTo, sideBox, sidedTo } from './askbox'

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

describe('the panel down the side', () => {
  it('stands on the side the tomato is not on, as tall as the screen', () => {
    expect(sideBox(1, null, [MAC], MAC, 'left')).toEqual({ x: 0, y: 33, width: 430, height: 799 })
    expect(sideBox(1, null, [MAC], MAC, 'right')).toEqual({ x: 850, y: 33, width: 430, height: 799 })
    // Bigger text needs a wider one, and most of the screen stays free.
    expect(sideBox(1.6, null, [PORTRAIT], PORTRAIT, 'left').width).toBe(648)
  })
  it('goes to the nearer side when it is let go of, and keeps the width it was dragged to', () => {
    const at = sideBox(1, null, [MAC, PORTRAIT], MAC, 'left')
    expect(sidedTo(at, at, null, [MAC, PORTRAIT], MAC)).toBeNull()
    const right = sidedTo(at, { ...at, x: 700, y: 90 }, null, [MAC, PORTRAIT], MAC)!
    expect(sideBox(1, right, [MAC, PORTRAIT], MAC, 'left')).toMatchObject({ x: 850, y: 33 })
    const there = sidedTo(at, { ...at, x: -900, y: 200 }, null, [MAC, PORTRAIT], MAC)!
    expect(sideBox(1, there, [MAC, PORTRAIT], MAC, 'left')).toEqual({ x: -1080, y: -200, width: 430, height: 1880 })
    // That screen gone, it is back beside the tomato's.
    expect(sideBox(1, there, [MAC], MAC, 'left')).toMatchObject({ x: 0, y: 33 })
    const wide = sidedTo(at, { ...at, width: 560 }, null, [MAC, PORTRAIT], MAC)!
    expect(sideBox(1, wide, [MAC, PORTRAIT], MAC, 'right')).toEqual({ x: 0, y: 33, width: 560, height: 799 })
    // Only pulled shorter: it is as tall as the screen again, where it was.
    expect(sideBox(1, sidedTo(at, { ...at, height: 300 }, null, [MAC], MAC), [MAC], MAC, 'right')).toEqual(at)
    expect(askSide(JSON.parse(JSON.stringify({ side: wide })))).toEqual(wide)
    expect([askSide(null), askSide({ x: 1, y: 2 }), askSide({ side: { side: 'top', x: 1, y: 2 } })]).toEqual([null, null, null])
  })
})
