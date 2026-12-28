import { App as CapApp } from '@capacitor/app'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { useSyncExternalStore } from 'react'
import { placeSaid, type TaskPlace } from '@core/index'
import type { PlaceRing } from './alarms'
import { native, web } from './platform'

// A task that rings at a place (`place` in core/model.ts). iOS watches the circle by itself and shows the notification,
// with Mayorly closed: the app is never told where the phone is, but for one single look as somebody presses Where I am
// now (PlacePlugin.swift). iOS is asked for leave as a place is put on a task, for while Mayorly is in use, which is all
// that a place needs. Looking a place up asks Apple, as Maps does, with what was typed and no more.

/** `rough`: Precise Location is off, and then iOS watches no place. `none`: a browser. */
export type PlaceLeave = 'none' | 'unasked' | 'refused' | 'rough' | 'allowed'
/** One that Apple knows by the words typed. */
export interface FoundPlace { name: string; address: string; lat: number; lng: number }

export interface PlacePlugin {
  state(): Promise<{ state?: unknown }>
  ask(): Promise<{ state?: unknown }>
  /** `near`: where a place that was picked before is, so that the garden centre round the corner comes first. */
  search(o: { text: string; near?: { lat: number; lng: number } }): Promise<{ found?: unknown }>
  here(): Promise<{ state?: unknown; lat?: unknown; lng?: unknown }>
  /** These are watched for and no others. */
  set(o: { places: PlaceRing[] }): Promise<unknown>
}

const LEAVES: readonly PlaceLeave[] = ['none', 'unasked', 'refused', 'rough', 'allowed']
export const placeLeaveOf = (x: unknown): PlaceLeave => (LEAVES.includes(x as PlaceLeave) ? (x as PlaceLeave) : 'none')
export const foundPlaces = (x: unknown): FoundPlace[] =>
  (Array.isArray(x) ? x : []).flatMap((p: Partial<FoundPlace> | null) => (p && typeof p.name === 'string' && p.name && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? [{ name: p.name, address: typeof p.address === 'string' ? p.address : '', lat: p.lat!, lng: p.lng! }] : [])).slice(0, 8)

/** For `npm run phone` with ?demo: a made-up town in the sea. */
const SAMPLE: FoundPlace[] = [['Garden centre', '12 Fern Road'], ['Hardware store', '3 Harbour Street'], ['Library', '1 Market Square'], ['Swimming pool', '40 Lake Road']].map(([name, address], i) => ({ name, address, lat: 10 + i / 50, lng: -40 }))
const sample: PlacePlugin = {
  state: async () => ({ state: 'allowed' }), ask: async () => ({ state: 'allowed' }), set: async () => {},
  search: async ({ text }) => ({ found: SAMPLE.filter((p) => `${p.name} ${p.address}`.toLowerCase().includes(text.toLowerCase())) }),
  here: async () => ({ state: 'allowed', lat: 10.1, lng: -40.1 }),
}
const played = !native && !web && typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo')
const Places = played ? sample : registerPlugin<PlacePlugin>('Places')
/** A new place can be picked here: the iPhone app from the version that brought it. */
export const placesHere = (): boolean => played || (native && Capacitor.isPluginAvailable('Places'))

let leave: PlaceLeave = played ? 'allowed' : 'none'
const subs = new Set<() => void>()
function put(next: PlaceLeave) {
  if (next === leave) return
  leave = next
  subs.forEach((f) => f())
}
export const usePlaceLeave = (): PlaceLeave => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => leave)

const quiet = (err: unknown) => console.warn('[place]', err instanceof Error ? err.message : String(err))

/** iOS is asked, unless it has answered before. */
export async function askPlace(): Promise<void> {
  if (placesHere()) put(placeLeaveOf((await Places.ask().catch((err) => (quiet(err), { state: leave }))).state))
}
export const searchPlaces = async (text: string, near?: TaskPlace | null): Promise<FoundPlace[]> =>
  foundPlaces((await Places.search({ text, ...(near ? { near: { lat: near.lat, lng: near.lng } } : {}) })).found)
/** One look, there and then. Null: iOS would not say. */
export async function whereNow(): Promise<{ lat: number; lng: number } | null> {
  const { state, lat, lng } = await Places.here()
  put(placeLeaveOf(state))
  return typeof lat === 'number' && typeof lng === 'number' ? { lat, lng } : null
}

let set = ''
/** iOS watches these. `anew`: the native part may have changed it since. */
export async function setPlaces(places: PlaceRing[], anew = false): Promise<void> {
  const key = JSON.stringify(places)
  // Nothing of it was ever set: nothing to say.
  if (!placesHere() || (key === set && !anew) || (!set && !anew && !places.length)) return
  set = key
  try {
    await Places.set({ places })
  } catch (err) {
    set = ''
    quiet(err)
  }
}

export async function startPlaces(): Promise<void> {
  if (!placesHere()) return
  const look = async () => put(placeLeaveOf((await Places.state().catch(() => ({ state: leave }))).state))
  if (native) void CapApp.addListener('appStateChange', ({ isActive }) => void (isActive && look()))
  await look()
}

/** What the sheet says of it; nothing where it rings. */
export const placeWords = (is: PlaceLeave): string | null =>
  is === 'refused' ? 'Location is off for Mayorly, so nothing rings at a place.'
  : is === 'rough' ? 'Precise Location is off for Mayorly, so nothing rings at a place.' : null
/** "Arriving at Home". */
export const placeTitle = (p: TaskPlace): string => placeSaid(p).replace(/^./, (c) => c.toUpperCase())
