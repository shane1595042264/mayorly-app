import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('__API_URL__', '')
const { browserName } = await import('./platform')

describe('a browser by its name', () => {
  it('is told as somebody would say it', () => {
    expect(browserName('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36')).toBe('Chrome on a Chromebook')
    expect(browserName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0')).toBe('Edge on Windows')
    expect(browserName('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36')).toBe('Chrome on Android')
    expect(browserName('Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0')).toBe('Firefox on Linux')
    expect(browserName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15')).toBe('Safari on a Mac')
  })
})

/** The service worker with nothing round it: what it hears, what it showed and where it went. */
function worker(pages: { visibilityState: string }[] = []) {
  const on: Record<string, (e: unknown) => void> = {}
  const shown: { title: string; actions?: unknown[] }[] = []
  const opened: string[] = []
  const said: unknown[] = []
  const windows = pages.map((p) => ({ ...p, focus: async () => {}, postMessage: (m: unknown) => said.push(m) }))
  const self = {
    location: new URL('https://mayorly.test/app/sw.js'), skipWaiting: async () => {},
    addEventListener: (what: string, fn: (e: unknown) => void) => { on[what] = fn },
    registration: { showNotification: async (title: string, o: object) => { shown.push({ title, ...o }) } },
    clients: { matchAll: async () => windows, claim: async () => {}, openWindow: async (u: string) => { opened.push(u) } },
  }
  const src = readFileSync('src/phone/sw.js', 'utf8').replace('__VERSION__', 'v').replace('__FILES__', '[]')
  const net = { up: true, calls: 0 }
  const stores = new Map<string, Map<string, unknown>>()
  const open = async (name: string) => {
    const m = stores.get(name) ?? stores.set(name, new Map()).get(name)!
    return { match: async (r: string | { url: string }) => m.get(typeof r === 'string' ? r : r.url), put: async (r: { url: string }, v: unknown) => void m.set(r.url, v), addAll: async () => {} }
  }
  const caches = { open, keys: async () => [...stores.keys()], delete: async (k: string) => stores.delete(k), match: async (r: { url: string }) => { for (const m of stores.values()) if (m.has(r.url)) return m.get(r.url) } }
  const answer = (body: string) => ({ ok: true, body, clone: () => answer(body) })
  runInNewContext(src, { self, URL, Request, Response, setTimeout, Promise, JSON, encodeURIComponent, caches, fetch: async () => { net.calls++; if (!net.up) throw new TypeError('no network'); return answer('from the network') } })
  const hear = async (what: string, e: object) => {
    let done: Promise<unknown> = Promise.resolve()
    on[what]({ ...e, waitUntil: (p: Promise<unknown>) => { done = p }, respondWith: (p: Promise<unknown>) => { done = p } })
    return done
  }
  return { hear, shown, opened, said, net, stores }
}
const push = (d: object) => ({ data: { json: () => d } })

describe('the service worker', () => {
  afterEach(() => vi.useRealTimers())

  it('shows what rings with no page open, and a block end only where nobody is looking', async () => {
    const closed = worker()
    await closed.hear('push', push({ title: 'Focus done', front: false }))
    expect(closed.shown).toMatchObject([{ title: 'Focus done' }])
    const looking = worker([{ visibilityState: 'visible' }])
    await looking.hear('push', push({ title: 'Focus done', front: false }))
    await looking.hear('push', push({ title: 'Call the bank', front: true, act: true }))
    expect(looking.shown).toHaveLength(1)
    expect(looking.shown[0]).toMatchObject({ title: 'Call the bank', actions: [{ action: 'done' }, { action: 'later' }] })
    const behind = worker([{ visibilityState: 'hidden' }])
    await behind.hear('push', push({ title: 'Focus done', front: false }))
    expect(behind.shown).toHaveLength(1)
  })

  it('gives a block end the first two of its own buttons', async () => {
    const w = worker()
    await w.hear('push', push({ title: 'Focus done', act: true, extra: { kind: 'end.rest.more.done', of: 'end.e1', when: 5 } }))
    await w.hear('push', push({ title: 'Rest over', act: true, extra: { kind: 'end.start', of: null, when: 5 } }))
    expect(w.shown[0]).toMatchObject({ actions: [{ action: 'rest', title: 'Start the rest' }, { action: 'more', title: '5 more minutes' }] })
    expect(w.shown[0]).not.toHaveProperty('requireInteraction')
    expect(w.shown[1].actions).toEqual([{ action: 'start', title: 'Start' }])
  })

  it('hands a button to the page there is, or opens one that hears it', async () => {
    const extra = { kind: 'remind', of: 'e1', when: 5 }
    const click = { action: 'done', notification: { close: () => {}, data: { extra } } }
    const open = worker([{ visibilityState: 'hidden' }])
    await open.hear('notificationclick', click)
    expect(open.said).toEqual([{ ring: 'done', extra }])
    const none = worker()
    await none.hear('notificationclick', click)
    expect(JSON.parse(new URL(none.opened[0], 'https://mayorly.test/app/').searchParams.get('ring')!)).toEqual({ ring: 'done', extra })
  })

  it('opens with no network from what it kept, and never keeps the account', async () => {
    const w = worker()
    const page = { request: { method: 'GET', mode: 'navigate', url: 'https://mayorly.test/app/' } }
    w.stores.set('mayorly-v', new Map([['https://mayorly.test/app/', { ok: true, body: 'the page kept' }]]))
    expect(await w.hear('fetch', page)).toMatchObject({ body: 'from the network' })
    w.net.up = false
    expect(await w.hear('fetch', page)).toMatchObject({ body: 'the page kept' })
    w.net.up = true
    const part = { request: { method: 'GET', mode: 'cors', url: 'https://mayorly.test/app/assets/a-1.js' } }
    await w.hear('fetch', part)
    w.net.up = false
    expect(await w.hear('fetch', part)).toMatchObject({ body: 'from the network' })
    for (const url of ['https://mayorly.test/sync/state', 'https://mayorly.test/app/signin', 'https://mayorly.test/app/claim']) expect(await w.hear('fetch', { request: { method: 'GET', mode: 'cors', url } })).toBeUndefined()
  })
})
