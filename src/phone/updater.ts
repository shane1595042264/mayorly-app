import { useSyncExternalStore } from 'react'
import { CapacitorHttp, WebView } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { unzipSync } from 'fflate'
import { BUILD } from '../shared/build'
import { android, native } from './platform'
import { insetsReady } from './safearea'

// Updates to the phone's web layer, without a reinstall. Every push to main publishes the
// built web layer with the desktop release (mayorly-phone.zip and its manifest). The app reads
// the manifest after launch and every half hour on screen, downloads a newer bundle, checks its
// sha256, unpacks it where Capacitor serves live bundles from, and switches to it the next time
// it launches or comes back after a while away. A switch is a trial: the new bundle must draw the
// app and say so (markBooted) before it is kept; a bundle that never does is dropped at the next
// launch, which comes up on the last good one. A bundle built for other native plugins (shell)
// waits for an app install. A new app install starts from its own built-in bundle again.
//
// The bundle before the one running stays on the phone too, so that one which breaks later can be
// left by hand (goBack, on the screen ui/Boundary.tsx shows). Capacitor keeps the running bundle by
// its folder alone and cannot be told "the built-in one" again, so going back to that one is done
// at each launch (`home`) until the next update takes its place.

const REPO = 'shane1595042264/mayorly-app'
const MANIFEST = `https://github.com/${REPO}/releases/latest/download/mayorly-phone.json`
/** Capacitor iOS serves a persisted bundle from Library/NoCloud/ionic_built_snapshots/<name>. */
const onAndroid = typeof __ANDROID_SHELL__ !== 'undefined' && android
const SNAPSHOTS = onAndroid ? 'snapshots' : 'NoCloud/ionic_built_snapshots'
const KEY = 'mayorly.ota'
const CHECK_EVERY_MS = 30 * 60_000
/** Where the install's own bundle is, in the app. */
const BUILT_IN = 'public'
/** Away this long, coming back is a fine moment to switch. */
const AWAY_MS = 60_000

export const SHELL: string = onAndroid ? __ANDROID_SHELL__ : __PHONE_SHELL__

interface Manifest {
  version: string
  commit: string
  shell: string
  android?: string
  file: string
  sha256: string
  builtAt: number
}

interface Staged {
  commit: string
  version: string
  path: string
  /** The native shell it was built for, and when: checked again at launch against this install. */
  shell?: string
  builtAt?: number
}

/** A bundle this phone can go back to: one unpacked here, or the one that came with the install. */
interface Before {
  commit: string
  version: string
  builtIn: boolean
  /** The native shell it ran in: after an install it is no longer one to go back to. */
  shell: string
}

interface Ota {
  staged?: Staged
  /** On its way in, and what ran before it. */
  trial?: Staged & { from?: Before }
  /** What ran before `of`, the bundle running. */
  last?: Before & { of: string }
  /** A bundle Capacitor still starts with, and which hands over to the built-in one. */
  home?: string
  bad: string[]
}

export type UpdatePhase = 'off' | 'idle' | 'checking' | 'downloading' | 'ready' | 'current' | 'install' | 'error'
interface View {
  phase: UpdatePhase
  version?: string
  message?: string
  at?: number
}

let view: View = { phase: native ? 'idle' : 'off' }
const subs = new Set<() => void>()
const set = (v: View) => {
  view = v
  subs.forEach((f) => f())
}
export const useUpdates = () => useSyncExternalStore((f) => {
  subs.add(f)
  return () => subs.delete(f)
}, () => view)

const mine = BUILD.commit.replace(/\+$/, '')

function load(): Ota {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Ota>
    return { staged: raw.staged, trial: raw.trial, last: raw.last, home: raw.home, bad: Array.isArray(raw.bad) ? raw.bad.slice(-20) : [] }
  } catch {
    return { bad: [] }
  }
}
const save = (o: Ota) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(o))
  } catch {
    // Storage refused: the next launch simply checks again.
  }
}

/**
 * At launch, before anything renders: a bundle staged by the last session goes in now.
 * Returns true when the page is about to reload into it.
 */
