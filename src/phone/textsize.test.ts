import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const kept = new Map<string, string>()
const root = { style: { setProperty: vi.fn() } }

beforeEach(() => {
  kept.clear()
  root.style.setProperty.mockClear()
  vi.resetModules()
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
  vi.stubGlobal('document', { documentElement: root })
})

describe('the size of the words on this phone', () => {
  it('is 100 until somebody makes it bigger, and is remembered', async () => {
    const t = await import('./textsize')
    expect(t.textSize()).toBe(100)
    t.setTextSize(130)
    expect(root.style.setProperty).toHaveBeenLastCalledWith('--px', '1.3px')
    vi.resetModules()
    expect((await import('./textsize')).textScale()).toBe(1.3)
  })

  it('never goes under what iOS leaves alone, nor past what the screens have room for', async () => {
    const t = await import('./textsize')
    t.setTextSize(60)
    expect(t.textSize()).toBe(100)
    t.setTextSize(400)
    expect(t.textSize()).toBe(150)
  })

  it('takes something else in its place for nothing', async () => {
    kept.set('mayorly.text', 'huge')
    expect((await import('./textsize')).textSize()).toBe(100)
  })

  it('reaches every small text of phone.css', () => {
    const css = readFileSync(new URL('./phone.css', import.meta.url), 'utf8')
    // One that stops at a size (`min`) has a pixel in it on purpose.
    const plain = [...css.matchAll(/font(?:-size)?:(?! min\()[^;]*?\b(\d+)px/g)].map((m) => Number(m[1])).filter((n) => n < 26)
    expect(plain).toEqual([])
  })
})
