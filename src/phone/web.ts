import { useSyncExternalStore } from 'react'
import { accountCopy } from '@core/index'
import { keepDraft } from '../renderer/src/lib/useDraft'
import { onAhead, type Who } from './ahead'
import type { Alarm } from './alarms'
import { claimSignIn, onSessionToken } from './account'
import type { PhoneEngine } from './engine'
import { API_URL, web } from './platform'
import { showToast } from './toast'

// Mayorly in a browser (server/src/webapp.ts serves it at /app/): what an iPhone's system does for the app there, this
// does here. One tab at a time has the save; it opens with no network (sw.js); it signs in with Google by going there and
// back; what rings is said by the server with no page open, or by the page itself where nobody is signed in.

/* One tab. Two would each write the save they know, and the later one would undo the other's. */

const LOCK = 'mayorly'
const HANDOVER = 'mayorly.handover'
/** In the address of a tab that gave way, so that loading it again does not take the desk back by itself. */
const PARKED = 'parked'
let release = () => {}

/** Whether this tab gave way to another one. */
export const isParked = (): boolean => web && new URLSearchParams(location.search).has(PARKED)
export const unpark = (): void => {
  const u = new URL(location.href)
  u.searchParams.delete(PARKED)
  location.replace(u)
}

/** The save is this tab's from here on: whichever has it is asked to put it down first, and has it taken away when it does not answer. */
export async function takeTab(): Promise<void> {
  if (!web || !navigator.locks) return
  const hold = (options: LockOptions) => new Promise<boolean>((done) => {
    navigator.locks.request(LOCK, options, (lock) => {
      done(!!lock)
      return lock ? new Promise<void>((r) => { release = r }) : undefined
    }).catch(() => done(false))
  })
  if (await hold({ ifAvailable: true })) return
  const ask = new BroadcastChannel(HANDOVER)
  ask.postMessage('mine')
  ask.close()
  if (!(await hold({ signal: AbortSignal.timeout(3000) }))) await hold({ steal: true })
}

/** This tab gives way to another that asks: its save is written, and it says so instead of going on. */
function givesWay(engine: PhoneEngine): void {
  new BroadcastChannel(HANDOVER).onmessage = async () => {
    await engine.stop()
    release()
    const u = new URL(location.href)
    u.search = `?${PARKED}`
    location.replace(u)
  }
}

/* Signing in: to Google and back (server/src/webapp.ts), with a code in the address that counts once. */

const WHY: Record<string, string> = {
  cancelled: 'Not signed in', again: 'That sign-in ran out. Try again.', no: 'Google did not say who you are. Try again.',
  off: 'Google sign-in is not set up on this server', busy: 'Google did not answer. Try again.', wait: 'Too many tries. Wait a few minutes.',
}

async function back(hash: string): Promise<void> {
  const said = new URLSearchParams(hash.slice(1))
  const [code, why] = [said.get('code'), said.get('signin')]
  if (why) return showToast(WHY[why] ?? 'Not signed in', { ms: 6000 })
  if (!code) return
  try {
    await claimSignIn(code)
    showToast('Signed in', { ms: 4000 })
  } catch (err) {
    showToast(err instanceof Error ? err.message : 'Not signed in', { ms: 6000 })
  }
}

/* What rings. */

export interface Ringing {
  /** `home`: an iPhone's or iPad's browser, which only lets an app on the Home Screen ring. */
  can: 'yes' | 'no' | 'home'
  allowed: NotificationPermission
  on: boolean
  busy: boolean
  /** Signed in and heard by the server: it rings with no page open, too. */
  closed: boolean
}
const OFF = 'mayorly.ring.off'
const turnedOff = () => { try { return localStorage.getItem(OFF) === '1' } catch { return false } }
const ios = web && (/iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
const look = (): Pick<Ringing, 'can' | 'allowed' | 'on'> => {
  const can = web && 'Notification' in window && 'serviceWorker' in navigator ? 'yes' : ios ? 'home' : 'no'
  const allowed = can === 'yes' ? Notification.permission : 'default'
  return { can, allowed, on: allowed === 'granted' && !turnedOff() }
}
let view: Ringing = { ...look(), busy: false, closed: false }
const subs = new Set<() => void>()
const set = (patch: Partial<Ringing>) => {
  view = { ...view, ...patch }
  subs.forEach((f) => f())
}
export const useRinging = (): Ringing => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => view)

/** On: the browser asks, once, and the server hears where to ring. Off: neither the page nor the server says anything here. */
export async function setRinging(on: boolean): Promise<void> {
  if (view.can !== 'yes') return
  set({ busy: true })
  try {
    try {
      if (on) localStorage.removeItem(OFF)
      else localStorage.setItem(OFF, '1')
    } catch {
      // Storage refused: it holds until the page is loaded again.
    }
    if (on && Notification.permission === 'default') await Notification.requestPermission()
    set(look())
    await tellServer()
  } finally {
    set({ busy: false })
  }
}

let token: string | null = null
let engineRef: PhoneEngine | null = null
/** What the server was told last: the same again is not sent. */
let told = ''

