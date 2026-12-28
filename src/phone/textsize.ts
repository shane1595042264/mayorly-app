import { useSyncExternalStore } from 'react'

// How big the words are here, in percent. As this iPhone has them (Settings, Accessibility, Display & Text Size), or as
// this browser does, until somebody sets a size in Mayorly: then that one, on this device alone, like the room its clock
// takes (safearea.ts). Every size of text in phone.css is a number of `--px`, which is a pixel at 100. The clock and the
// titles in the display face, big as they are, stay in pixels, and so does all that is drawn: a sprite is only ever shown
// whole. Never under 100: iOS zooms the whole page in on a field whose text is smaller than 16 px.

const KEY = 'mayorly.text'
export const TEXT_MIN = 100
export const TEXT_MAX = 200
export const TEXT_STEP = 10

const whole = (n: number) => (Number.isFinite(n) ? Math.min(TEXT_MAX, Math.max(TEXT_MIN, Math.round(n / TEXT_STEP) * TEXT_STEP)) : TEXT_MIN)

/** Set here; null goes with the device. Undefined until it was looked up. */
let own: number | null | undefined
/** What the device makes its words now. */
let theirs = TEXT_MIN
let probe: HTMLElement | null = null
const listeners = new Set<() => void>()

/** An iPhone or an iPad, in the app or in its browser: the iPad's says that it is a Mac, which has no touch. */
const onIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

/**
 * A page learns the size iOS writes in from the font of its body text, 17 px as an iPhone comes; a browser's own is
 * what `medium` is there, 16 px until its settings say more. The page's root has a size of ours, so a line of its own is asked.
 */
function asked(): number {
  try {
    const ios = onIos() && CSS.supports('font', '-apple-system-body')
    if (!probe) {
      probe = document.createElement('span')
      probe.setAttribute('aria-hidden', 'true')
      probe.style.cssText = `position:absolute;visibility:hidden;pointer-events:none;${ios ? 'font:-apple-system-body' : 'font-size:medium'}`
      document.body.append(probe)
    }
    const px = parseFloat(getComputedStyle(probe).fontSize)
    return whole((px / (ios ? 17 : 16)) * 100)
  } catch {
    return TEXT_MIN
  }
}

/** The size somebody set here, null while it goes with the device. */
export function ownTextSize(): number | null {
  if (own === undefined) {
    own = null
    try {
      const kept = localStorage.getItem(KEY)
      if (kept !== null && Number(kept) > 0) own = whole(Number(kept))
    } catch { /* a private window has no storage: as the device has it */ }
  }
  return own
}
export const textSize = (): number => ownTextSize() ?? theirs

/** What a length that goes with the words is multiplied by: an hour of the calendar, which has them written in it. */
export const textScale = () => textSize() / 100

/** From here on what stood side by side goes under one another (bigtext.css). */
const BIG = 140
function put() {
  const root = document.documentElement
  root.style.setProperty('--px', `${textScale()}px`)
  root.dataset.text = textSize() >= BIG ? 'big' : ''
}
function changed() {
  put()
  listeners.forEach((fn) => fn())
}
function ask() {
  const was = theirs
  theirs = asked()
  if (theirs !== was && ownTextSize() === null) changed()
}

/** Before the first thing is drawn, and from then on whenever the device's own changes: that is done in its settings, so it is asked as Mayorly comes to the front. */
export function applyTextSize() {
  theirs = asked()
  put()
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') ask() })
  // iOS may tell the page a moment after it is back, and a browser while it is looked at.
  if (probe && typeof ResizeObserver !== 'undefined') new ResizeObserver(ask).observe(probe)
}

/** A size of its own here, or null: with the device again. */
export function setTextSize(n: number | null) {
  own = n === null ? null : whole(n)
  try {
    if (own === null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, String(own))
  } catch { /* it holds until the app is closed */ }
  if (own === null) theirs = asked()
  changed()
}

const listen = (fn: () => void) => { listeners.add(fn); return () => void listeners.delete(fn) }
export const useTextSize = () => useSyncExternalStore(listen, textSize)
export const useOwnTextSize = () => useSyncExternalStore(listen, ownTextSize)
