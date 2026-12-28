import { brotliCompressSync, gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { PAGE, SCRIPT, STYLE } from './page.js'

describe('the page behind a shared list', () => {
  it('is under 40 kB as it is, and a third of that on the line', () => {
    expect(Buffer.byteLength(PAGE)).toBeLessThan(40_000)
    expect(gzipSync(PAGE).length).toBeLessThan(13_000)
    expect(brotliCompressSync(PAGE).length).toBeLessThan(12_000)
  })
  it('has a script the engine reads, in one piece with the page', () => {
    // Read, not run: a page is what it runs on.
    expect(() => new Function(SCRIPT)).not.toThrow()
    expect(PAGE.split('</script>')).toHaveLength(2)
    expect(PAGE).toContain(`<script>${SCRIPT}</script>`)
    expect(PAGE).toContain(`<style>${STYLE}</style>`)
  })
  it('puts words in as text and never as markup, and asks nobody but this server', () => {
    for (const way of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'DOMParser', 'srcdoc', 'setTimeout(\'']) expect(SCRIPT).not.toContain(way)
    expect((PAGE.match(/https?:\/\/[^\s'"<]+/g) ?? [])).toEqual(['http://www.w3.org/2000/svg'])
    expect(PAGE).not.toMatch(/\son[a-z]+=|style="|<link|<img|<iframe/)
  })
  it('finds everything it looks for by its id', () => {
    const there = new Set([...PAGE.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))
    for (const [, id] of SCRIPT.matchAll(/\$\('([a-z]+)'\)/g)) expect(there.has(id), id).toBe(true)
  })
  it('has every word at 4.5 to 1 on what it stands on, by night and by day', () => {
    const light = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((n, x, i) => n + x * [0.2126, 0.7152, 0.0722][i], 0)
    const ratio = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
    const night = Object.fromEntries([...STYLE.slice(0, STYLE.indexOf('@media')).matchAll(/--([a-z-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]))
    const day = { ...night, ...Object.fromEntries([...STYLE.slice(STYLE.indexOf('@media'), STYLE.indexOf('* {')).matchAll(/--([a-z-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]])) }
    for (const c of [night, day] as Record<string, string>[]) {
      for (const [ink, ground] of [['text', 'surface'], ['text', 'raised'], ['muted', 'ground'], ['muted', 'surface'], ['meta', 'ground'], ['meta', 'surface'], ['meta', 'raised'], ['late', 'surface'], ['on-button', 'button']]) expect(ratio(c[ink], c[ground]), `${ink} on ${ground}`).toBeGreaterThan(4.5)
    }
  })
  it('has no em dash in its words', () => {
    expect(PAGE).not.toMatch(/[\u2013\u2014]/)
  })
})