const api = (method: string, body: unknown, bearer = token) =>
  fetch(`${API_URL}/push/subscription`, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` }, body: JSON.stringify(body) })

/** The server hears where this browser is, and what it keeps to itself, or that it is no longer to ring. */
async function tellServer(): Promise<void> {
  if (!engineRef || !('serviceWorker' in navigator)) return
  try {
    const reg = await navigator.serviceWorker.ready
    if (!reg.pushManager) return set({ closed: false })
    let sub = await reg.pushManager.getSubscription()
    if (!view.on || !token) {
      if (sub && token) await api('DELETE', { endpoint: sub.endpoint }).catch(() => {})
      await sub?.unsubscribe()
      told = ''
      return set({ closed: false })
    }
    const { settings, here, deviceOrders } = engineRef.state
    const phone = { settings, here, orders: deviceOrders.map((o) => o.id) }
    const now = JSON.stringify([token, phone])
    if (sub && now === told) return
    const { key } = (await (await fetch(`${API_URL}/push/key`)).json()) as { key: string }
    const wanted = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
    // Subscribed for a key the server no longer has: nothing would ever come.
    const had = sub?.options.applicationServerKey
    if (sub && (!had || new Uint8Array(had).join() !== wanted.join())) {
      await sub.unsubscribe()
      sub = null
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted })
    const { endpoint, keys } = sub.toJSON()
    const res = await api('PUT', { endpoint, keys, device: engineRef.deviceId, phone })
    if (!res.ok) throw new Error(`the server answered ${res.status}`)
    told = now
    set({ closed: true })
  } catch (err) {
    // A browser with no push service (some builds of Chromium, a private window): it rings while the page is open.
    console.warn('[ring]', err instanceof Error ? err.message : String(err))
    set({ closed: false })
  }
}

const ahead: Record<Who, Alarm[]> = { desk: [], rings: [] }
let timer: ReturnType<typeof setTimeout> | undefined

/** What the page rings by itself while it is open, in the place of an iPhone's own notifications. */
function rings(who: Who, alarms: Alarm[]): void {
  ahead[who] = alarms
  // The first reminder somebody sets is when the browser is asked, as an iPhone is.
  if (who === 'rings' && view.can === 'yes' && view.allowed === 'default' && !turnedOff() && alarms.some((a) => a.extra?.kind === 'remind') && navigator.userActivation?.isActive) void setRinging(true)
  wait()
}

function wait(): void {
  clearTimeout(timer)
  const next = Math.min(...[...ahead.desk, ...ahead.rings].map((a) => a.schedule.at.getTime()))
  if (next !== Infinity) timer = setTimeout(() => void ring(), Math.min(Math.max(0, next - Date.now()), 3_600_000))
}

async function ring(): Promise<void> {
  const now = Date.now()
  for (const who of ['desk', 'rings'] as const) {
    const due = ahead[who].filter((a) => a.schedule.at.getTime() <= now)
    ahead[who] = ahead[who].filter((a) => a.schedule.at.getTime() > now)
    for (const a of due) await say(a, who)
  }
  wait()
}

async function say(a: Alarm, who: Who): Promise<void> {
  const front = document.visibilityState === 'visible'
  // In front, a block's end is heard and seen on the page.
  if (front && who === 'desk') return
  if (front) showToast(`${a.title}. ${a.body}`, { ms: 12_000 })
  if (front || !view.on || view.closed) return
  const reg = await navigator.serviceWorker.ready
  await reg.showNotification(a.title, { body: a.body, tag: `mayorly-${a.id}`, icon: './icon-192.png', data: { extra: a.extra ?? null } }).catch(() => {})
}

/* The page's own start. */

type Did = { ring?: string; extra?: Alarm['extra'] | null }

/** Before anything is drawn: what the address says, taken out of it, and what was shared to Mayorly from another app. */
let hash = ''
let did: Did | null = null
export function readAddress(): void {
  if (!web) return
  const u = new URL(location.href)
  hash = u.hash
  const shared = [u.searchParams.get('title'), u.searchParams.get('text'), u.searchParams.get('url')].filter((x, i, all) => x && !all.slice(0, i).some((y) => y?.includes(x))).join(' ').trim()
  if (shared) {
    keepDraft('capture', shared.slice(0, 4000))
    u.searchParams.set('capture', '1')
  }
  try {
    did = JSON.parse(u.searchParams.get('ring') ?? 'null') as Did | null
  } catch {
    did = null
  }
  for (const k of ['title', 'text', 'url', 'ring']) u.searchParams.delete(k)
  u.hash = ''
  if (u.href !== location.href) history.replaceState(null, '', u.href.replace(/#$/, ''))
}

/** Once the account has come up. `answered`: what a button on a notification does (rings.ts). */
export async function startWeb(engine: PhoneEngine, answered: (action: string, about: NonNullable<Alarm['extra']>) => void): Promise<void> {
  if (!web || engine.scratch) return
  engineRef = engine
  givesWay(engine)
  onAhead(rings)
  // A browser short of room throws away what nobody asked it to keep.
  void navigator.storage?.persist?.().catch(() => false)
  const act = (d: Did | null) => { if (d?.ring && d.extra) answered(d.ring, d.extra) }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => console.warn('[web] no service worker:', err))
    navigator.serviceWorker.addEventListener('message', (e) => act(e.data as Did))
  }
  act(did)
  onSessionToken((t) => {
    const was = token
    token = t
    if (was && !t) void navigator.serviceWorker?.ready.then(async (reg) => {
      const sub = await reg.pushManager?.getSubscription()
      if (!sub) return
      await api('DELETE', { endpoint: sub.endpoint }, was).catch(() => {})
      await sub.unsubscribe()
      told = ''
      set({ closed: false })
    })
    else void tellServer()
  })
  // What this browser keeps to itself decides what the server rings here.
  let kept = ''
  let soon: ReturnType<typeof setTimeout> | undefined
  engine.on((s) => {
    const now = JSON.stringify([s.settings, s.here])
    if (now === kept) return
    kept = now
    clearTimeout(soon)
    soon = setTimeout(() => void tellServer(), 3000)
  })
  await back(hash)
}

/** The account's document as a file, for somebody who has not signed in and whose list is in this browser alone. */
export const saveCopy = (engine: PhoneEngine): void => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(accountCopy(engine.state))], { type: 'application/json' }))
  a.download = `mayorly-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}
