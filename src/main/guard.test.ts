import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  created: null as null | ((e: unknown, page: unknown) => void),
  ask: null as null | ((page: unknown, permission: string, done: (yes: boolean) => void) => void),
  check: null as null | ((page: unknown, permission: string) => boolean),
  said: [] as string[],
}))
vi.mock('electron', () => ({
  app: { on: (_what: string, fn: typeof h.created) => (h.created = fn) },
  session: { defaultSession: { setPermissionRequestHandler: (fn: typeof h.ask) => (h.ask = fn), setPermissionCheckHandler: (fn: typeof h.check) => (h.check = fn) } },
}))
vi.mock('./log', () => ({ log: { warn: (...a: string[]) => h.said.push(a.join(' ')) } }))
import { guardPages, mayGo } from './guard'

const pages = join(import.meta.dirname, 'an app', 'out', 'renderer')
const at = (...p: string[]) => pathToFileURL(join(pages, ...p)).href

describe('where a window of ours may go', () => {
  it('is the app\'s own files, with whatever they are asked with', () => {
    expect([at('index.html'), `${at('index.html')}?drawer=1#x`, at('mic.html')].map((u) => mayGo(u, pages, undefined))).toEqual([true, true, true])
  })
  it('is nowhere else', () => {
    for (const u of ['https://example.com/', 'http://localhost:5173/', 'mayorly://start?task=dishes', 'data:text/html,<p>x', 'javascript:alert(1)', 'about:blank', 'file:///etc/hosts', at('..', 'main', 'index.js'), at('..', 'renderer-of-others', 'index.html'), 'file://server/share/index.html', '', 'not an address']) expect(mayGo(u, pages, undefined), u).toBe(false)
  })
  it('is the server that has the pages while they are being written, and no other port', () => {
    expect([mayGo('http://localhost:5173/?answer', pages, 'http://localhost:5173'), mayGo('http://localhost:5174/', pages, 'http://localhost:5173')]).toEqual([true, false])
  })
})

describe('every page', () => {
  const page = () => {
    const on: Record<string, (e: unknown) => void> = {}
    let open: null | ((d: { url: string }) => { action: string }) = null
    return { on: (what: string, fn: (e: unknown) => void) => void (on[what] = fn), setWindowOpenHandler: (fn: typeof open) => void (open = fn), hears: on, opens: () => open!({ url: 'https://example.com' }) }
  }
  const go = (p: ReturnType<typeof page>, what: string, url: string, isMainFrame = true) => {
    const e = { url, isMainFrame, preventDefault: vi.fn() }
    p.hears[what](e)
    return e.preventDefault.mock.calls.length > 0
  }
  beforeEach(() => {
    h.said = []
    guardPages()
  })

  it('opens no window, stays where it is and takes no page of others in', () => {
    const p = page()
    h.created!({}, p)
    expect(p.opens()).toEqual({ action: 'deny' })
    expect([go(p, 'will-navigate', 'https://example.com/a?secret=1'), go(p, 'will-redirect', 'https://example.com/'), go(p, 'will-attach-webview', '')]).toEqual([true, true, true])
    expect(h.said.join('\n')).not.toMatch(/example|secret/)
  })
  it('may have the clipboard to write on, and nothing else that could be asked for', () => {
    const asked = (what: string) => {
      let is: boolean | null = null
      h.ask!({}, what, (yes) => (is = yes))
      return [is, h.check!({}, what)]
    }
    expect(asked('clipboard-sanitized-write')).toEqual([true, true])
    for (const what of ['media', 'display-capture', 'geolocation', 'notifications', 'clipboard-read', 'openExternal', 'fullscreen', 'usb', 'serial', 'hid']) expect(asked(what), what).toEqual([false, false])
  })
})