export function applyStagedAtLaunch(): boolean {
  if (!native) return false
  const o = load()
  // One that was on trial and is not what came up now never said that it had drawn.
  if (o.trial && o.trial.commit !== mine) {
    o.bad.push(o.trial.commit)
    delete o.trial
    save(o)
  }
  if (!o.staged || o.trial) return goesHome(o)
  // Downloaded under an earlier install, or older than the bundle this install came with: it
  // would roll the app back, so it goes.
  if (o.staged.shell !== SHELL || (o.staged.builtAt ?? 0) <= BUILD.builtAt) {
    delete o.staged
    save(o)
    return goesHome(o)
  }
  void apply(o)
  return true
}

/** Left for the built-in bundle before (goBack), and started by Capacitor all the same: on to that one, once a launch. */
function goesHome(o: Ota): boolean {
  if (o.home !== mine) return false
  try {
    // An install may bring this very build as its own: gone home, it is there, and may not go round in circles.
    if (sessionStorage.getItem(KEY)) return false
    sessionStorage.setItem(KEY, 'home')
  } catch {
    return false
  }
  void insetsReady().then(() => WebView.setServerAssetPath({ path: BUILT_IN }))
  return true
}

let waitsFor: () => Promise<void> = async () => {}
/** What an update waits for before it leaves this page: a command under way, which the next would find half done. */
export const updateWaitsFor = (fn: () => Promise<void>): void => void (waitsFor = fn)

async function apply(o: Ota) {
  const staged = o.staged
  if (!staged) return
  // The new bundle is a second page. Going to it while this one's safe area is still on its way
  // would leave it with none, its titles under the clock.
  await insetsReady()
  await waitsFor()
  o.trial = { ...staged, from: await running(o) }
  delete o.staged
  save(o)
  // This session only; persisted once the new bundle has booted.
  await WebView.setServerBasePath({ path: staged.path })
}

/** What to go back to from the next bundle: this one, or what this one goes back to when it is broken itself. */
async function running(o: Ota): Promise<Before | undefined> {
  if (o.trial?.commit === mine) return o.trial.from
  if (o.home === mine) return { commit: BUILT_IN, version: '', builtIn: true, shell: SHELL }
  if (o.bad.includes(mine)) return undefined
  const path = await WebView.getServerBasePath().then((r) => r.path, () => null)
  return path === null ? undefined : { commit: mine, version: BUILD.version, builtIn: !path.includes(SNAPSHOTS), shell: SHELL }
}

/** The bundle that ran before this one, where it is known and still here. */
function before(o: Ota): Before | null {
  const to = o.trial?.commit === mine ? o.trial.from : o.last?.of === mine ? o.last : undefined
  return to?.shell === SHELL ? to : null
}
export const canGoBack = (): boolean => native && before(load()) !== null

/** Back to the version before this one, which is not taken again; a newer one is, as it comes. */
export async function goBack(): Promise<void> {
  const o = load()
  const to = before(o)
  if (!to) return
  const kept = o.trial?.commit !== mine
  if (!o.bad.includes(mine)) o.bad.push(mine)
  delete o.trial
  if (to.builtIn) {
    // Not kept yet, so the next launch starts elsewhere anyway; kept, it has to hand over each time.
    if (kept) o.home = mine
    save(o)
    return WebView.setServerAssetPath({ path: BUILT_IN })
  }
  const path = await pathOf(to.commit)
  o.trial = { commit: to.commit, version: to.version, path }
  save(o)
  await WebView.setServerBasePath({ path })
}

/** The app is on screen and working: a bundle on trial is kept, and so is the way back from it. */
export function markBooted() {
  if (!native) return
  const o = load()
  if (o.trial?.commit === mine) {
    void WebView.persistServerBasePath().catch(() => {})
    o.last = o.trial.from && { ...o.trial.from, of: mine }
    delete o.home
  } else if (o.trial) o.bad.push(o.trial.commit)
  delete o.trial
  if (o.last && o.last.of !== mine) delete o.last
  save(o)
  void prune(o)
  // Coming back after a while is a quiet moment to switch to a downloaded bundle.
  let hiddenAt = 0
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') hiddenAt = Date.now()
    else if (hiddenAt && Date.now() - hiddenAt > AWAY_MS) {
      const cur = load()
      if (cur.staged) void apply(cur)
      else void checkForUpdate()
    }
  })
  setInterval(() => {
    if (document.visibilityState === 'visible') void checkForUpdate()
  }, CHECK_EVERY_MS)
}

