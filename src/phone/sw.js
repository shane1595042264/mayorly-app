// Mayorly in a browser: its service worker, for opening with no network and for what rings with no page open. The build
// puts in what this version is and the files it is made of (vite.phone.config.ts).
const VERSION = '__VERSION__'
const FILES = __FILES__
const CACHE = `mayorly-${VERSION}`
const HOME = new URL('./', self.location).href

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(CACHE)
  await cache.addAll(FILES.map((f) => new Request(new URL(f, HOME), { cache: 'reload' })))
  await self.skipWaiting()
})()))

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // The version before stays, for a page still open on it that has yet to load a part of itself.
  const old = (await caches.keys()).filter((k) => k.startsWith('mayorly-') && k !== CACHE)
  await Promise.all(old.slice(0, -1).map((k) => caches.delete(k)))
  await self.clients.claim()
})()))

self.addEventListener('fetch', (e) => {
  const { request } = e
  const url = new URL(request.url)
  // The account, the sign-in and whatever else the server answers are never kept.
  if (request.method !== 'GET' || !url.href.startsWith(HOME) || /\/(signin|claim)$/.test(url.pathname)) return
  if (request.mode === 'navigate') return e.respondWith(home(request))
  if (url.pathname.includes('/assets/')) return e.respondWith(kept(request))
  e.respondWith(fetch(request).catch(async () => (await caches.match(request)) ?? Response.error()))
})

/** The newest page there is, and with no network, or none that answers in four seconds, the one kept. */
async function home(request) {
  const cache = await caches.open(CACHE)
  const kept = await cache.match(HOME)
  const fresh = fetch(request)
  if (!kept) return fresh
  fresh.catch(() => {})
  const late = new Promise((r) => setTimeout(() => r(null), 4000))
  const got = await Promise.race([fresh.catch(() => null), late])
  return got && got.ok ? got : kept
}

/** What is named by its content never changes. */
async function kept(request) {
  const had = await caches.match(request)
  if (had) return had
  const res = await fetch(request)
  if (res.ok) (await caches.open(CACHE)).put(request, res.clone())
  return res
}

// A block's end has its buttons in its kind (alarms.ts); a browser shows two of them. Their words are ended.ts's.
const ENDS = { rest: 'Start the rest', start: 'Start', more: '5 more minutes', done: 'Done with it', chore: 'Another chore' }
const ended = (d) => (d.extra?.kind.startsWith('end.') ? d.extra.kind.split('.').slice(1).filter((a) => ENDS[a]).map((action) => ({ action, title: ENDS[action] })) : null)

const show = (d) => self.registration.showNotification(d.title, {
  body: d.body, tag: d.tag, timestamp: d.at, icon: './icon-192.png', badge: './icon-192.png', data: d,
  // A reminder stays until it is dealt with; where a system shows no buttons, a tap opens the task.
  ...(!d.act ? {} : ended(d) ? { actions: ended(d).slice(0, 2) } : { requireInteraction: true, actions: [{ action: 'done', title: 'Done' }, { action: 'later', title: 'In 10 minutes' }] }),
})

self.addEventListener('push', (e) => e.waitUntil((async () => {
  const d = e.data?.json()
  if (!d) return
  // In front, a block's end is heard and seen on the page.
  if (!d.front && (await self.clients.matchAll({ type: 'window' })).some((c) => c.visibilityState === 'visible')) return
  await show(d)
})()))

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const did = { ring: e.action || 'open', extra: e.notification.data?.extra ?? null }
  e.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: 'window' })
    if (page) {
      page.postMessage(did)
      if (did.ring === 'open') await page.focus().catch(() => {})
    } else await self.clients.openWindow(`./?ring=${encodeURIComponent(JSON.stringify(did))}`)
  })())
})
