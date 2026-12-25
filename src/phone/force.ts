import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSyncExternalStore } from 'react'
import { EYE, forceBefore } from '../shared/eyes'
import type { PhoneEngine } from './engine'

// The eye break's force mode on an iPhone (MAYOR-99): every 20 minutes by the clock, whatever the desk does, the apps
// the person picked are covered for 20 seconds (mobile/ios/App/EyeForce, through Screen Time), and with Mayorly in
// front its own screen goes black at that minute (eyes.ts). The notifications of the usual breaks rest meanwhile
// (alarms.ts). Only the build `npm run ship:ios` makes has the plugin; without it nothing here shows or does anything.
// The switch is the setting a computer has (`eyes.force`), each device's own to begin with. One turned on elsewhere for
// all asks iOS nothing by itself: Settings says what is missing.

export interface ForceView {
  /** This build can cover apps, on this iOS. */
  available: boolean
  access: 'unasked' | 'refused' | 'allowed' | null
  /** How many apps, categories and sites are covered. Which ones iOS tells nobody. */
  picked: number
  /** The phone is set to it, and at which minutes: this one, and 20 and 40 after it. */
  on: boolean
  minute: number | null
  /** iOS's question or its list is up. */
  busy: boolean
  error: string | null
}
export const NO_FORCE: ForceView = { available: false, access: null, picked: 0, on: false, minute: null, busy: false, error: null }

export interface ForcePlugin {
  status(): Promise<unknown>
  ask(): Promise<unknown>
  pick(): Promise<unknown>
  set(o: { on: boolean; sound: boolean }): Promise<unknown>
}

/** What the plugin said, as it may be used. */
export function forceView(x: unknown): ForceView {
  const r = (x && typeof x === 'object' ? x : {}) as { access?: unknown; picked?: unknown; on?: unknown; minute?: unknown; error?: unknown }
  if (r.access !== 'unasked' && r.access !== 'refused' && r.access !== 'allowed') return NO_FORCE
  const minute = typeof r.minute === 'number' && r.minute >= 0 && r.minute < 20 ? Math.floor(r.minute) : null
  return { available: true, access: r.access, picked: typeof r.picked === 'number' ? r.picked : 0, on: r.on === true && minute !== null, minute, busy: false, error: typeof r.error === 'string' ? r.error.slice(0, 160) : null }
}

/** The breaks by this phone's own clock, as one of them: the first after 1970, which stays the same number until the phone is in another zone. */
export function anchorAt(minute: number, now: number): number {
  const d = new Date(now)
  d.setMinutes(minute, 0, 0)
  return d.getTime() % EYE.everyMs
}

let view = NO_FORCE
let plugin: ForcePlugin | null = null
let engineRef: PhoneEngine | null = null
let sent = ''
const subs = new Set<() => void>()
const put = (next: ForceView) => {
  view = next
  subs.forEach((f) => f())
}

/** A break of the clock while force mode runs on this phone, else null. */
export const forced = (now: number): number | null => (view.on && view.minute !== null ? anchorAt(view.minute, now) : null)

/** The phone does what the setting says, as soon as it may and there is something to cover. */
async function follow(): Promise<void> {
  if (!plugin || !engineRef || view.busy || !view.available) return
  const { eyes, sound } = engineRef.state.settings
  const on = eyes.on && eyes.force && view.access === 'allowed' && view.picked > 0
  const want = JSON.stringify([on, sound])
  if (want === sent || (!on && !view.on)) return
  sent = want
  try {
    put(forceView(await plugin.set({ on, sound })))
  } catch (err) {
    sent = ''
    put({ ...view, error: err instanceof Error ? err.message : String(err) })
  }
}

/** Something iOS shows over the app: what comes of it, or what went wrong. */
async function shown(run: (p: ForcePlugin) => Promise<unknown>): Promise<void> {
  if (!plugin || view.busy) return
  put({ ...view, busy: true, error: null })
  try {
    put(forceView(await run(plugin)))
  } catch (err) {
    put({ ...view, busy: false, error: err instanceof Error ? err.message : String(err) })
  }
}

/** iOS's list of apps, after its question where it has not been answered. */
export async function pickForced(): Promise<void> {
  if (view.access !== 'allowed') await shown((p) => p.ask())
  if (view.access === 'allowed') await shown((p) => p.pick())
  await follow()
}

/** The switch in Settings. Turned on for the first time it asks iOS, then which apps. */
export async function setForce(on: boolean): Promise<void> {
  if (!engineRef) return
  const { eyes } = engineRef.state.settings
  engineRef.dispatch({ type: 'settings/update', patch: { eyes: { ...eyes, force: on, ...(on ? { on: true } : {}) } } })
  if (on && (view.access !== 'allowed' || view.picked === 0)) return pickForced()
  await follow()
}

export async function startForce(engine: PhoneEngine, given?: ForcePlugin): Promise<void> {
  if (!given && (engine.scratch || !Capacitor.isPluginAvailable('EyeForce'))) return
  engineRef = engine
  // Capacitor's stand-in for a plugin answers to any name, `then` as well, so it is never returned from a promise.
  plugin = given ?? registerPlugin<ForcePlugin>('EyeForce')
  const look = async () => {
    if (view.busy) return
    try {
      put(forceView(await plugin!.status()))
    } catch (err) {
      console.warn('[force]', err instanceof Error ? err.message : String(err))
    }
    await follow()
  }
  engine.on(() => void follow())
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void look())
  await look()
}

export function useForce(): ForceView {
  return useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => view)
}
export const onForce = (f: () => void) => void subs.add(f)

/** In Settings: when the next one comes. */
export function nextForced(now: number): number | null {
  const at = forced(now)
  return at === null ? null : forceBefore(at, now) + EYE.everyMs
}

/** `?demo&force` in a browser: a phone that says yes to everything, for looking at Settings. */
export function demoForce(): ForcePlugin {
  let is = { access: 'unasked', picked: 0, on: false, minute: 0 }
  const say = async (more: Partial<typeof is>) => ({ ...(is = { ...is, ...more }) })
  return { status: () => say({}), ask: () => say({ access: 'allowed' }), pick: () => say({ picked: 7 }), set: ({ on }) => say({ on, minute: new Date().getMinutes() % 20 }) }
}
