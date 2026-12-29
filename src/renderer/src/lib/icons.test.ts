import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseAst } from 'vite'
import { expect, it } from 'vitest'
import { iconsOf, onlyGlyphs, thinned, WEIGHTS } from '../../../../vite.icons'

// A build keeps the weights of the icons that Mayorly draws and leaves the others out (vite.icons.ts), so what is drawn has
// to be among them: an icon asked for in one that is not there would be an empty box.

const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx$/.test(f) && !/\.test\.tsx$/.test(f)).map((f) => join('src', f))
const text = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]))
const def = (name: string) => readFileSync(`node_modules/@phosphor-icons/react/dist/defs/${name}.es.js`, 'utf8')
const weightsIn = (code: string) => [...code.matchAll(/^ {4}"(thin|light|regular|bold|fill|duotone)",$|\[\s*"(thin|light|regular|bold|fill|duotone)",/gm)].map((m) => m[1] ?? m[2])

it('asks for no weight that a build leaves out', () => {
  for (const [f, t] of text) {
    const asked = [...t.matchAll(/weight=(?:"(\w+)"|\{([^}]*)\})/g)].flatMap((m) => (m[1] ? [m[1]] : [...m[2].matchAll(/'(\w+)'/g)].map((x) => x[1])))
    for (const w of asked) if (!['done', 'doing', 'late', 'today'].includes(w)) expect(WEIGHTS, `${f} asks for ${w}`).toContain(w)
    expect(t, f).not.toMatch(/weight[=:]\s*\{?["'](?:thin|duotone)/)
  }
})

it('takes nothing from an icon but the weights nobody draws', () => {
  const used = new Set([...text.values()].flatMap(iconsOf).filter((x) => x !== 'IconContext'))
  const glyphs = onlyGlyphs()
  expect(used.size).toBeGreaterThan(200)
  expect(glyphs.size).toBeGreaterThan(80)
  // One that is a button somewhere keeps them all, whatever ledger wears it too.
  expect([glyphs.has('Carrot'), glyphs.has('Tray'), glyphs.has('Crown')]).toEqual([true, false, false])
  const parse = (code: string) => parseAst(code)
  let before = 0, after = 0
  for (const name of used) {
    const whole = def(name)
    const code = thinned(whole, glyphs.has(name) ? ['light'] : WEIGHTS, parse)
    expect(weightsIn(whole).length, name).toBe(6)
    expect(weightsIn(code).sort(), name).toEqual(glyphs.has(name) ? ['light'] : [...WEIGHTS].sort())
    expect(() => parseAst(code), name).not.toThrow()
    before += whole.length
    after += code.length
  }
  expect(after / before).toBeLessThan(0.5)
})

it('leaves a file alone that is not what it is known to be', () => {
  for (const odd of ['export const a = 1', 'const a = new Map()\nexport { a as default }', 'const a = new Map([["light", 1]])\nexport { a as default }']) expect(thinned(odd, WEIGHTS, (c) => parseAst(c))).toBe(odd)
})
