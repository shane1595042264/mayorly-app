import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { keptFor, known, toKeep, usual, withoutCover } from './safearea'

// The parts of the safe area that need no page. That WebKit loses the insets, and that waiting for
// them and asking again brings them back, was measured in a web view on iOS 27.2 (MAYOR-68).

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

  it('reads no insets at all as never told, and a home button iPhone as told', () => {
    expect(known({ t: 0, b: 0 })).toBe(false)
    expect(known({ t: 20, b: 0 })).toBe(true)
  })

  it('keeps this screen’s insets and nobody else’s', () => {
    const raw = JSON.stringify({ t: 59, b: 34, w: 375, h: 812 })
    expect(keptFor(raw, 375, 812)).toEqual({ t: 59, b: 34 })
    // Display Zoom turned off: another screen, so other insets.
    expect(keptFor(raw, 430, 932)).toBeNull()
    for (const bad of [null, '', 'null', '{', '[]', '{"t":"59","b":34,"w":375,"h":812}', '{"t":0,"b":0,"w":375,"h":812}', '{"t":-4,"b":34,"w":375,"h":812}']) expect(keptFor(bad, 375, 812)).toBeNull()
  })

  it('does not forget the home bar while the keyboard covers it', () => {
    expect(toKeep({ t: 59, b: 34 }, { t: 59, b: 0 })).toEqual({ t: 59, b: 34 })
    expect(toKeep(null, { t: 20, b: 0 })).toEqual({ t: 20, b: 0 })
  })

  it('clears the camera on every tall iPhone, zoomed or not, when nothing is known', () => {
    for (const [w, h] of [[375, 812], [390, 844], [402, 874], [430, 932], [440, 956], [320, 693]]) expect(usual(w, h)).toEqual({ t: 54, b: 34 })
    for (const [w, h] of [[375, 667], [414, 736], [320, 568]]) expect(usual(w, h)).toEqual({ t: 20, b: 0 })
  })

  it('is what the styles use: the page’s own inset, or the kept one when that is larger', () => {
    const css = readFileSync('src/phone/phone.css', 'utf8')
    expect(css).toContain('--safe-t: max(env(safe-area-inset-top, 0px), var(--kept-t, 0px));')
    expect(css).toContain('--safe-b: max(env(safe-area-inset-bottom, 0px), var(--kept-b, 0px));')
    // Nothing goes around them.
    expect(css.match(/env\(safe-area/g)).toHaveLength(2)
  })
})