/** Snapshots that are neither running, staged, to go back to nor what Capacitor starts with go. */
async function prune(o: Ota) {
  try {
    const keep = new Set([mine, o.staged?.commit, o.last?.commit, o.home].filter(Boolean))
    const dir = await Filesystem.readdir({ path: SNAPSHOTS, directory: Directory.Library })
    for (const f of dir.files) if (!keep.has(f.name.replace(/\.zip$/, ''))) await Filesystem.rmdir({ path: `${SNAPSHOTS}/${f.name}`, directory: Directory.Library, recursive: true }).catch(() => {})
  } catch {
    // No snapshots yet.
  }
}

/** Where a bundle of ours is unpacked, as Capacitor takes it. */
const pathOf = async (commit: string): Promise<string> =>
  decodeURIComponent((await Filesystem.getUri({ path: `${SNAPSHOTS}/${commit}`, directory: Directory.Library })).uri.replace(/^file:\/\//, ''))

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
function bytesToB64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')

let busy = false

export async function checkForUpdate(): Promise<void> {
  if (!native || busy) return
  const o = load()
  if (o.staged) return set({ phase: 'ready', version: o.staged.version })
  busy = true
  set({ ...view, phase: 'checking' })
  try {
    const res = await CapacitorHttp.get({ url: MANIFEST, responseType: 'json' })
    if (res.status === 404) return set({ phase: 'current', at: Date.now() })
    if (res.status !== 200) throw new Error(`manifest ${res.status}`)
    const m = (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as Manifest
    if (!m?.commit || !m.file) throw new Error('the manifest is not one')
    if (m.commit === mine || mine.startsWith(m.commit) || o.bad.includes(m.commit) || m.builtAt <= BUILD.builtAt) return set({ phase: 'current', at: Date.now() })
    if (onAndroid && (!/^\d+\.\d+\.\d+$/.test(m.version) || !/^[a-f0-9]{7,40}$/.test(m.commit))) throw new Error('Invalid release')
    if (onAndroid ? m.android && m.android !== SHELL : m.shell !== SHELL) return set({ phase: 'install', version: m.version, at: Date.now() })
    set({ phase: 'downloading', version: m.version })
    const zip = await CapacitorHttp.get({ url: `https://github.com/${REPO}/releases/download/v${m.version}/${m.file}`, responseType: 'arraybuffer' })
    if (zip.status !== 200 || typeof zip.data !== 'string') throw new Error(`download ${zip.status}`)
    const bytes = b64ToBytes(zip.data)
    if (hex(await crypto.subtle.digest('SHA-256', bytes)) !== m.sha256) throw new Error('the download does not match its manifest')
    const files = unzipSync(bytes)
    if (!files['index.html']) throw new Error('no index.html in the bundle')
    // Older release jobs only copy the iPhone id into the outer manifest.
    if (onAndroid) {
      const meta = files['phone.json'] && JSON.parse(new TextDecoder().decode(files['phone.json']))
      if (meta?.android !== SHELL) return set({ phase: 'install', version: m.version, at: Date.now() })
    }
    const root = `${SNAPSHOTS}/${m.commit}`
    await Filesystem.rmdir({ path: root, directory: Directory.Library, recursive: true }).catch(() => {})
    for (const [name, data] of Object.entries(files)) {
      if (onAndroid && (name.startsWith('/') || name.includes('\\') || name.split('/').includes('..'))) throw new Error('Invalid bundle path')
      if (name.endsWith('/')) continue
      await Filesystem.writeFile({ path: `${root}/${name}`, data: bytesToB64(data), directory: Directory.Library, recursive: true })
    }
    // Read again: the page may have been kept, or left for the one before, while this came down.
    save({ ...load(), staged: { commit: m.commit, version: m.version, path: await pathOf(m.commit), shell: SHELL, builtAt: m.builtAt } })
    set({ phase: 'ready', version: m.version, at: Date.now() })
  } catch (err) {
    set({ phase: 'error', message: err instanceof Error ? err.message : String(err), at: Date.now() })
  } finally {
    busy = false
  }
}

/** Settings: switch to the downloaded bundle now. */
export function restartIntoUpdate() {
  const o = load()
  if (o.staged) void apply(o)
}

export const apkOf = (version: string) => `https://github.com/${REPO}/releases/download/v${version}/Mayorly-${version}.apk`
