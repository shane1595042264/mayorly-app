import { existsSync, readFileSync } from 'node:fs'
// With one kind of slash everywhere, on Windows too.
import { dirname, join } from 'node:path/posix'
import { expect, it } from 'vitest'

// What the page loads before it shows anything, on a phone off the disk and in a browser over the network. The heavy parts
// that opening does not need come when they are asked for, by import(); one `import` at the top of any file on the way brings
// all of it back into the first script. This walks from main.tsx and says who.

const at = (from: string, spec: string): string | null => {
  const base = spec.startsWith('@core') ? join('src/core', spec.slice(5) || 'index') : spec.startsWith('.') ? join(dirname(from), spec) : null
  return base && ([base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`].find((f) => /\.tsx?$/.test(f) && existsSync(f)) ?? null)
}
/** What a file brings in as it is loaded: no types, and nothing behind import(). */
const brings = (file: string): string[] =>
  [...readFileSync(file, 'utf8').matchAll(/^(?:import|export)\s+(?!type\b)(?:([^'"]*?)\s+from\s+)?['"]([^'"]+)['"]/gm)]
    .filter(([, what]) => !what || !/^\{[^}]*\}$/.test(what.trim()) || what.replace(/[{}]/g, '').split(',').some((x) => x.trim() && !x.trim().startsWith('type ')))
    .flatMap(([, , spec]) => at(file, spec) ?? [])

/** Every file the page begins with, and by way of whom. */
function first(start = 'src/phone/main.tsx'): Map<string, string[]> {
  const by = new Map<string, string[]>([[start, []]])
  for (const [file, way] of by) for (const x of brings(file)) if (!by.has(x)) by.set(x, [...way, file])
  return by
}

it('opens without what it does not need for that', () => {
  const files = first()
  // It walks at all.
  expect(files.size).toBeGreaterThan(150)
  expect([...files.keys()]).toContain('src/core/reducer.ts')
  for (const heavy of ['src/shared/voice.ts', 'src/shared/more.ts', 'src/shared/edits.ts', 'src/shared/siri.ts', 'src/shared/tell.ts', 'src/phone/siri.ts', 'src/shared/ask.ts',
    'src/phone/keylayer.ts', 'src/phone/ui/Keys.tsx', 'src/phone/ui/KeySettings.tsx',
    'src/renderer/src/lib/lettersFor.ts', 'src/renderer/src/lib/count.ts', 'src/renderer/src/lib/keymap.ts', 'src/renderer/src/lib/commands.ts']) {
    expect(files.has(heavy) ? [...files.get(heavy)!, heavy].join('\n  ') : 'later', heavy).toBe('later')
  }
})

it('shares the counters and letters without importing the desktop commands', () => {
  const files = first('src/phone/keylayer.ts')
  for (const shared of ['count', 'lettersFor']) expect(files.has(`src/renderer/src/lib/${shared}.ts`)).toBe(true)
  expect([...files.keys()].filter((f) => /\/(keymap|commands)\.tsx?$/.test(f))).toEqual([])
})
