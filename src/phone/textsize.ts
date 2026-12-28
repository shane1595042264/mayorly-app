import { useSyncExternalStore } from 'react'

// How big the words are on this phone, in percent: this phone's own, like the room its clock takes (safearea.ts).
// Every size of text in phone.css is a number of `--px`, which is a pixel at 100. The clock and the titles in the
// display face, big as they are, stay in pixels, and so does all that is drawn: a sprite is only ever shown whole.
// Never under 100: iOS zooms the whole page in on a field whose text is smaller than 16 px.

const KEY = 'mayorly.text'
export const TEXT_MIN = 100
export const TEXT_MAX = 150
export const TEXT_STEP = 10

const whole = (n: number) => (Number.isFinite(n) ? Math.min(TEXT_MAX, Math.max(TEXT_MIN, Math.round(n / TEXT_STEP) * TEXT_STEP)) : TEXT_MIN)

let size: number | null = null
const listeners = new Set<() => void>()

export function textSize(): number {
  if (size === null) {
    // A private window has no storage; the usual size does.
    try { size = whole(Number(localStorage.getItem(KEY) ?? TEXT_MIN)) } catch { size = TEXT_MIN }
  }
  return size
}

/** What a length that goes with the words is multiplied by: an hour of the calendar, which has them written in it. */
export const textScale = () => textSize() / 100

/** Before the first thing is drawn, and at every change. */
export function applyTextSize() {
  document.documentElement.style.setProperty('--px', `${textScale()}px`)
}

export function setTextSize(n: number) {
  size = whole(n)
  try { localStorage.setItem(KEY, String(size)) } catch { /* it holds until the app is closed */ }
  applyTextSize()
  listeners.forEach((fn) => fn())
}

export const useTextSize = () => useSyncExternalStore((fn) => { listeners.add(fn); return () => void listeners.delete(fn) }, textSize)
