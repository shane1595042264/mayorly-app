import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { keepNow, keptFor, known, usual, withoutCover, type Insets } from './safearea'

// The parts of the safe area that need no page. That WebKit loses the insets, and that waiting for
// them and asking again brings them back, was measured in a web view on iOS 27.2 (MAYOR-68). What an iPhone Duo
// tells a page was read off one in the simulator, closed, open and turned (MAYOR-155).

const insets = (t: number, r: number, b: number, l = 0): Insets => ({ t, r, b, l })
const DUO = { closed: [466, insets(0, 84, 34)], open: [951, insets(0, 84, 34)], upright: [669, insets(82, 0, 34)] } as const

describe('the safe area', () => {
  it('takes viewport-fit out of the viewport tag and leaves the rest', () => {
    expect(withoutCover('width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no')).toBe('width=device-width, initial-scale=1, user-scalable=no')
    expect(withoutCover('viewport-fit = cover,width=device-width')).toBe('width=device-width')
    expect(withoutCover('width=device-width')).toBe('width=device-width')
  })

  it("has the app's own viewport tag ask for the whole screen, so there is something to put back", () => {
    const html = readFileSync('src/phone/index.html', 'utf8')
    const content = /<meta name="viewport" content="([^"]+)"/.exec(html)?.[1] ?? ''
    expect(content).toContain('viewport-fit=cover')
    expect(withoutCover(content)).not.toContain('viewport-fit')
  })

  it('reads no insets at all as never told, and a home button iPhone or one with all of it at a side as told', () => {
    expect(known(insets(0, 0, 0))).toBe(false)
    expect(known(insets(20, 0, 0))).toBe(true)
    expect(known(insets(0, 84, 0))).toBe(true)
  })

  it('keeps them for a page of this width and no other, each shape of a Duo its own', () => {
    let raw: string | null = null
    for (const [w, i] of Object.values(DUO)) raw = keepNow(raw, w, i)
    for (const [w, i] of Object.values(DUO)) expect(keptFor(raw, w)).toEqual(i)
    // Display Zoom turned off, or another phone.
    expect(keptFor(raw, 430)).toBeNull()
    // The newest first, and no more than a few.
    for (let w = 1; w < 20; w++) raw = keepNow(raw, w, insets(20, 0, 0))
    expect((JSON.parse(raw!) as { w: number }[]).map((x) => x.w)).toEqual([19, 18, 17, 16, 15, 14])
  })

  it('makes nothing of what it cannot read, an older one among it', () => {
    for (const bad of [null, '', 'null', '{', '[]', '[null]', '{"t":59,"b":34,"w":375,"h":812}', '[{"w":375,"t":59,"b":34}]', '[{"w":375,"t":"59","r":0,"b":34,"l":0}]', '[{"w":375,"t":0,"r":0,"b":0,"l":0}]', '[{"w":375,"t":-4,"r":0,"b":34,"l":0}]']) {
      expect(keptFor(bad, 375), String(bad)).toBeNull()
      expect(keptFor(keepNow(bad, 375, insets(59, 0, 34)), 375)).toEqual(insets(59, 0, 34))
    }
  })

  it('does not forget the home bar while the keyboard covers it, and does forget a strip that is gone', () => {
    expect(keptFor(keepNow(keepNow(null, 375, insets(59, 0, 34)), 375, insets(59, 0, 0)), 375)).toEqual(insets(59, 0, 34))
    expect(keptFor(keepNow(keepNow(null, 466, insets(82, 0, 34)), 466, insets(0, 84, 34)), 466)).toEqual(insets(0, 84, 34))
  })

  it('clears the camera on every tall iPhone, zoomed or not, when nothing is known', () => {
    for (const [w, h] of [[375, 812], [390, 844], [402, 874], [430, 932], [440, 956], [320, 693]]) expect(usual(w, h)).toEqual(insets(54, 0, 34))
    for (const [w, h] of [[375, 667], [414, 736], [320, 568]]) expect(usual(w, h)).toEqual(insets(20, 0, 0))
  })

  it('is what the styles use: the page’s own inset, or the kept one when that is larger', () => {
    const css = readFileSync('src/phone/phone.css', 'utf8')
    for (const side of ['top', 'right', 'bottom', 'left']) expect(css).toContain(`--safe-${side[0]}: max(env(safe-area-inset-${side}, 0px), var(--kept-${side[0]}, 0px));`)
    // Nothing goes around them.
    expect(css.match(/env\(safe-area/g)).toHaveLength(4)
  })
})
