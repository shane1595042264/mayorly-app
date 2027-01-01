import { Script } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { BACKGROUND, extensionFiles, MANIFEST, POPUP_HTML, POPUP_JS } from './extension'
import { handedOver } from '../shared/source'

// The extension's worker on a stand-in for Chrome: a page, a link or some words handed over to the app, what waits while
// the app is not running, and when that goes. The rest of the worker is held by src/shared/aiswitch.test.ts.

type Row = { id: string; at: number }
/** As much of IndexedDB as the worker uses, answering later as the real one does. It outlives a worker. */
function shelf(o: { broken?: boolean } = {}) {
  const rows = new Map<string, Row>()
  const soon = (f: () => void) => setTimeout(f, 0)
  const result = {
    createObjectStore: () => {},
    close: () => {},
    transaction: () => {
      const t: { oncomplete?: () => void; objectStore(): unknown } = {
        objectStore: () => ({
          put: (v: Row) => (rows.set(v.id, structuredClone(v)), { result: v.id }),
          delete: (id: string) => (rows.delete(id), { result: undefined }),
          getAll: () => ({ result: [...rows.values()].map((x) => structuredClone(x)) }),
        }),
      }
      soon(() => t.oncomplete?.())
      return t
    },
  }
  return {
    rows,
    open: () => {
      const r: Record<string, unknown> = { result, error: new Error('no room') }
      soon(() => (o.broken ? (r.onerror as () => void)() : ((r.onupgradeneeded as () => void)?.(), (r.onsuccess as () => void)())))
      return r
    },
  }
}
type Tab = { id: number; windowId?: number; title?: string; url?: string }
type App = 'up' | 'down' | 'old' | 'busy' | 'no'
const PAGE: Tab = { id: 4, windowId: 1, title: '(2) Ferns indoors', url: 'https://www.garden.example/ferns/' }

/** A browser with the extension in it. `app` is how Mayorly answers just now. */
function browser(o: { app?: App; tab?: Tab; selected?: string; links?: Record<string, string>; db?: ReturnType<typeof shelf>; opens?: boolean } = {}) {
  const at = { app: o.app ?? 'up' as App, tab: o.tab ?? PAGE }
  const got: Record<string, unknown>[] = []
  const requests: { door: string; body: Record<string, unknown> }[] = []
  const badges: string[] = []
  const menus: { id: string; title: string; contexts: string[] }[] = []
  const heard = { message: null as unknown as (m: unknown, s: unknown, r: (x: unknown) => void) => unknown, menu: null as unknown as (i: unknown, t: Tab) => void, installed: null as unknown as (d: { reason: string }) => void, turned: null as unknown as () => void }
  let boxes = 0
  const sandbox = {
    self: {} as { MAYORLY?: unknown },
    importScripts: () => { sandbox.self.MAYORLY = { port: 47731, token: 'tok' } },
    crypto, setTimeout, indexedDB: o.db ?? shelf(),
    fetch: async (url: string, init: { body?: string }) => {
      const door = new URL(url).pathname
      requests.push({ door, body: JSON.parse(init.body ?? '{}') as Record<string, unknown> })
      if (at.app === 'down') throw new Error('refused')
      const json = async () => (door === '/capture' ? (at.app === 'no' ? { error: 'Write what there is to do first.' } : { says: '' }) : door === '/hello' ? { off: false } : door === '/stream' ? { armed: false, every: 5000, mute: true } : { token: 'tok' })
      if (door !== '/capture') return { ok: true, status: 200, json }
      if (at.app === 'old') return { ok: false, status: 403, json: async () => { throw new Error('nothing') } }
      if (at.app === 'busy' || at.app === 'no') return { ok: false, status: at.app === 'no' ? 400 : 503, json }
      got.push(JSON.parse(init.body!) as Record<string, unknown>)
      return { ok: true, status: 200, json }
    },
    chrome: {
      runtime: { getManifest: () => ({ version: MANIFEST.version }), onInstalled: { addListener: (f: typeof heard.installed) => { heard.installed = f } }, onMessage: { addListener: (f: typeof heard.message) => { heard.message = f } } },
      tabs: { get: async () => at.tab, query: () => {}, onActivated: { addListener: (f: typeof heard.turned) => { heard.turned = f } } },
      scripting: { executeScript: async (x: { func?: { name: string }; args?: string[] }) => [{ result: x.args?.length ? o.links?.[x.args[0]] ?? '' : o.selected ?? '' }] },
      contextMenus: { removeAll: (f: () => void) => { menus.length = 0; f() }, create: (m: typeof menus[number]) => menus.push(m), onClicked: { addListener: (f: typeof heard.menu) => { heard.menu = f } } },
      action: { setBadgeText: (b: { text: string }) => badges.push(b.text), setBadgeBackgroundColor: () => {}, ...(o.opens === undefined ? {} : { openPopup: async () => { boxes++; if (!o.opens) throw new Error('no window') } }) },
    },
  }
  new Script(BACKGROUND).runInNewContext(sandbox)
  const ask = <T>(m: unknown) => new Promise<T>((ok) => expect(heard.message(m, {}, ok as (x: unknown) => void)).toBe(true))
  return { at, got, requests, badges, menus, heard, boxes: () => boxes, page: () => ask<{ page: Record<string, unknown> | null; waiting: number }>({ mayorly: 'page', tab: 4 }), add: (line: unknown) => ask<Record<string, unknown>>({ mayorly: 'add', line }), ping: () => ask({ mayorly: 'ping' }) }
}
const settled = () => new Promise((r) => setTimeout(r, 40))
const FERNS = { text: 'Ferns indoors', own: false, title: 'Ferns indoors', url: PAGE.url, quote: '' }

