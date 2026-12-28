import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const at = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8')
const names = (css: string) => Object.fromEntries([...css.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
const root = (css: string, head: string) => names(css.slice(css.indexOf(head), css.indexOf('\n}', css.indexOf(head))))
const dark = root(at('./phone.css'), ':root {')
const light = { ...dark, ...root(at('./light.css'), ":root[data-look='light'] {") }

const part = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const lum = (hex: string) => [1, 3, 5].map((i) => part(parseInt(hex.length === 4 ? hex[(i + 1) / 2].repeat(2) : hex.slice(i, i + 2), 16))).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0)
const contrast = (a: string, b: string) => ((x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05))(lum(a), lum(b))

describe('the phone page, dark and light', () => {
  it.each([['dark', dark], ['light', light]] as const)('has words that can be read on each of its grounds, %s', (_, c) => {
    for (const word of ['text', 'muted', 'meta', 'accent', 'danger', 'soft', 'late', 'wait', 'bday']) {
      for (const ground of ['ground', 'surface', 'raised', 'float']) expect(contrast(c[word], c[ground]), `--${word} on --${ground}`).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast(c.on, c.text)).toBeGreaterThanOrEqual(4.5)
  })

  it('names every colour that a light screen needs another of', () => {
    // A white or a near black written as a number is right on one of the two alone.
    const files = readdirSync(new URL('.', import.meta.url)).filter((f) => f.endsWith('.css') && f !== 'light.css')
    for (const f of files) {
      const css = at(`./${f}`).replace(/:root \{[\s\S]*?\n\}/, '').replace(/\/\*[\s\S]*?\*\//g, '')
      expect([...css.matchAll(/[^{};]*(?:rgb\(255 255 255|#fff(?:fff)?\b|#0e0d0c)[^;}]*/gi)].map((m) => m[0].trim()), f).toEqual([])
      expect(css, f).not.toMatch(/background: var\(--text\); color: #000/)
    }
  })
})
