import { useSyncExternalStore } from 'react'
import { EYE } from '../shared/eyes'
import type { PhoneEngine } from './engine'
import { eyesBack, tap } from './feel'
import { eyesAhead, quietEyes } from './notify'
import { anySheet } from './sheets'

// The 20-20-20 eye break on the iPhone (MAYOR-78): every 20 minutes of the focus blocks that run here, 20
// seconds to look 20 feet away. A phone is locked through most of a block, so the breaks are worked out
// ahead and two notifications say when to look away and when to look back (notify.ts); with Mayorly in
// front the screen goes black instead (EyeCover). This iPhone's own setting, and only the desk it runs
// counts. A computer on In focus counts only what it runs; on Any time it breaks beside the phone.

export interface PhoneEyes {
  /** The breaks around now, soonest first (eyesAhead). */
  times: number[]
  /** The one on the screen: which it is, and when it is over. */
  up: { at: number; until: number } | null
  /** The last one shown, skipped or gone by. */
  done: number
  /** Since when Mayorly has been in front; null behind another app or a locked screen. */
  front: number | null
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

let eyes: PhoneEyes = { times: [], up: null, done: 0, front: null }
let engineRef: PhoneEngine | null = null
const subs = new Set<() => void>()
const put = (next: PhoneEyes) => {
  const was = eyes.up
  eyes = next
  if (was !== next.up) subs.forEach((f) => f())
}

export function startEyes(engine: PhoneEngine): void {
  engineRef = engine
  const inFront = () => document.visibilityState === 'visible'
  const look = () => {
    const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement
    const [next, did] = phoneEyes({ ...eyes, times: eyesAhead() }, Date.now(), anySheet() || typing)
    put(next)
    if (did === 'end') eyesBack(engine.state.settings.sound)
    else if (did === 'show') tap()
  }
  put({ ...eyes, front: inFront() ? Date.now() : null })
  document.addEventListener('visibilitychange', () => {
    if (inFront()) put({ ...eyes, front: Date.now() })
    else {
      const [next, unseen] = eyesLeft({ ...eyes, times: eyesAhead() }, Date.now())
      if (unseen !== null) void quietEyes(unseen)
      put(next)
    }
    look()
  })
  setInterval(look, 1000)
}

/** The break on the screen now, if one is. */
export function useEyes(): PhoneEyes['up'] {
  return useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => eyes.up)
}

/** Skip: this one is done with, its look-back notification too. The next comes when it would have. */
export function skipEyes(): void {
  if (!eyes.up) return
  void quietEyes(eyes.up.at)
  put({ ...eyes, up: null, done: eyes.up.at })
}

/** Settings' switch: this iPhone's own setting, the app's change, so it takes the desk from nobody. */
export function setEyesOn(on: boolean): void {
  if (!engineRef) return
  engineRef.dispatch({ type: 'settings/update', patch: { eyes: { ...engineRef.state.settings.eyes, on } } })
}
