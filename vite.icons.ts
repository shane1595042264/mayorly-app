import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

// Every Phosphor icon brings its drawing in six weights, and a page that shows one of them loads them all: a third of a
// megabyte packed, more than all the rest of Mayorly. So a build keeps the weights there are in Mayorly (light, regular,
// bold, fill), and of an icon that is only a ledger's glyph the one it is drawn in (lib/glyphs.tsx). Nothing looks other
// than before. vite.icons.test.ts holds it to what the code asks for; `npm run web` and the tests have all six.

export const WEIGHTS = ['light', 'regular', 'bold', 'fill']
/** The one weight of a glyph, as lib/glyphs.tsx draws it. */
export const GLYPH_WEIGHT = 'light'
const CATALOGUE = join('src', 'renderer', 'src', 'lib', 'glyphs.tsx')

/** The icons each file of `src` brings in by name. */
export function iconsOf(text: string): string[] {
  return [...text.matchAll(/import \{([^}]*)\} from '@phosphor-icons\/react'/g)]
    .flatMap((m) => m[1].split(',')).map((x) => x.trim()).filter((x) => x && !x.startsWith('type ')).map((x) => x.split(' as ')[0].trim())
}

/** The icons that are nothing but a glyph: no other file brings them in. */
export function onlyGlyphs(root = '.'): Set<string> {
  const files = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map((f) => join('src', f))
  const glyphs = new Set(iconsOf(readFileSync(join(root, CATALOGUE), 'utf8')))
  for (const f of files) if (f !== CATALOGUE) for (const x of iconsOf(readFileSync(join(root, f), 'utf8'))) glyphs.delete(x)
  return glyphs
}

interface Node { type: string; start: number; end: number; [k: string]: unknown }

/** One icon's file with the weights named and no others. As it was when it is not what it is known to be. */
export function thinned(code: string, keep: readonly string[], parse: (code: string) => unknown): string {
  let list: Node | null = null
  const look = (n: unknown): void => {
    if (list || !n || typeof n !== 'object') return
    if (Array.isArray(n)) return n.forEach(look)
    const x = n as Node
    if (x.type === 'NewExpression' && (x.callee as { name?: string }).name === 'Map') { list = (x.arguments as Node[])[0] ?? null; return }
    for (const [k, v] of Object.entries(x)) if (k !== 'parent') look(v)
  }
  look(parse(code))
  const weights = ((list as Node | null)?.elements as Node[] | undefined)?.map((e) => ({ e, name: (e.elements as { value?: string }[] | undefined)?.[0]?.value }))
  if (!weights?.length || weights.some((w) => !w.name)) return code
  const kept = weights.filter((w) => keep.includes(w.name!))
  if (kept.length !== keep.length) return code
  const { start, end } = list as unknown as Node
  return `${code.slice(0, start)}[${kept.map((w) => code.slice(w.e.start, w.e.end)).join(',')}]${code.slice(end)}`
}

export const icons = (): Plugin => {
  let glyphs = new Set<string>()
  return {
    name: 'mayorly-icons',
    apply: 'build',
    buildStart() { glyphs = onlyGlyphs() },
    transform(code, id) {
      const name = /@phosphor-icons\/react\/dist\/defs\/(\w+)\.es\.js/.exec(id)?.[1]
      return name ? { code: thinned(code, glyphs.has(name) ? [GLYPH_WEIGHT] : WEIGHTS, (c) => this.parse(c)), map: null } : null
    },
  }
}
