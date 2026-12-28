import { readdirSync, readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const kept = new Map<string, string>()
const root = { style: { setProperty: vi.fn() }, dataset: {} as { text?: string } }
/** What stands in for the page's own line of text: as big as the device writes it. */
const device = { px: 17, ua: 'iPhone', heard: () => {}, resized: () => {}, font: '' }

beforeEach(() => {
  kept.clear()
  root.style.setProperty.mockClear()
  Object.assign(device, { px: 17, ua: 'iPhone', heard: () => {}, resized: () => {}, font: '' })
  vi.resetModules()
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) })
  vi.stubGlobal('navigator', { get userAgent() { return device.ua }, maxTouchPoints: 0 })
  vi.stubGlobal('CSS', { supports: () => true })
  vi.stubGlobal('document', {
    documentElement: root,
    visibilityState: 'visible',
    body: { append: () => {} },
    createElement: () => ({ setAttribute: () => {}, style: { set cssText(v: string) { device.font = v } } }),
    addEventListener: (_: string, fn: () => void) => { device.heard = fn },
  })
  vi.stubGlobal('getComputedStyle', () => ({ fontSize: `${device.px}px` }))
  vi.stubGlobal('ResizeObserver', class { constructor(fn: () => void) { device.resized = fn } observe() {} })
})

describe('the size of the words on this phone', () => {
  it('goes with the iPhone’s own, asked again as Mayorly comes to the front', async () => {
    const t = await import('./textsize')
    t.applyTextSize()
    expect([t.textSize(), device.font]).toEqual([100, expect.stringContaining('-apple-system-body')])
    // Each step of iOS's slider, with the larger ones of Accessibility behind it.
    for (const [px, size] of [[14, 100], [19, 110], [21, 120], [23, 140], [28, 160], [33, 190], [40, 200], [53, 200]]) {
      device.px = px
      device.heard()
      expect(t.textSize()).toBe(size)
      expect(root.style.setProperty).toHaveBeenLastCalledWith('--px', `${size / 100}px`)
      expect(root.dataset.text).toBe(size >= 140 ? 'big' : '')
    }
    device.px = 17
    device.resized()
    expect(t.textSize()).toBe(100)
  })

  it('goes with a browser’s own', async () => {
    Object.assign(device, { ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140', px: 24 })
    const t = await import('./textsize')
    t.applyTextSize()
    expect([t.textSize(), device.font]).toEqual([150, expect.stringContaining('font-size:medium')])
  })

  it('is what somebody sets here, whatever the iPhone has, until they go back to that', async () => {
    const t = await import('./textsize')
    t.applyTextSize()
    t.setTextSize(130)
    device.px = 28
    device.heard()
    expect([t.textSize(), t.ownTextSize()]).toEqual([130, 130])
    expect(root.style.setProperty).toHaveBeenLastCalledWith('--px', '1.3px')
    vi.resetModules()
    expect((await import('./textsize')).textScale()).toBe(1.3)
    t.setTextSize(null)
    expect([t.textSize(), t.ownTextSize(), kept.size]).toEqual([160, null, 0])
  })

  it('never goes under what iOS leaves alone, nor past what the screens have room for', async () => {
    const t = await import('./textsize')
    t.setTextSize(60)
    expect(t.textSize()).toBe(100)
    t.setTextSize(400)
    expect(t.textSize()).toBe(200)
  })

  it('takes something else in its place for nothing', async () => {
    kept.set('mayorly.text', 'huge')
    expect((await import('./textsize')).textSize()).toBe(100)
  })

  it.each(readdirSync(new URL('.', import.meta.url)).filter((f) => f.endsWith('.css')))('reaches every small text of %s', (file) => {
    const css = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8')
    // One that stops at a size, or begins at one (`min`, `max`), has a pixel in it on purpose.
    const plain = [...css.matchAll(/font(?:-size)?:(?! (?:min|max)\()[^;]*?\b(\d+)px/g)].map((m) => Number(m[1])).filter((n) => n < 26)
    expect(plain).toEqual([])
  })
})
