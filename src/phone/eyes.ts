import { useSyncExternalStore } from 'react'
import type { MayorlyState } from '@core/index'
import { EYE, eyeRingOf, eyeRunNow, forceBreaks, forceRing, sameRing, type EyeRing } from '../shared/eyes'
import type { PhoneEngine } from './engine'
import { eyesBack, tap } from './feel'
import { forced, onForce } from './force'
import { eyesAhead, lastEyes, quietEyes } from './notify'
import { anySheet } from './sheets'

// The 20-20-20 eye break on the iPhone (MAYOR-78): every 20 minutes of the focus blocks that run here, 20
// seconds to look 20 feet away. A phone is locked through most of a block, so the breaks are worked out
// ahead and two notifications say when to look away and when to look back (notify.ts); with Mayorly in
// front the screen goes black instead (EyeCover). This iPhone's own setting, and only the desk it runs
// counts. A computer on In focus counts only what it runs; on Any time it breaks beside the phone. In force mode
// (force.ts) they come by the clock instead, whatever the desk does.

export interface PhoneEyes {
  /** The breaks around now, soonest first (eyesAhead). */
  times: number[]
  /** The one on the screen: which it is, and when it is over. */
  up: { at: number; until: number } | null
  /** The last one shown, skipped or gone by. */
  done: number
  /** Since when Mayorly has been in front; null behind another app or a locked screen. */
  front: number | null
  /** The last one that was skipped. */
  skipped?: number
}

/** The break that has come and is neither shown nor let go yet. */
const come = (e: PhoneEyes, now: number) => e.times.find((t) => t > e.done && t <= now && now < t + EYE.sheetMs)

/** One look, once a second while Mayorly is in front: what the screen does. */
export function phoneEyes(e: PhoneEyes, now: number, busy: boolean): [PhoneEyes, 'show' | 'end' | null] {
  if (e.up) {
    if (e.front !== null && now < e.up.until) return [e, null]
    return [{ ...e, up: null, done: e.up.at }, e.front === null ? null : 'end']
  }
  if (e.front === null) return [e, null]
  const at = come(e, now)
  if (at === undefined) return [e, null]
  // One that began behind another app or a locked screen had its notification: only what is left of it shows.
  const until = e.front > at ? at + EYE.restMs : now + EYE.restMs
  if (now >= until) return [{ ...e, done: at }, null]
  return busy ? [e, null] : [{ ...e, up: { at, until } }, 'show']
}

/**
 * Mayorly goes behind another app, or the phone is locked. One on the screen then is over and its
 * notification says so; one that still waited for a sheet was never shown, so nothing may say it is over.
 */
export function eyesLeft(e: PhoneEyes, now: number): [PhoneEyes, unseen: number | null] {
  const at = !e.up && e.front !== null ? come(e, now) : undefined
  // Come while Mayorly was behind, its look-away has rung: the look-back belongs to it.
  const unseen = at !== undefined && e.front! <= at ? at : null
  return [{ ...e, front: null, done: unseen ?? e.done }, unseen]
}

/** A break that has come and waits for an open sheet: the eye is empty until it is shown, as on a computer. */
export const eyesWait = (e: PhoneEyes, now: number): boolean => eyesLeft(e, now)[1] !== null

/** The ring as it shows: one skipped counts in full, at once, and while one waits it is empty. */
export function ringShown(e: PhoneEyes, r: EyeRing | null, now: number): EyeRing | null {
  if (!r) return null
  if (now < (e.skipped ?? 0) + EYE.restMs) return { at: now, full: 1, rate: 0 }
  return eyesWait(e, now) ? { at: now, full: 0, rate: 0 } : r
}

/** How full the eye is, for the ring by the timer's tomato; null while the break is off here, or another device runs the desk. */
export function phoneRing(s: MayorlyState, now: number, device: string, last: number | null): EyeRing | null {
  const d = s.desk
  if (!s.settings.eyes.on || (d.device && d.device.id !== device)) return null
  return eyeRingOf(eyeRunNow(s), last, now)
}

/** The breaks around now: force mode's by the clock, else those the desk's focus brings. */
const around = (now: number): number[] => {
  const force = forced(now)
  return force === null ? eyesAhead() : forceBreaks(force, now - EYE.sheetMs, now + EYE.everyMs)
}

let eyes: PhoneEyes = { times: [], up: null, done: 0, front: null }
let ring: EyeRing | null = null
const ringSubs = new Set<() => void>()
let engineRef: PhoneEngine | null = null
let look = () => {}
const subs = new Set<() => void>()
const put = (next: PhoneEyes) => {
  const was = eyes.up
  eyes = next
  if (was !== next.up) subs.forEach((f) => f())
}

export function startEyes(engine: PhoneEngine): void {
  engineRef = engine
  const inFront = () => document.visibilityState === 'visible'
  look = () => {
    const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement
    const [next, did] = phoneEyes({ ...eyes, times: around(Date.now()) }, Date.now(), anySheet() || typing)
    put(next)
    if (did === 'end') eyesBack(engine.state.settings.sound)
    else if (did === 'show') tap()
    const now = Date.now()
    const force = forced(now)
    const r = ringShown({ ...eyes, times: around(now) }, force !== null ? forceRing(force, now) : phoneRing(engine.state, now, engine.deviceId, lastEyes(now)), now)
    if (sameRing(ring, r)) return
    ring = r
    ringSubs.forEach((f) => f())
  }
  engine.on(() => look())
  onForce(() => look())
  put({ ...eyes, front: inFront() ? Date.now() : null })
  document.addEventListener('visibilitychange', () => {
    if (inFront()) put({ ...eyes, front: Date.now() })
    else {
      const [next, unseen] = eyesLeft({ ...eyes, times: around(Date.now()) }, Date.now())
      if (unseen !== null) void quietEyes(unseen)
      put(next)
    }
    look()
  })
  setInterval(() => look(), 1000)
}

/** The break on the screen now, if one is. */
export function useEyes(): PhoneEyes['up'] {
  return useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => eyes.up)
}

/** The ring by the timer's tomato. */
export function useEyeRing(): EyeRing | null {
  return useSyncExternalStore((f) => (ringSubs.add(f), () => void ringSubs.delete(f)), () => ring)
}

/** Skip: this one is done with, its look-back notification too. The next comes when it would have. */
export function skipEyes(): void {
  if (!eyes.up) return
  void quietEyes(eyes.up.at)
  put({ ...eyes, up: null, done: eyes.up.at, skipped: eyes.up.at })
  look()
}

/** Settings' switch: this iPhone's own setting, the app's change, so it takes the desk from nobody. */
export function setEyesOn(on: boolean): void {
  if (!engineRef) return
  engineRef.dispatch({ type: 'settings/update', patch: { eyes: { ...engineRef.state.settings.eyes, on } } })
}