describe('the worker carrying stream sound', () => {
  it('keeps each frame separate and reports whether its tab is active', async () => {
    const b = browser()
    for (const [frameId, active] of [[0, true], [2, false]] as const) {
      const reply = await new Promise((ok) => {
        expect(b.heard.message({ mayorly: 'stream', kind: 'hello' }, { tab: { id: 4, active }, frameId }, ok)).toBe(true)
      })
      expect(reply).toEqual({ armed: false, every: 5000, mute: true })
      expect(b.requests.filter((r) => r.door === '/stream').at(-1)?.body).toMatchObject({ tab: `4:${frameId}`, active })
    }
  })
})

describe('a page added from the browser', () => {
  it('begins with what is selected on it, else with what it is called, else with its address', async () => {
    expect(await browser().page()).toEqual({ page: FERNS, waiting: 0 })
    expect(await browser({ selected: '  Water the  ferns ' }).page()).toMatchObject({ page: { text: 'Water the ferns', own: true, title: 'Ferns indoors', url: PAGE.url, quote: '' } })
    const long = (await browser({ selected: `Repot every second spring\n${'and water it well '.repeat(40)}` }).page()).page!
    expect(long).toMatchObject({ text: 'Repot every second spring', own: true })
    expect(long.quote).toMatch(/^Repot every second spring\nand water/)
    expect(((await browser({ selected: 'and water it well '.repeat(40) }).page()).page!.text as string)).toMatch(/^.{150,199}(?:and|water|it|well)…$/)
    expect(await browser({ tab: { id: 4, url: PAGE.url } }).page()).toMatchObject({ page: { text: 'garden.example/ferns' } })
    // A page Chrome tells nobody of: the box is there all the same, empty.
    expect(await browser({ tab: { id: 4 } }).page()).toMatchObject({ page: { text: '', url: '' } })
    expect(await browser({ tab: { id: 4, title: 'Extensions', url: 'chrome://extensions' } }).page()).toMatchObject({ page: { text: 'Extensions', url: '' } })
  })

  it('goes to the app as it was left, with a number of its own', async () => {
    const b = browser()
    expect(await b.add(FERNS)).toEqual({ ok: true, says: '' })
    expect(b.got).toEqual([{ ...FERNS, id: expect.stringMatching(/^[\w-]{36}$/) as string, at: expect.any(Number) as number }])
    expect(handedOver(b.got[0])).toEqual({ id: b.got[0].id, line: 'Ferns indoors', notes: PAGE.url, exact: true })
  })

  it('waits for an app that is not running, and goes once as soon as it answers', async () => {
    const db = shelf()
    const b = browser({ app: 'down', db })
    expect(await b.add(FERNS)).toEqual({ kept: 'off' })
    expect(await b.add({ ...FERNS, text: 'Buy a pot', own: true })).toEqual({ kept: 'off' })
    expect(b.badges.at(-1)).toBe('2')
    expect((await b.page()).waiting).toBe(2)
    // The browser is closed and opened again; the button says how many wait before anything is asked.
    const again = browser({ app: 'down', db })
    await vi.waitFor(() => expect(again.badges.at(-1)).toBe('2'), 5000)
    again.at.app = 'up'
    await again.ping()
    await again.ping()
    // As long as it takes: a slow computer is a moment longer at it.
    await vi.waitFor(() => expect([db.rows.size, again.badges.at(-1)]).toEqual([0, '']), 5000)
    await settled()
    expect(again.got.map((x) => x.text)).toEqual(['Ferns indoors', 'Buy a pot'])
  })

  it('waits for an app too old for it, or one that is still starting, and says which', async () => {
    const b = browser({ app: 'old' })
    expect(await b.add(FERNS)).toEqual({ kept: 'old' })
    b.at.app = 'busy'
    expect(await b.add(FERNS)).toEqual({ kept: 'busy' })
    b.at.app = 'up'
    expect(await b.add(FERNS)).toEqual({ ok: true, says: '' })
    // The two that waited went first.
    expect(b.got).toHaveLength(3)
    expect(new Set(b.got.map((x) => x.id)).size).toBe(3)
  })

  it('is let go of when the app will never take it, or it would ask for ever', async () => {
    const db = shelf()
    expect(await browser({ app: 'no', db }).add(FERNS)).toEqual({ error: 'Write what there is to do first.' })
    expect(db.rows.size).toBe(0)
  })

  it('is said not to be kept where the browser keeps nothing', async () => {
    const b = browser({ app: 'down', db: shelf({ broken: true }) })
    expect(await b.add(FERNS)).toEqual({ error: expect.stringMatching(/not running.*would not keep/) as string })
    b.at.app = 'up'
    expect(await b.add(FERNS)).toEqual({ ok: true, says: '' })
  })

  it('is in the menu of a right click, a link and words as well, also after Chrome itself was updated', () => {
    const b = browser()
    b.heard.installed({ reason: 'chrome_update' })
    expect(b.menus.map((m) => [m.id, m.title])).toEqual([['page', 'Add this page to Mayorly'], ['link', 'Add this link to Mayorly'], ['words', 'Add "%s" to Mayorly']])
  })

  it('picked from the menu, opens the box with it, once', async () => {
    const link = 'https://pots.example/clay'
    const b = browser({ opens: true, selected: 'something else', links: { [link]: ' Clay pots,\n all sizes ' } })
    b.heard.menu({ menuItemId: 'link', linkUrl: link, pageUrl: PAGE.url }, PAGE)
    await vi.waitFor(() => expect(b.boxes()).toBe(1), 5000)
    await settled()
    expect([b.boxes(), b.got.length]).toEqual([1, 0])
    expect((await b.page()).page).toEqual({ text: 'Clay pots, all sizes', own: false, title: '', url: link, quote: '' })
    // Opened again by itself it is about the page.
    expect((await b.page()).page).toMatchObject({ text: 'something else', url: PAGE.url })
    b.heard.menu({ menuItemId: 'page', pageUrl: PAGE.url }, PAGE)
    expect((await b.page()).page).toEqual(FERNS)
    b.heard.menu({ menuItemId: 'words', selectionText: 'Water the ferns', pageUrl: PAGE.url }, PAGE)
    expect((await b.page()).page).toMatchObject({ text: 'Water the ferns', own: true, title: 'Ferns indoors', url: PAGE.url })
  })

  it('is added as it is where no extension may open its box, and the button says so', async () => {
    for (const opens of [undefined, false]) {
      const b = browser({ opens })
      b.heard.menu({ menuItemId: 'words', selectionText: 'Water the ferns', pageUrl: PAGE.url }, PAGE)
      await vi.waitFor(() => expect(b.badges.at(-1)).toBe('+1'), 5000)
      expect(b.got).toMatchObject([{ text: 'Water the ferns', own: true, url: PAGE.url }])
    }
  })
})

describe('what it asks for', () => {
  it('is no site more and nothing Chrome warns of, so an update turns it off for nobody', () => {
    // contextMenus has no warning (developer.chrome.com, Permissions list); a new site, tabs or history has one.
    expect(MANIFEST.permissions).toEqual(['scripting', 'activeTab', 'contextMenus'])
    expect(MANIFEST.host_permissions).toHaveLength(13)
  })

  it('has a key of its own for the box, as Chrome takes one', () => {
    expect(MANIFEST.commands).toEqual({ _execute_action: { suggested_key: { default: 'Alt+Shift+M' } } })
  })

  it('and its box keep the house rules', () => {
    expect(() => new Script(POPUP_JS)).not.toThrow()
    for (const text of Object.values(extensionFiles('', ''))) expect(text).not.toMatch(/\u2014/)
    // Each thing the script looks for is on the page.
    for (const [, id] of POPUP_JS.matchAll(/getElementById\('([\w-]+)'\)/g)) expect(POPUP_HTML, id).toContain(`id="${id}"`)
  })
})
