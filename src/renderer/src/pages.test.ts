import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// What each window has to load before it shows anything, read off the imports in the source: whatever a file imports at
// its top comes with it, whatever it asks for with import() does not. One line at the top of the wrong file brought the
// whole deck, three megabytes of script, into the window that shows a line of text.

const HERE = import.meta.dirname
const CORE = join(HERE, '../../core')

function find(from: string, what: string): string | null {
  if (!/^(\.|@core\/)/.test(what)) return null
  const at = what.startsWith('@core/') ? join(CORE, what.slice(6)) : join(dirname(from), what)
  const file = [at, `${at}.ts`, `${at}.tsx`, join(at, 'index.ts')].find((f) => existsSync(f) && statSync(f).isFile())
  if (!file) throw new Error(`${relative(HERE, from)} imports ${what}, which is not there`)
  return file
}

/** Every file that comes with this one, by its path from here, with how long it is. Styles are one sheet for all. */
function comesWith(file: string): Map<string, number> {
  const seen = new Map<string, number>()
  const see = (at: string) => {
    const name = relative(HERE, at).replaceAll('\\', '/')
    if (seen.has(name) || at.endsWith('.css')) return
    const text = readFileSync(at, 'utf8')
    seen.set(name, text.length)
    if (at.endsWith('.json')) return
    for (const [, what] of text.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'"();]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)) {
      const next = find(at, what)
      if (next) see(next)
    }
  }
  see(join(HERE, file))
  return seen
}

const names = (file: string) => [...comesWith(file).keys()]
const size = (file: string) => [...comesWith(file).values()].reduce((n, x) => n + x, 0)

describe('what a window loads', () => {
  it('is nothing of any page before it knows which it is, nor what a browser needs in the place of the shell', () => {
    expect(names('main.tsx')).toEqual(expect.arrayContaining(['main.tsx', 'styles.ts']))
    expect(names('main.tsx').filter((f) => /^(App|bridge|deck|hud|plus|capture)/.test(f))).toEqual([])
    expect(names('bridge/index.ts').filter((f) => /web|demo/.test(f))).toEqual([])
  })

  it('is for a small window no part of the deck, the swap menu or the drawings of the ledgers', () => {
    for (const page of ['Caption', 'Effects', 'Drawer', 'SwitchLog', 'Chore', 'Immersive', 'Answer', 'Eyes']) {
      expect(names(`hud/${page}.tsx`).filter((f) => /^(App|deck|plus|capture|bridge\/web|lib\/glyphs)/.test(f)), page).toEqual([])
    }
    // The line of text over the tomato: the bridge and itself.
    expect(size('hud/Caption.tsx')).toBeLessThan(120_000)
  })

  it('leaves the long lists for whoever looks something up in them', () => {
    for (const file of ['main.tsx', 'App.tsx', 'deck/Deck.tsx', 'pages.tsx']) expect(names(file).filter((f) => f.endsWith('.json') && comesWith(file).get(f)! > 100_000), file).toEqual([])
  })

  it('is the parts of the HUD only as they are fetched', () => {
    expect(names('pages.tsx').filter((f) => /^(App|deck|hud|plus)/.test(f))).toEqual([])
  })
})

it('the HUD opens its big panels as parts', () => {
  expect(names('App.tsx').filter((f) => /^(deck\/(Deck|SettingsTab|CalendarTab|Welcome|Help)|plus\/PlusMenu|hud\/(Answer|Immersive))\./.test(f))).toEqual([])
})
