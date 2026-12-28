import { beforeEach, describe, expect, it, vi } from 'vitest'

// The page with just enough of one to hold a sheet over it: what can be focused, and what is out of reach.

class El {
  inert = false
  dataset: Record<string, string> = {}
  tabIndex = 0
  constructor(readonly name: string, readonly inside: El[] = [], readonly up: El | null = null) {}
  addEventListener() {}
  hasAttribute() { return false }
  get isConnected() { return true }
  /** The nearest thing on the page itself: a sheet's own layer. */
  closest(what: string): El | null { return what === '[inert]' ? (this.inert ? this : this.up?.closest(what) ?? null) : what.startsWith('body') ? (this.up ? this.up.closest(what) : this) : this }
  contains(x: unknown): boolean { return x === this || this.inside.some((y) => y.contains(x)) }
  /** Nothing under an inert part takes the focus, as in a browser. */
  focus() { for (let x: El | null = this; x; x = x.up) if (x.inert) return; doc.activeElement = this }
  blur() { doc.activeElement = body }
}
const body = new El('body')
const stage = new El('stage')
const row = new El('row', [], stage)
stage.inside.push(row)
const bar = new El('tabbar')
const doc = { activeElement: body as El, body, addEventListener: () => {}, querySelectorAll: () => [stage, bar] }

vi.stubGlobal('document', doc)
vi.stubGlobal('HTMLElement', El)
class Field extends El {}
vi.stubGlobal('HTMLInputElement', Field)
for (const x of ['HTMLTextAreaElement', 'HTMLSelectElement']) vi.stubGlobal(x, class {})
const { comeUp } = await import('./focus')
const { anySheet, onNoSheets } = await import('./sheets')

/** A sheet: a layer of its own on the page, its panel in it, its title in that. */
function sheet(name: string) {
  const layer = new El(name)
  const panel = new El(`${name} panel`, [], layer)
  const title = new El(`${name} title`, [], panel)
  layer.inside.push(panel)
  panel.inside.push(title)
  return { layer, title, up: () => comeUp(panel as never, title as never) }
}
const reached = () => ({ page: !stage.inert, bar: !bar.inert })

beforeEach(() => { doc.activeElement = body })

describe('what lies under a sheet', () => {
  it('is out of reach while one is up, and there again once it goes, with the focus back on what opened it', () => {
    row.focus()
    const a = sheet('a')
    const up = a.up()
    expect([doc.activeElement.name, reached(), a.layer.inert]).toEqual(['a title', { page: false, bar: false }, false])
    row.focus()
    expect(doc.activeElement.name).toBe('a title')
    up.gone()
    expect([doc.activeElement.name, reached(), anySheet()]).toEqual(['row', { page: true, bar: true }, false])
  })

  it('takes the cursor out of a box it covers, and leaves it in one that is on its way into the sheet', () => {
    new Field('search', [], stage).focus()
    const b = sheet('b')
    const up = b.up()
    expect(doc.activeElement.name).toBe('b title')
    up.gone()
    const proxy = new Field('stand-in')
    proxy.focus()
    const c = sheet('c').up()
    expect(doc.activeElement).toBe(proxy)
    c.gone()
  })

  it('counts the sheet under another as well, which is what has the focus when that one goes', () => {
    row.focus()
    const [a, b] = [sheet('a'), sheet('b')]
    const [first, second] = [a.up(), b.up()]
    expect([a.layer.inert, b.layer.inert, reached().page, doc.activeElement.name]).toEqual([true, false, false, 'b title'])
    second.gone()
    expect([a.layer.inert, reached().page, doc.activeElement.name]).toEqual([false, false, 'a title'])
    first.gone()
    expect([reached(), doc.activeElement.name]).toEqual([{ page: true, bar: true }, 'row'])
  })

  it('leaves nothing behind whichever goes first, both at once, or one told twice', () => {
    const none = vi.fn()
    const off = onNoSheets(none)
    const [a, b] = [sheet('a').up(), sheet('b').up()]
    a.gone()
    expect(reached().page).toBe(false)
    a.gone()
    b.gone()
    b.gone()
    expect([reached(), none.mock.calls.length]).toEqual([{ page: true, bar: true }, 1])
    // One gives way to the next in the same moment: the page stays out of reach, and what opened the first is what comes back.
    row.focus()
    const c = sheet('c').up()
    c.gone()
    const d = sheet('d').up()
    expect([reached().page, doc.activeElement.name]).toEqual([false, 'd title'])
    d.gone()
    expect([reached().page, doc.activeElement.name]).toEqual([true, 'row'])
    off()
  })
})
