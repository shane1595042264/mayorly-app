import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Every word on the desktop can be read: none under 12 px, and none so grey that it takes good eyes. The panels are glass
// over whatever is behind Mayorly, so the ground that counts is the lightest one there is, the glass with white behind it.

const DIR = join(import.meta.dirname)
const css = Object.fromEntries(readdirSync(DIR).filter((f) => f.endsWith('.css')).map((f) => [f, readFileSync(join(DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]))

type Rgb = [number, number, number]
const token = (name: string): [Rgb, number] => {
  const v = new RegExp(`--${name}:\\s*([^;]+);`).exec(css['base.css'])![1].trim()
  const hex = /^#([0-9a-f]{6})$/i.exec(v)
  if (hex) return [[0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as Rgb, 1]
  const [r, g, b, a] = v.match(/[\d.]+/g)!.map(Number)
  return [[r, g, b], a ?? 1]
}
const over = ([c, a]: [Rgb, number], ground: Rgb): Rgb => c.map((x, i) => x * a + ground[i] * (1 - a)) as Rgb
const light = (c: Rgb) => c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0)
/** How far apart two colours are, as WCAG counts it; small words need 4.5. */
const contrast = (a: Rgb, b: Rgb) => ((x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05))(light(a), light(b))

/** Each rule: what it is for and what it says. */
const rules = Object.entries(css).filter(([f]) => f !== 'bench.css').flatMap(([file, text]) => [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ at: `${file}: ${m[1].trim().replace(/\s+/g, ' ')}`, says: m[2] })))
// The calendar's rules are gone over with the calendar.
  .filter((r) => !/\.cal-/.test(r.at))

describe('words on the desktop', () => {
  it('are told from the glass they stand on, a white window behind it included', () => {
    const grounds: Rgb[] = [token('void')[0], over(token('glass'), [255, 255, 255])]
    for (const name of ['ink', 'ink-2', 'ink-3', 'accent', 'leisure']) for (const ground of grounds) {
      expect(contrast(over(token(name), ground), ground), `--${name}`).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('are never written in a grey below the last one that can be read', () => {
    const least = token('ink-3')[1]
    const faint = rules.filter(({ says }) => /(?:^|[;\s])color:\s*var\(--ink-4\)/.test(says) || [...says.matchAll(/(?:^|[;\s])color:\s*rgb\(237 240 241 \/ ([\d.]+)\)/g)].some((m) => Number(m[1]) < least))
    // A box for a mark, not a word.
    expect(faint.map((r) => r.at).filter((at) => !/:disabled/.test(at))).toEqual([])
  })
  it('are 12 px at the least', () => {
    const small = rules.flatMap(({ at, says }) => [...says.replace(/var\([^()]*\)/g, '').matchAll(/(?:^|[;\s])font(?:-size)?:[^;]*?(?<![\d.])([\d.]+)px/g)].filter((m) => Number(m[1]) < 12).map((m) => `${at} ${m[1]}px`))
    expect(small).toEqual([])
  })
})
